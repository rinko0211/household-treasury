const { createClient } = window.supabase || {};
if (!createClient) throw new Error('同期ライブラリを読み込めませんでした。画面を更新してください。');

const SUPABASE_URL='https://vqgofvnqmformckkkyur.supabase.co';
const SUPABASE_KEY='sb_publishable_X0PF6BYxBWXtZPQtU6wzgQ_ud7nY-eO';
const APP_URL='https://rinko0211.github.io/household-treasury/';
const DEVICE_KEY='householdTreasuryDeviceId';
const CONFLICT_KEY='householdTreasuryConflictBackup';
const REMOTE_BACKUP_KEY='householdTreasuryRemoteConflictBackup';
const SESSION_PASS_KEY='householdTreasuryVaultPassphrase';
const DEVICE_PASS_KEY='householdTreasuryVaultPassphraseDevice';
const supabase=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,experimental:{passkey:true}}});

let user=null,accessToken='',remoteRevision=0,syncReady=false,syncBlocked=false,pushInFlight=false,channel=null,pushTimer=null,passTimer=null,initSeq=0,initTimer=null,initInFlight=false,initQueuedReason='',lastInitStartedAt=0,lastSuccessfulCheckAt=0,recoveryTimer=null,recoveryFailures=0,lastInitStage='boot',lastInitError='';
const INIT_MIN_INTERVAL_MS=5000;
let deviceId=localStorage.getItem(DEVICE_KEY);if(!deviceId){deviceId=crypto.randomUUID();localStorage.setItem(DEVICE_KEY,deviceId)}

const $=id=>document.getElementById(id),enc=new TextEncoder(),dec=new TextDecoder();
const b64=bytes=>{
  const CHUNK=0x8000,parts=[];
  for(let i=0;i<bytes.length;i+=CHUNK)parts.push(String.fromCharCode(...bytes.subarray(i,Math.min(i+CHUNK,bytes.length))));
  return btoa(parts.join(''));
};
const unb64=s=>{
  const bin=atob(s),out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
};
const stateNow=()=>window.getTreasuryState?.()||{};
function status(tag,detail=''){if($('cloudStatusTag'))$('cloudStatusTag').textContent=tag;if(detail&&$('cloudDetail'))$('cloudDetail').textContent=detail;renderSafetyUi()}
function canonicalSyncState(obj){
  const VOLATILE_TOP=new Set(['updatedAt','bankBalanceAsOf','bankInstitutionBalances','bankAccountBalances','cashflowReconciliationV102','cashflowRolloverV101','recoveredCanonicalEvidenceV104']);
  const walk=v=>{
    if(Array.isArray(v))return v.map(walk);
    if(!v||typeof v!=='object')return v;
    const out={};
    for(const k of Object.keys(v).sort()){
      if(VOLATILE_TOP.has(k))continue;
      if(/(?:UpdatedAt|updatedAt|updated_at|savedAt|reconciledAt|archivedAt|lastLoadRebuildAt)$/.test(k))continue;
      out[k]=walk(v[k]);
    }
    return out;
  };
  return walk(obj||{});
}
function fingerprint(obj){const s=JSON.stringify(canonicalSyncState(obj));let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)}
function metaKey(){return user?`householdTreasurySyncMeta:${user.id}`:''}
function getMeta(){try{return JSON.parse(localStorage.getItem(metaKey()))||{revision:0,syncedFingerprint:''}}catch{return{revision:0,syncedFingerprint:''}}}
function setMeta(revision,obj){localStorage.setItem(metaKey(),JSON.stringify({revision:Number(revision)||0,syncedFingerprint:fingerprint(obj),syncedAt:new Date().toISOString(),fingerprintVersion:2}))}
function stateScore(s){if(!s||typeof s!=='object')return 0;let n=0;for(const k of ['cashTransactions','purchaseEvents','cardSettlements','cardBillingLines','investmentEvents','assetSnapshots','history','imports','rules','events','automationRules','bonusPlans','masterOccurrenceOverrides'])n+=Math.min(20,Array.isArray(s[k])?s[k].length:0);for(const k of ['accounts','cards','liabilities','fixedExpenses'])n+=Math.min(20,Array.isArray(s.masters?.[k])?s.masters[k].length:0);for(const v of [s.settings?.cash,s.settings?.salary,s.assets?.bank,s.assets?.investment,s.assets?.ideco,s.assets?.other,s.assets?.liabilities])if(Math.abs(Number(v)||0)>0)n+=3;if(s.importRules)n+=5;if(s.sources?.rakutenBank)n+=4;return n}
function backupLocal(reason,revision){try{const st=stateNow();localStorage.setItem(CONFLICT_KEY,JSON.stringify({savedAt:new Date().toISOString(),reason,revision,deviceId,score:stateScore(st),state:st}))}catch{}}
function backupRemote(st,row,reason){try{localStorage.setItem(REMOTE_BACKUP_KEY,JSON.stringify({savedAt:new Date().toISOString(),reason,revision:Number(row?.revision)||0,score:stateScore(st),state:st}))}catch{}}
function clearConflictBackups(){
  try{localStorage.removeItem(CONFLICT_KEY)}catch{}
  try{localStorage.removeItem(REMOTE_BACKUP_KEY)}catch{}
  try{window.renderTreasuryRecoverySafety?.()}catch{}
}

async function deriveKey(secret,salt){const base=await crypto.subtle.importKey('raw',enc.encode(secret),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
// Compress JSON before AES-GCM: old version-1 ciphertext remains readable.
async function packSyncState(obj){
 const raw=enc.encode(JSON.stringify(obj));
 if(raw.length<2048||typeof CompressionStream!=='function'||typeof DecompressionStream!=='function')
   return {bytes:raw,version:1};
 try{
  const zipped=new Uint8Array(await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))
  ).arrayBuffer());
  if(zipped.length+32<raw.length)return {bytes:zipped,version:2};
 }catch{/* Compression unavailable: use the original compatible format. */}
 return {bytes:raw,version:1};
}
async function unpackSyncState(bytes,version){
 if(version===1)return JSON.parse(dec.decode(bytes));
 if(version!==2)throw Error('この同期データの形式は未対応です。アプリを更新してください。');
 if(typeof DecompressionStream!=='function')
   throw Error('圧縮された同期データを読めません。ブラウザーを更新してください。');
 const unzipped=await new Response(
   new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
 ).arrayBuffer();
 return JSON.parse(dec.decode(unzipped));
}
async function encryptState(obj,secret){
 const packed=await packSyncState(obj);
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await deriveKey(secret,salt);
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,packed.bytes);
 return {version:packed.version,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(cipher)),kdf_iterations:250000};
}
async function decryptState(row,secret){
 const version=Number(row?.version)||1;
 if(version!==1&&version!==2)throw Error('この同期データの形式は未対応です。アプリを更新してください。');
 const key=await deriveKey(secret,unb64(row.salt));
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(row.iv)},key,unb64(row.ciphertext));
 return unpackSyncState(new Uint8Array(plain),version);
}
function getPass(){
  const p=$('vaultPassphrase')?.value||sessionStorage.getItem(SESSION_PASS_KEY)||localStorage.getItem(DEVICE_PASS_KEY)||'';
  if(p.length<8)throw new Error('暗号化パスフレーズは8文字以上にしてください。');
  sessionStorage.setItem(SESSION_PASS_KEY,p);
  localStorage.setItem(DEVICE_PASS_KEY,p);
  if($('vaultPassphrase')&&!$('vaultPassphrase').value)$('vaultPassphrase').value=p;
  return p
}
function creds(){const email=$('cloudEmail')?.value.trim(),password=$('cloudPassword')?.value||'';if(!email)throw new Error('同期メールを入力してください。');if(password.length<8)throw new Error('同期ログイン用パスワードは8文字以上にしてください。');return{email,password}}
function setAuthUi(){const ok=!!user,passkeyAvailable=!!window.PublicKeyCredential;$('cloudSignOutBtn')?.classList.toggle('hidden',!ok);$('cloudSignInBtn')?.classList.toggle('hidden',ok);$('cloudSignUpBtn')?.classList.toggle('hidden',ok);$('cloudPasskeySignInBtn')?.classList.toggle('hidden',ok||!passkeyAvailable);$('cloudPasskeyEnrollBtn')?.classList.toggle('hidden',!ok||!passkeyAvailable);if($('cloudUser'))$('cloudUser').value=user?.email||user?.id||''}
function restHeaders(extra={}){if(!accessToken)throw new Error('認証トークンがありません。サインインし直してください。');return{'apikey':SUPABASE_KEY,'Authorization':`Bearer ${accessToken}`,'Content-Type':'application/json',...extra}}
// Slow/mobile links need long enough to transfer the full encrypted ledger.
const REST_GET_TIMEOUT_MS=180000;
const REST_WRITE_TIMEOUT_MS=240000;
async function fetchJson(url,options={},label='通信'){
 const method=String(options.method||'GET').toUpperCase();
 const timeoutMs=method==='GET'?REST_GET_TIMEOUT_MS:REST_WRITE_TIMEOUT_MS;
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
 try{
  const r=await fetch(url,{...options,signal:ctl.signal,cache:'no-store'});
  const text=await r.text();let body=null;
  try{body=text?JSON.parse(text):null}catch{body=text}
  if(!r.ok)throw new Error(`${label}失敗 (${r.status})${body?.message?`：${body.message}`:''}`);
  return body;
 }catch(e){
  if(e.name==='AbortError')throw new Error(`${label}が${Math.round(timeoutMs/1000)}秒でタイムアウトしました。`);
  throw e;
 }finally{clearTimeout(timer)}
}
async function fetchRemoteRevision(){
 // A tiny authenticated revision query replaces a full ciphertext download
 // when this device already has the exact last-synced revision.
 const url=`${SUPABASE_URL}/rest/v1/household_sync_state?select=revision,version,updated_at&user_id=eq.${encodeURIComponent(user.id)}&limit=1&_=${Date.now()}`;
 for(let attempt=0;attempt<3;attempt++){
  try{
   const rows=await fetchJson(url,{headers:restHeaders()},'クラウド更新確認');
   return Array.isArray(rows)?(rows[0]||null):rows;
  }catch(e){
   if(!isTransientSyncFailure(e)||attempt===2||navigator.onLine===false)throw e;
   await new Promise(resolve=>setTimeout(resolve,(attempt+1)*700));
  }
 }
}
async function fetchRemote(){
  const url=`${SUPABASE_URL}/rest/v1/household_sync_state?select=*&user_id=eq.${encodeURIComponent(user.id)}&limit=1&_=${Date.now()}`;
  // Retry only the idempotent read. Never replay writes after an ambiguous timeout.
  for(let attempt=0;attempt<3;attempt++){
    try{
      const rows=await fetchJson(url,{headers:restHeaders()},'クラウド取得');
      return Array.isArray(rows)?(rows[0]||null):rows;
    }catch(e){
      const transient=/タイムアウト|Failed to fetch|NetworkError|Load failed|クラウド取得失敗 \((?:408|429|500|502|503|504)\)/i.test(String(e?.message||e));
      if(!transient||attempt===2||navigator.onLine===false)throw e;
      await new Promise(resolve=>setTimeout(resolve,(attempt+1)*700));
    }
  }
}
async function insertRemote(payload){
  const url=`${SUPABASE_URL}/rest/v1/household_sync_state`;
  const rows=await fetchJson(url,{method:'POST',headers:restHeaders({'Prefer':'return=representation'}),body:JSON.stringify(payload)},'クラウド初回保存');return Array.isArray(rows)?rows[0]:rows;
}
async function patchRemote(expected,payload){
  const url=`${SUPABASE_URL}/rest/v1/household_sync_state?user_id=eq.${encodeURIComponent(user.id)}&revision=eq.${expected}`;
  const rows=await fetchJson(url,{method:'PATCH',headers:restHeaders({'Prefer':'return=representation'}),body:JSON.stringify(payload)},'クラウド保存');return Array.isArray(rows)?(rows[0]||null):rows;
}

function ensureSafetyUi(){if($('syncSafetyBox'))return;const detail=$('cloudDetail');if(!detail)return;const box=document.createElement('div');box.id='syncSafetyBox';box.className='note';box.style.marginTop='12px';detail.parentElement.appendChild(box)}
function renderSafetyUi(){ensureSafetyUi();const box=$('syncSafetyBox');if(!box)return;let localBackup=null,remoteBackup=null;try{localBackup=JSON.parse(localStorage.getItem(CONFLICT_KEY)||'null')}catch{}try{remoteBackup=JSON.parse(localStorage.getItem(REMOTE_BACKUP_KEY)||'null')}catch{}const parts=[];const passLen=String($('vaultPassphrase')?.value||sessionStorage.getItem(SESSION_PASS_KEY)||localStorage.getItem(DEVICE_PASS_KEY)||'').length;parts.push(`<div class="tiny" style="margin-bottom:8px">診断: session ${user?'OK':'なし'} / token ${accessToken?'OK':'なし'} / pass ${passLen}字 / blocked ${syncBlocked?'YES':'NO'} / ready ${syncReady?'YES':'NO'} / revision ${remoteRevision||0} / stage ${String(lastInitStage||'')}</div>`);if(syncBlocked)parts.push('<b class="warn">同期保留中</b>：端末とクラウドの両方に異なるデータがあります。自動上書きを停止しています。');if(localBackup?.state)parts.push(`<div class="row"><div><b>端末バックアップ</b><div class="tiny">${new Date(localBackup.savedAt).toLocaleString('ja-JP')} · score ${localBackup.score||0}</div></div><button class="btn secondary" id="restoreLocalBackupBtn">復元</button></div>`);if(syncBlocked&&user)parts.push('<div class="controls" style="margin-top:8px"><button class="btn" id="adoptLocalBtn">この端末をクラウド採用</button><button class="btn secondary" id="adoptRemoteBtn">クラウドをこの端末に採用</button></div>');parts.push('<div class="controls" style="margin-top:8px"><button class="btn secondary" id="retrySyncBtn">同期を再確認</button></div>');if(remoteBackup?.state)parts.push(`<div class="tiny" style="margin-top:8px">クラウド競合バックアップあり · revision ${remoteBackup.revision||0}</div>`);box.innerHTML=parts.join('');$('restoreLocalBackupBtn')?.addEventListener('click',restoreLocalBackup);$('adoptLocalBtn')?.addEventListener('click',adoptLocal);$('adoptRemoteBtn')?.addEventListener('click',adoptRemote);$('retrySyncBtn')?.addEventListener('click',async()=>{
  syncBlocked=false;syncReady=false;lastInitError='';lastInitStage='manual-session';
  try{
    const p=$('vaultPassphrase')?.value||sessionStorage.getItem(SESSION_PASS_KEY)||localStorage.getItem(DEVICE_PASS_KEY)||'';
    if(p.length<8){status('Realtime待機','暗号化パスフレーズを8文字以上入力してください。');renderSafetyUi();return}
    sessionStorage.setItem(SESSION_PASS_KEY,p);localStorage.setItem(DEVICE_PASS_KEY,p);
    const {data,error}=await supabase.auth.getSession();
    if(error)throw error;
    user=data.session?.user||null;accessToken=data.session?.access_token||'';
    setAuthUi();renderSafetyUi();
    if(!user||!accessToken){status('未サインイン','同期セッションを取得できません。サインインし直してください。');return}
    clearTimeout(initTimer);initQueuedReason='';
    await initializeSync('手動再確認');
  }catch(e){lastInitError=e.message||String(e);lastInitStage='manual-error';status('同期エラー',lastInitError);renderSafetyUi()}
})}
function restoreLocalBackup(){let b;try{b=JSON.parse(localStorage.getItem(CONFLICT_KEY)||'null')}catch{}if(!b?.state){alert('復元できる端末バックアップがありません。');return}syncBlocked=true;syncReady=false;window.replaceTreasuryState?.(b.state);window.repairTreasuryBankBalances?.();status('復旧済み','端末バックアップを復元しました。クラウドにはまだ送っていません。')}
function blockConflict(remote,row,reason){backupLocal(reason,row?.revision);backupRemote(remote,row,reason);remoteRevision=Number(row?.revision)||0;syncReady=false;syncBlocked=true;status('同期保留',`${reason}。採用する側を選んでください。`)}
async function applyRemote(row,detail='クラウドの更新を反映しました。'){const secret=getPass();let next;try{next=await decryptState(row,secret)}catch(e){if(e.name==='OperationError')throw new Error('暗号化パスフレーズが違います。');throw e}const rev=Number(row.revision)||1,local=stateNow();if(fingerprint(next)===fingerprint(local)){remoteRevision=rev;setMeta(rev,local);syncReady=true;syncBlocked=false;clearConflictBackups();status('Realtime同期済み',`${detail} · 同一データ · revision ${remoteRevision}`);window.setTreasurySaveStatus?.('ローカル＋Realtime同期済み');return}backupLocal('クラウド反映直前の端末バックアップ',row.revision);window.__treasuryApplyingRemote=true;try{window.replaceTreasuryState?.(next)}finally{window.__treasuryApplyingRemote=false}window.repairTreasuryBankBalances?.();remoteRevision=rev;setMeta(remoteRevision,stateNow());syncReady=true;syncBlocked=false;clearConflictBackups();status('Realtime同期済み',`${detail} · revision ${remoteRevision} · ${new Date(row.updated_at).toLocaleString('ja-JP')}`);window.setTreasurySaveStatus?.('ローカル＋Realtime同期済み');window.dispatchEvent(new Event('householdShareCloudSyncedV160'))}
async function adoptRemote(){try{const row=await fetchRemote();if(!row)throw new Error('クラウドデータがありません。');syncBlocked=false;await applyRemote(row,'クラウド側をこの端末へ採用しました。');await subscribeRealtime()}catch(e){syncReady=false;status('同期エラー',e.message)}}
async function adoptLocal(){try{const row=await fetchRemote();remoteRevision=Number(row?.revision)||0;syncBlocked=false;syncReady=true;await pushCurrent(true);await subscribeRealtime()}catch(e){syncReady=false;status('同期エラー',e.message)}}

async function pushCurrent(force=false){if(!user||pushInFlight||(!syncReady&&!force)||syncBlocked)return;const current=stateNow(),meta=getMeta();if(!force&&meta.syncedFingerprint&&fingerprint(current)===meta.syncedFingerprint){window.setTreasurySaveStatus?.('ローカル＋Realtime同期済み');return}pushInFlight=true;try{const secret=getPass(),expected=remoteRevision,encrypted=await encryptState(current,secret),now=new Date().toISOString();const payload={...encrypted,revision:expected+1,writer_device:deviceId,updated_at:now};let data;if(expected===0)data=await insertRemote({user_id:user.id,...payload,revision:1});else data=await patchRemote(expected,payload);if(!data){syncReady=false;queueInitialize('保存競合確認');return}remoteRevision=Number(data.revision)||expected+1;setMeta(remoteRevision,current);syncReady=true;syncBlocked=false;clearConflictBackups();clearRecovery();status('Realtime同期済み',`自動保存済み · revision ${remoteRevision} · ${new Date(data.updated_at).toLocaleString('ja-JP')}`);window.setTreasurySaveStatus?.('ローカル＋Realtime同期済み');window.dispatchEvent(new Event('householdShareCloudSyncedV160'))}catch(e){syncReady=false;status(navigator.onLine===false?'オフライン':'同期エラー',e.message);scheduleRecovery('送信結果の安全な再照合',e)}finally{
 pushInFlight=false;
 // A new local edit made while the encrypted upload was in flight must not be marked as synced.
 if(syncReady&&!syncBlocked&&user&&fingerprint(stateNow())!==fingerprint(current))schedulePush();
}}
function schedulePush(){clearTimeout(pushTimer);pushTimer=setTimeout(()=>pushCurrent(),700)}

async function subscribeRealtime(){if(channel){try{await supabase.removeChannel(channel)}catch{}channel=null}if(!user||syncBlocked)return;try{supabase.realtime.setAuth(accessToken)}catch{}channel=supabase.channel(`household-sync-${user.id}-${deviceId}`).on('postgres_changes',{event:'*',schema:'public',table:'household_sync_state',filter:`user_id=eq.${user.id}`},payload=>{const row=payload.new;if(!row)return;const rev=Number(row.revision)||0;if(String(row.writer_device||'')===String(deviceId))return;if(rev<=remoteRevision)return;setTimeout(async()=>{try{const meta=getMeta(),local=stateNow(),dirty=!!meta.syncedFingerprint&&fingerprint(local)!==meta.syncedFingerprint;if(dirty){const remote=await decryptState(row,getPass());blockConflict(remote,row,'他端末の更新と、この端末の未同期変更が競合');return}await applyRemote(row,'他端末の更新を即時反映しました。')}catch(e){status('同期エラー',e.message)}},0)}).subscribe(s=>{if(s==='SUBSCRIBED'&&syncReady)status('Realtime接続中',`自動同期ON · revision ${remoteRevision}`);if(s==='CHANNEL_ERROR'||s==='TIMED_OUT')status('同期再接続中','Realtime接続を再確立しています。')})}

async function initializeSync(reason='自動確認'){if(initInFlight){initQueuedReason=reason||initQueuedReason||'再確認';return}const seq=++initSeq;lastInitStage='precheck';lastInitError='';renderSafetyUi();if(!user||!accessToken){lastInitStage='no-session';renderSafetyUi();return}if(syncBlocked){lastInitStage='blocked';renderSafetyUi();return}initInFlight=true;lastInitStartedAt=Date.now();let secret;try{lastInitStage='passphrase';secret=getPass()}catch(e){syncReady=false;lastInitError=e.message||String(e);lastInitStage='passphrase-missing';status('Realtime待機','暗号化パスフレーズを入力すると同期を開始します。');renderSafetyUi();initInFlight=false;return}try{lastInitStage='fetch-remote';renderSafetyUi();status('同期確認中',`${reason}：クラウド更新番号を照合しています。`);
const header=await fetchRemoteRevision();if(seq!==initSeq)return;
const local=stateNow(),localFp=fingerprint(local),localScore=stateScore(local),meta=getMeta();
const metaRev=Number(meta.revision)||0;
// Do not fetch the 700KB+ encrypted ledger when we already have this exact
// cloud revision and its last-synced fingerprint. Revision-gated CAS still
// prevents local changes from overwriting a newer server revision.
if(header&&meta.syncedFingerprint&&metaRev>0&&Number(header.revision)===metaRev){
 remoteRevision=metaRev;syncReady=true;syncBlocked=false;
 if(localFp===meta.syncedFingerprint){
  setMeta(metaRev,local);clearConflictBackups();
  await subscribeRealtime();status('Realtime接続中',`更新番号一致・全件取得不要 · revision ${metaRev}`);
 }else{
  await pushCurrent(true);
  await subscribeRealtime();
 }
 return;
}
const row=header?await fetchRemote():null;if(seq!==initSeq)return;if(!row){remoteRevision=0;syncReady=true;if(localScore>0)await pushCurrent(true);await subscribeRealtime();return}status('同期確認中',`revision ${row.revision} を取得。復号して比較しています。`);const remote=await decryptState(row,secret);if(seq!==initSeq)return;const remoteFp=fingerprint(remote),remoteScore=stateScore(remote),rev=Number(row.revision)||1,hadMeta=!!meta.syncedFingerprint;if(localFp===remoteFp){remoteRevision=rev;setMeta(rev,local);syncReady=true;syncBlocked=false;clearConflictBackups();await subscribeRealtime();status('Realtime接続中',`同一データ · revision ${rev}`);return}if(!hadMeta){backupLocal('初回同期前の端末バックアップ',rev);if(localScore<=2&&remoteScore>2){await applyRemote(row,'クラウドの最新データを反映しました。');await subscribeRealtime();return}if(remoteScore<=2&&localScore>2){remoteRevision=rev;syncReady=true;await pushCurrent(true);await subscribeRealtime();return}blockConflict(remote,row,`初回同期で両方にデータがあります（端末 score ${localScore} / cloud score ${remoteScore}）`);return}const localDirty=localFp!==meta.syncedFingerprint;if(rev===metaRev){remoteRevision=rev;syncReady=true;if(localDirty)await pushCurrent(true);else clearConflictBackups();await subscribeRealtime();if(!localDirty)status('Realtime接続中',`同期済み · revision ${rev}`);return}if(rev>metaRev){if(localDirty){blockConflict(remote,row,'端末の未同期変更とクラウドの新しいrevisionが競合');return}await applyRemote(row,'クラウドの新しいrevisionを反映しました。');await subscribeRealtime();return}blockConflict(remote,row,'クラウドrevisionが端末履歴より古いため安全停止')}catch(e){syncReady=false;lastInitError=e.message||String(e);lastInitStage='error';status('同期エラー',lastInitError);scheduleRecovery('取得失敗後の再照合',e);renderSafetyUi()}finally{initInFlight=false;if(syncReady){clearRecovery();lastSuccessfulCheckAt=Date.now();lastInitStage='ready';window.dispatchEvent(new Event('householdShareCloudSyncedV160'))}renderSafetyUi();if(initQueuedReason){const pending=initQueuedReason;initQueuedReason='';queueInitialize(pending)}}}
function isTransientSyncFailure(e){
 const msg=String(e?.message||e);
 return /タイムアウト|Failed to fetch|NetworkError|Load failed|network request failed|通信が切断/i.test(msg)||
  (msg.includes('失敗')&&[408,429,500,502,503,504].some(status=>msg.includes('('+status+')')));
}
// Always refetch and compare remote revision after an uncertain write result.
function clearRecovery(){clearTimeout(recoveryTimer);recoveryTimer=null;recoveryFailures=0}
function scheduleRecovery(reason,e){
 if(!user||syncBlocked||!isTransientSyncFailure(e))return;
 if(navigator.onLine===false){
  status('オフライン','端末に保存済み。オンライン復帰後に安全に再照合します。');return;
 }
 recoveryFailures=Math.min(7,recoveryFailures+1);
 const wait=Math.min(120000,4000*2**(recoveryFailures-1));
 clearTimeout(recoveryTimer);
 status('同期再試行待ち',`${String(e?.message||e)} · 約${Math.ceil(wait/1000)}秒後にクラウドを再確認します。端末のデータは保持しています。`);
 recoveryTimer=setTimeout(()=>{
  recoveryTimer=null;
  if(user&&!syncBlocked&&navigator.onLine!==false)queueInitialize(reason);
 },wait);
}
function queueInitialize(reason){initQueuedReason=reason||initQueuedReason||'再確認';clearTimeout(initTimer);const wait=Math.max(150,INIT_MIN_INTERVAL_MS-(Date.now()-lastInitStartedAt));initTimer=setTimeout(()=>{initTimer=null;const next=initQueuedReason||reason||'再確認';initQueuedReason='';initializeSync(next)},wait)}

window.cloudSyncOnLocalSave=()=>{if(!user){window.setTreasurySaveStatus?.('ローカル保存済み');return}if(syncBlocked){status('同期保留','競合解決までクラウド保存を停止しています。');return}if(($('vaultPassphrase')?.value||sessionStorage.getItem(SESSION_PASS_KEY)||localStorage.getItem(DEVICE_PASS_KEY)||'').length<8){status('Realtime待機','パスフレーズ入力後に同期します。');return}const local=stateNow(),meta=getMeta();if(syncReady&&meta.syncedFingerprint&&fingerprint(local)===meta.syncedFingerprint){window.setTreasurySaveStatus?.('ローカル＋Realtime同期済み');return}if(!syncReady){if(initInFlight){initQueuedReason='ローカル保存後の再確認';return}if(Date.now()-lastInitStartedAt>=INIT_MIN_INTERVAL_MS)queueInitialize('ローカル保存後の再確認');return}schedulePush()};

$('cloudSignUpBtn').onclick=async()=>{try{const{email,password}=creds();const{data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:APP_URL}});if(error)throw error;if(data.session){user=data.user;accessToken=data.session.access_token;setAuthUi();queueInitialize('登録直後')}else{status('確認待ち','確認メールで認証後、サインインしてください。')}}catch(e){status('登録エラー',e.message);alert(e.message)}};
$('cloudSignInBtn').onclick=async()=>{status('認証中','サインインを確認しています。');try{const{email,password}=creds();const{data,error}=await Promise.race([supabase.auth.signInWithPassword({email,password}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('認証が時間切れです。接続を確認して再試行してください。')),30000))]);if(error)throw error;user=data.user;accessToken=data.session?.access_token||'';setAuthUi();status('サインイン済み','REST同期を開始します。');queueInitialize('サインイン直後')}catch(e){status('認証エラー',e.message);alert(e.message)}};
$('cloudPasskeySignInBtn').onclick=async()=>{try{const{data,error}=await supabase.auth.signInWithPasskey();if(error)throw error;user=data.user;accessToken=data.session?.access_token||'';setAuthUi();status('サインイン済み','パスキーで認証しました。');queueInitialize('パスキー認証直後')}catch(e){status('パスキー認証エラー',e.message);alert(e.message)}};
$('cloudPasskeyEnrollBtn').onclick=async()=>{try{const{error}=await supabase.auth.registerPasskey();if(error)throw error;status('パスキー登録済み','この端末で次回からパスキーを使えます。')}catch(e){status('パスキー登録エラー',e.message);alert(e.message)}};
$('cloudSignOutBtn').onclick=async()=>{syncReady=false;syncBlocked=false;remoteRevision=0;initSeq++;clearRecovery();clearTimeout(pushTimer);if(channel){try{await supabase.removeChannel(channel)}catch{}channel=null}await supabase.auth.signOut();user=null;accessToken='';setAuthUi();status('未サインイン','サインアウトしました。')};
const sessionPass=sessionStorage.getItem(SESSION_PASS_KEY)||localStorage.getItem(DEVICE_PASS_KEY)||'';if(sessionPass&&$('vaultPassphrase')){$('vaultPassphrase').value=sessionPass;sessionStorage.setItem(SESSION_PASS_KEY,sessionPass)}
$('vaultPassphrase')?.addEventListener('input',()=>{clearTimeout(passTimer);const p=$('vaultPassphrase').value;if(p.length>=8){sessionStorage.setItem(SESSION_PASS_KEY,p);localStorage.setItem(DEVICE_PASS_KEY,p);passTimer=setTimeout(()=>queueInitialize('パスフレーズ更新'),400)}else{sessionStorage.removeItem(SESSION_PASS_KEY);localStorage.removeItem(DEVICE_PASS_KEY);syncReady=false;status('Realtime待機','8文字以上の暗号化パスフレーズを入力してください。')}});
window.addEventListener('online',()=>{clearRecovery();queueInitialize('オンライン復帰')});
window.addEventListener('focus',()=>{
 // Returning from keyboard/app switch can emit focus repeatedly on iOS.
 if(user&&accessToken&&(!syncReady||Date.now()-lastSuccessfulCheckAt>30000))queueInitialize('画面復帰');
});
supabase.auth.onAuthStateChange((event,session)=>{user=session?.user||null;accessToken=session?.access_token||'';setAuthUi();renderSafetyUi();if(!user){syncReady=false;return}if(event==='TOKEN_REFRESHED'){try{supabase.realtime.setAuth(accessToken)}catch{}}
 if(event==='SIGNED_IN'||(event==='TOKEN_REFRESHED'&&!syncReady))queueInitialize(`Auth ${event}`)});
ensureSafetyUi();renderSafetyUi();
(async()=>{try{lastInitStage='boot-session';renderSafetyUi();const{data,error}=await supabase.auth.getSession();if(error)throw error;user=data.session?.user||null;accessToken=data.session?.access_token||'';setAuthUi();renderSafetyUi();if(user&&accessToken)await initializeSync('起動時セッション');else status('未サインイン','同じアカウントでPC/スマホを接続してください。')}catch(e){lastInitError=e.message||String(e);lastInitStage='boot-error';status('認証エラー',lastInitError);renderSafetyUi()}})();

// Only the logged-in owner can use this JWT to publish a sanitized family summary.
window.householdShareSyncContext=()=>({token:accessToken,revision:remoteRevision,ready:syncReady,blocked:syncBlocked});

