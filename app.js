const KEY='householdTreasuryMVP';
const SCHEMA_VERSION=2;
const empty=()=>({
  schemaVersion:SCHEMA_VERSION,
  settings:{cash:0,reserve:0,salary:0,salaryDay:18,reservedSpecial:0},
  assets:{bank:0,investment:0,ideco:0,other:0,liabilities:0,revolvingBalance:0},
  rules:[],events:[],overrides:[],history:[],imports:[],
  cashTransactions:[],cashExpenses:[],purchaseEvents:[],cardSettlements:[],investmentEvents:[],assetSnapshots:[],reviewQueue:[],
  importRules:null
});
let state=empty();
const $=id=>document.getElementById(id);
const yenFormatter=new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0});
const yen=n=>yenFormatter.format(Number(n)||0);
const iso=d=>{const x=new Date(d);return Number.isNaN(x.getTime())?'':`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};
const ym=d=>iso(d).slice(0,7);
const today=()=>iso(new Date());
const normalizeText=s=>String(s??'').normalize('NFKC').replace(/[\s　]+/g,'').toUpperCase();
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[m]));
const hash32=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(16)};

function normalize(){
  const legacyAssets=state.assets||{};
  if(Array.isArray(state.wealth)&&!Array.isArray(state.history))state.history=state.wealth.map(r=>({month:r[0],bank:+r[1]||0,investment:+r[2]||0,ideco:0,liabilities:+r[3]||0,other:(+r[4]||0)-(+r[1]||0)-(+r[2]||0)+(+r[3]||0)}));
  if(Array.isArray(state.importHistory)&&!Array.isArray(state.imports))state.imports=state.importHistory;
  state.settings={...empty().settings,...state.settings};
  state.assets={...empty().assets,...legacyAssets,bank:legacyAssets.bank??legacyAssets.workingCash??state.settings.cash??0,other:legacyAssets.other??legacyAssets.otherBank??0,liabilities:legacyAssets.liabilities??legacyAssets.liability??0};
  for(const k of ['rules','events','overrides','history','imports','cashTransactions','cashExpenses','purchaseEvents','cardSettlements','investmentEvents','assetSnapshots','reviewQueue'])if(!Array.isArray(state[k]))state[k]=[];
  if(!state.assets.bank&&state.settings.cash)state.assets.bank=state.settings.cash;
  state.schemaVersion=SCHEMA_VERSION;
}
function load(){try{state=JSON.parse(localStorage.getItem(KEY))||empty()}catch{state=empty()}normalize();injectUi()}
function save(){localStorage.setItem(KEY,JSON.stringify(state));$('saveStatus').textContent='ローカル保存済み';window.cloudSyncOnLocalSave?.()}
function lastDay(y,m){return new Date(y,m,0).getDate()}
function ruleDate(y,m,d){return `${y}-${String(m).padStart(2,'0')}-${String(Math.min(d,lastDay(y,m))).padStart(2,'0')}`}
function nextSalaryDate(){const now=new Date(),day=Number(state.settings.salaryDay)||18;let d=new Date(now.getFullYear(),now.getMonth(),Math.min(day,lastDay(now.getFullYear(),now.getMonth()+1)));if(iso(d)<today())d=new Date(now.getFullYear(),now.getMonth()+1,Math.min(day,lastDay(now.getFullYear(),now.getMonth()+2)));return iso(d)}

function generated(days=90){
  const from=new Date();from.setHours(0,0,0,0);const to=new Date(from);to.setDate(to.getDate()+days);
  let out=[...state.events];
  for(let d=new Date(from.getFullYear(),from.getMonth(),1);d<=to;d.setMonth(d.getMonth()+1)){
    const y=d.getFullYear(),m=d.getMonth()+1,month=`${y}-${String(m).padStart(2,'0')}`;
    for(const r of state.rules.filter(x=>x.enabled!==false)){
      let amount=Number(r.amount)||0;const o=state.overrides.find(x=>x.name===r.name&&x.month===month);if(o)amount=Number(o.amount)||0;
      out.push({id:`rule:${r.id}:${month}`,date:ruleDate(y,m,r.day||1),name:r.name,amount,type:r.type||'fixed',ordinary_or_special:r.ordinary_or_special||'ORDINARY',generated:true,source:'rule'});
    }
  }
  // Salary is a canonical forecast occurrence, even when no salary rule exists.
  const monthlySalary=Math.max(0,Number(state.settings?.salary)||0);
  if(monthlySalary){
    const salaryDay=Math.min(31,Math.max(1,Number(state.settings?.salaryDay)||18));
    for(let d=new Date(from.getFullYear(),from.getMonth(),1);d<=to;d.setMonth(d.getMonth()+1)){
      const y=d.getFullYear(),m=d.getMonth()+1;
      const salaryDate=ruleDate(y,m,salaryDay);
      if(salaryDate<iso(from)||salaryDate>iso(to))continue;
      const existing=out.some(e=>e.date===salaryDate && (String(e.type||'').toUpperCase().includes('SALARY')||/給与|俸給/.test(String(e.name||''))));
      if(!existing)out.push({id:'salary:'+salaryDate.slice(0,7),date:salaryDate,name:'給与',amount:monthlySalary,type:'SALARY',generated:true,source:'settings_salary'});
    }
  }
  for(const s of state.cardSettlements){
    if(!s.due_date)continue;
    const amount=-Math.abs(Number(s.amount)||0);
    if(!amount)continue;
    const statementCard=s.card_statement_v301&&(state.masters?.cards||[]).find(c=>String(c.id)===String(s.card_master_id));
    if(statementCard&&window.householdCardStatementV301?.bankMatch(state,statementCard,s.due_date))continue;
    const duplicate=out.some(e=>e.date===s.due_date&&Number(e.amount)===amount&&
      (!statementCard||String(e.card||'')===String(s.card)));
    if(!duplicate)out.push({id:`settlement:${s.settlement_id}`,date:s.due_date,name:`${s.card}カード支払`,amount,type:'CARD_SETTLEMENT',ordinary_or_special:'DEBT',generated:true,source:'card_settlement'});
  }
  return out.filter(e=>e.date>=iso(from)&&e.date<=iso(to)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.name).localeCompare(String(b.name)));
}
function forecast(days=90){
  let bal=Number(state.settings.cash)||0,low=bal,lowDate=today(),rows=[];
  for(const e of generated(days)){bal+=Number(e.amount)||0;rows.push({...e,balance:bal});if(bal<low){low=bal;lowDate=e.date}}
  const safety=Number(state.settings.reserve)||0,reserved=Number(state.settings.reservedSpecial)||0;
  return{rows,low,lowDate,safeToSpend:Math.max(0,low-safety-reserved),endBalance:bal};
}
function forecastUntil(date){const days=Math.max(0,Math.ceil((new Date(date)-new Date(today()))/86400000));return forecast(days)}
function treasuryLiabilityTotal(st){const list=st?.masters?.liabilities;if(!Array.isArray(list))return Math.max(0,Number(st?.assets?.liabilities)||0);return list.filter(x=>x.active!==false).reduce((sum,x)=>{for(const v of [x.balance,x.referenceBalance,x.reference_balance])if(v!==null&&v!==''&&Number.isFinite(Number(v)))return sum+Math.max(0,Number(v));return sum},0)}
window.householdLiabilityTotalV246=treasuryLiabilityTotal;
function net(){const a=state.assets;return (a.bank||0)+(a.investment||0)+(a.ideco||0)+(a.other||0)-treasuryLiabilityTotal(state)}
function monthEconomicTotals(){
  const m=ym(new Date());let ordinary=0,special=0,investment=0,debt=0;
  for(const p of state.purchaseEvents.filter(x=>String(x.purchase_date||'').startsWith(m)&&
     x.count_in_spending!==false&&x.reconciliation_status!=='ABSORBED_DUPLICATE'&&
     !x.is_refinanced&&!x.is_refinance_adjustment&&
     String(x.economic_type||'EXPENSE').toUpperCase()==='EXPENSE')){const a=Math.abs(Number(p.original_amount)||0);if(p.ordinary_or_special==='SPECIAL')special+=a;else if(p.ordinary_or_special==='INVESTMENT')investment+=a;else if(p.ordinary_or_special==='DEBT')debt+=a;else ordinary+=a}
  for(const t of state.cashTransactions.filter(x=>String(x.date||'').startsWith(m))){const a=Math.abs(Math.min(0,Number(t.amount)||0));if(!a)continue;if(t.cashflow_type==='INVESTMENT_CONTRIBUTION')investment+=a;else if(t.cashflow_type==='DEBT_PRINCIPAL'||t.cashflow_type==='DEBT_INTEREST')debt+=a;else if(!t.is_transfer&&!['CARD_SETTLEMENT'].includes(t.cashflow_type)){if(t.ordinary_or_special==='SPECIAL')special+=a;else ordinary+=a}}
  return{ordinary,special,investment,debt};
}

// Presentation only: never promote scheduled movements to verified bank data.
function updateBankBalanceKpiV237(actual,projected,asOf,now=today()){
  const kpi=$('kpiCash'),label=kpi?.parentElement?.querySelector('.muted'),detail=$('kpiCashBasisV237');
  const valid=projected!==null&&projected!==undefined&&projected!==''&&Number.isFinite(Number(projected));
  const dated=/^\d{4}-\d{2}-\d{2}$/.test(String(asOf||''));
  const estimated=valid&&dated&&String(asOf)<now;
  const set=(el,value)=>{if(el&&el.textContent!==value)el.textContent=value};
  set(kpi,yen(estimated?Number(projected):Number(actual)||0));
  set(label,estimated?'推定残高（予定反映）':'記録残高');
  set(detail,estimated?'記録残高 '+yen(actual)+' · '+asOf+' 時点／本日予定は別':dated?'基準日 '+asOf:'基準日未確認');
}
window.updateBankBalanceKpiV237=updateBankBalanceKpiV237;

function injectUi(){
  const cashLabel=$('kpiCash')?.parentElement?.querySelector('.muted');if(cashLabel)cashLabel.textContent='記録残高';
  const safeLabel=$('kpiInvest')?.parentElement?.querySelector('.muted');if(safeLabel)safeLabel.textContent='安全に使える額';
  if(!$('forecastHorizon')){
    const controls=document.querySelector('#cashflow .card .controls');
    if(!controls)return;
    const sel=document.createElement('select');sel.id='forecastHorizon';sel.innerHTML='<option value="30">30日</option><option value="60">60日</option><option value="90" selected>90日</option>';sel.onchange=()=>render();controls.prepend(sel);
  }
}

function render(){
  // Rendering heavy forecasts and rule tables is not a dependency of Imports,
  // the transaction editor, or the separately-rendered expense hub.
  const active=document.querySelector?.('.page.active')?.id||'dashboard';
  if(active==='imports'||active==='expenses'||active==='transactions'||active==='sync')return;
  if(active==='settings'){
    renderRules();
    if($('cash'))$('cash').value=state.settings.cash;
    if($('reserve'))$('reserve').value=state.settings.reserve;
    if($('salary'))$('salary').value=state.settings.salary;
    if($('salaryDay'))$('salaryDay').value=state.settings.salaryDay;
    return;
  }
  if(active==='wealth'){
    window.householdWealthHistoryV292?.render(state);
    const rows=window.householdWealthHistoryV292?.monthlyHistoryRows(state)||[];
    const amount=v=>v==null?'—':yen(v);
    const sourceLabel={archive:'旧Excel',app:'アプリ',ideco:'iDeCoのみ'};
    $('wealthBody').innerHTML=rows.map(h=>
      `<tr><td>${esc(h.month)}<div class="tiny">${sourceLabel[h.source]||''}</div></td><td>${amount(h.deposits)}</td><td>${amount(h.investments)}</td><td>${amount(h.ideco)}</td><td>${amount(h.debt)}</td><td>${amount(h.net)}</td></tr>`
    ).join('');
    return;
  }
  // v214: calculate only what the visible page needs.
  if(active==='cashflow')return;
  const f90=forecast(90);
  $('kpiNet').textContent=yen(net());updateBankBalanceKpiV237(state.settings.cash,f90.planningStartBalanceV102,state.settings.cashAsOf||state.bankBalanceAsOf);$('kpiLow').textContent=yen(f90.low);$('kpiLowDate').textContent=f90.lowDate;$('kpiInvest').textContent=yen(f90.safeToSpend);$('kpiInvest').className=f90.safeToSpend>100000?'good':f90.safeToSpend>0?'warn':'bad';
  $('safety').innerHTML=f90.low>=state.settings.reserve?`90日最低残高は安全資金を <b>${yen(f90.low-state.settings.reserve)}</b> 上回ります。`:`安全資金を <b>${yen(state.settings.reserve-f90.low)}</b> 下回る見込みです。`;
  $('nextEvents').innerHTML=f90.rows.slice(0,8).map(e=>`<div class="row"><div>${esc(e.name)}<div class="tiny">${e.date} · ${esc(e.type||'')}</div></div><div class="amt ${e.amount<0?'bad':'good'}">${e.amount>0?'+':''}${yen(e.amount)}</div></div>`).join('')||'<div class="muted">予定なし</div>';
  const a=state.assets;$('assets').innerHTML=[['預金/流動',a.bank],['投資',a.investment],['iDeCo',a.ideco],['その他',a.other],['負債',-treasuryLiabilityTotal(state)],['リボ残高',-a.revolvingBalance]].map(x=>`<div class="row"><span>${x[0]}</span><span class="amt">${yen(x[1])}</span></div>`).join('');
  // Hidden Cash Flow and Wealth tables are not rebuilt on Dashboard.
  if($('cash'))$('cash').value=state.settings.cash;if($('reserve'))$('reserve').value=state.settings.reserve;if($('salary'))$('salary').value=state.settings.salary;if($('salaryDay'))$('salaryDay').value=state.settings.salaryDay;
  // Settings rules render only on the Settings tab.
}
function renderRules(){$('rules').innerHTML=state.rules.map((r,i)=>`<div class="row"><div><b>${esc(r.name)}</b><div class="tiny">毎月${r.day}日 · ${esc(r.type||'fixed')}</div></div><div class="controls"><span class="amt ${r.amount<0?'bad':'good'}">${yen(r.amount)}</span><button class="btn secondary" onclick="editRule(${i})">編集</button><button class="btn secondary" onclick="delRule(${i})">削除</button></div></div>`).join('')||'<div class="muted">固定費ルールなし</div>'}
window.delEvent=id=>{state.events=state.events.filter(e=>String(e.id)!==String(id));save();render()};
window.delRule=i=>{state.rules.splice(i,1);save();render()};
window.editRule=i=>{const r=state.rules[i],name=prompt('名称',r.name);if(!name)return;const day=+prompt('引落日',r.day),amount=+prompt('金額（支出はマイナス）',r.amount);if(!Number.isFinite(day)||!Number.isFinite(amount))return;Object.assign(r,{name,day,amount});save();render()};
$('addEvent').onclick=()=>{const date=prompt('日付 YYYY-MM-DD',today());if(!date)return;const name=prompt('内容','臨時支出');if(!name)return;const amount=+prompt('金額（支出はマイナス）','-10000');if(!Number.isFinite(amount))return;state.events.push({id:crypto.randomUUID(),date,name,amount,type:'OTHER_SPECIAL',ordinary_or_special:'SPECIAL'});save();render()};
$('addRule').onclick=()=>{const name=prompt('名称','固定費');if(!name)return;const day=+prompt('毎月何日','27'),amount=+prompt('金額（支出はマイナス）','-10000');if(!Number.isFinite(day)||!Number.isFinite(amount))return;state.rules.push({id:crypto.randomUUID(),name,day,amount,type:'OTHER_FIXED',ordinary_or_special:'ORDINARY',enabled:true});save();render()};
$('saveSettings').onclick=()=>{state.settings.reserve=+$('reserve')?.value||0;state.settings.salary=+$('salary')?.value||0;state.settings.salaryDay=Number(state.settings.salaryDay)||18;let r=state.rules.find(x=>x.id==='salary');if(state.settings.salary){if(!r){r={id:'salary',name:'給与',type:'INCOME_SALARY',ordinary_or_special:'ORDINARY',enabled:true};state.rules.push(r)}r.day=state.settings.salaryDay;r.amount=Math.abs(state.settings.salary)}save();render()};
$('snapshot').onclick=()=>{const month=ym(new Date()),a=state.assets,s={month,bank:a.bank||state.settings.cash,investment:a.investment||0,ideco:a.ideco||0,other:a.other||0,liabilities:treasuryLiabilityTotal(state)};state.history=state.history.filter(x=>x.month!==month);state.history.push(s);state.history.sort((a,b)=>a.month.localeCompare(b.month));save();render()};

function parseCsv(text,separator=','){
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());return lines.map(line=>{let a=[],v='',q=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(q&&line[i+1]==='"'){v+='"';i++}else q=!q}else if(c===separator&&!q){a.push(v);v=''}else v+=c}a.push(v);return a.map(x=>x.trim())});
}
function number(s){const t=String(s??'').replace(/[¥￥,\s]/g,'');return /^[-+]?\d+(\.\d+)?$/.test(t)?+t:null}
function parseDate(s){const t=String(s??'').trim();if(/^\d{8}$/.test(t))return `${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)}`;if(/^\d{4}[\/-]\d{1,2}[\/-]\d{1,2}$/.test(t)){const [y,m,d]=t.split(/[\/-]/);return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`};return t}
function rowObj(headers,row){const o={};headers.forEach((h,i)=>o[h]=row[i]??'');return o}
function findHeader(rows,needles){return rows.findIndex(r=>needles.every(n=>r.some(c=>String(c).includes(n))))}
async function fileHash(buf){const d=await crypto.subtle.digest('SHA-256',buf);return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('')}
function decode(buf,encoding){return new TextDecoder(encoding).decode(buf)}
function detectSource(file,buf){
  const name=file.name;let utf=decode(buf,'utf-8'),sjis='';try{sjis=decode(buf,'shift-jis')}catch{}
  const probes=[utf,sjis];
  if(/^RB-torihikimeisai.*\.csv$/i.test(name)||probes.some(t=>t.includes('取引日')&&t.includes('入出金(円)')&&t.includes('取引後残高(円)')))return{type:'bank_main',encoding:'shift-jis',text:sjis};
  if(name==='ゆうちょCSV.csv'||probes.some(t=>t.includes('入出金明細ＩＤ')&&t.includes('受入金額')))return{type:'bank_yucho',encoding:'shift-jis',text:sjis};
  if(/^enavi.*\.csv$/i.test(name)||utf.includes('利用店名・商品名'))return{type:'rakuten_card',encoding:'utf-8',text:utf};
  if(/^2026-2025\.csv$/i.test(name)||probes.some(t=>t.includes('確定情報')&&t.includes('ご利用金額')))return{type:'mufg_dc_jal_card',encoding:'shift-jis',text:sjis};
  if(/^Withdrawallist_.*\.csv$/i.test(name)||probes.some(t=>t.includes('入出金日')&&t.includes('入金額[円]')&&t.includes('出金額[円]')))return{type:'broker_cashflow',encoding:'shift-jis',text:sjis};
  if(/^assetbalance\(all\)_.*\.csv$/i.test(name))return{type:'broker_asset_snapshot',encoding:'shift-jis',text:sjis};
  if(/^tradehistory\(INVST\)_.*\.csv$/i.test(name))return{type:'broker_trade_mutual_fund',encoding:'shift-jis',text:sjis};
  if(/^tradehistory\(JP\)_.*\.csv$/i.test(name))return{type:'broker_trade_jp',encoding:'shift-jis',text:sjis};
  if(/^tradehistory\(US\)_.*\.csv$/i.test(name))return{type:'broker_trade_us',encoding:'shift-jis',text:sjis};
  return{type:'unknown',encoding:'utf-8',text:utf};
}
function classifyBank(desc,amount){
  const n=normalizeText(desc);let r={category:'UNKNOWN',ordinary_or_special:'ORDINARY',confidence:.4,is_transfer:false};
  if(amount>0&&/(ボーナス|賞与|期末勤勉|勤勉手当)/.test(n))r={category:'INCOME_BONUS',ordinary_or_special:'SPECIAL',confidence:1,is_transfer:false};
  else if(amount>0&&(n.includes('給与')||n.includes('俸給')))r={category:'INCOME_SALARY',ordinary_or_special:'ORDINARY',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('ラクテンカ－ト゛サ－ヒ゛ス')))r={category:'CARD_SETTLEMENT',ordinary_or_special:'DEBT',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('ミツヒ゛シＵＦＪニコス')))r={category:'DEBT_PRINCIPAL',ordinary_or_special:'DEBT',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('ＤＣカ－ト゛')))r={category:'CARD_SETTLEMENT',ordinary_or_special:'DEBT',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('シ゛エ－シ－ヒ゛－')))r={category:'CARD_SETTLEMENT',ordinary_or_special:'DEBT',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('コクミンネンキンキキンレンコ゛ウカイ')))r={category:'INVESTMENT_CONTRIBUTION',subcategory:'iDeCo',ordinary_or_special:'INVESTMENT',confidence:1,is_transfer:false};
  else if(n.includes(normalizeText('ラクテンショウケン')))r={category:'INTERNAL_TRANSFER',subcategory:'broker',ordinary_or_special:'TRANSFER',confidence:1,is_transfer:true};
  else if(n.includes(normalizeText('カ－ド出金'))||n.includes('ENET'))r={category:'CASH_WITHDRAWAL_UNCLASSIFIED',ordinary_or_special:'ORDINARY',confidence:.8,is_transfer:false};
  else if(amount>0&&n.includes(normalizeText('ニホンセイメイホケン')))r={category:'INCOME_INSURANCE',ordinary_or_special:'SPECIAL',confidence:.9,is_transfer:false};
  return r;
}
function classifyMerchant(merchant){
  const n=normalizeText(merchant),tests=[
    ['楽天キャッシュ','INVESTMENT_CONTRIBUTION','INVESTMENT',.95],['METLIFE','INSURANCE','ORDINARY',.95],['みんな電力','UTILITY_ELECTRICITY','ORDINARY',1],['ﾊﾁﾉﾍｴｷｶｶﾞｽ','UTILITY_GAS','ORDINARY',1],['ﾆﾎﾝｺｳｸｳ','TRAVEL','SPECIAL',1],['日本航空','TRAVEL','SPECIAL',1],['引越','MOVING_FURNITURE','SPECIAL',.95],['ｱ-ﾄﾋﾂｺｼ','MOVING_FURNITURE','SPECIAL',1],['ﾀｲﾔ','CAR_MAINTENANCE','SPECIAL',.9],['ｵｰﾄﾊﾞﾂｸｽ','CAR_MAINTENANCE','ORDINARY',.9],['ﾄﾖﾀｶﾛ','CAR_MAINTENANCE','ORDINARY',.9],['ｴﾈｵｽ','CAR_FUEL','ORDINARY',.9]
  ];
  for(const [p,c,o,conf] of tests)if(n.includes(normalizeText(p)))return{category:c,ordinary_or_special:o,confidence:conf};
  return{category:'UNKNOWN',ordinary_or_special:'ORDINARY',confidence:.4};
}
function bankKey(t){return [t.source,t.account||'',t.date,t.amount,normalizeText(t.description_raw),t.balance_after??''].join('|')}
function purchaseBaseKey(p){return[p.card,p.purchase_date,normalizeText(p.merchant_raw),p.original_amount].join('|')}
function addReview(item){if((item.confidence??1)<.7)state.reviewQueue.push({...item,id:crypto.randomUUID()})}
function upsertCash(items){let added=0,duplicates=0;const seen=new Set(state.cashTransactions.map(bankKey));for(const x of items){const k=bankKey(x);if(seen.has(k)){duplicates++;continue}seen.add(k);state.cashTransactions.push(x);addReview({source:x.source,date:x.date,description:x.description_raw,confidence:x.confidence});added++}return{added,duplicates}}
function upsertPurchases(items){let added=0,duplicates=0;const counts={};for(const p of state.purchaseEvents)counts[purchaseBaseKey(p)]=(counts[purchaseBaseKey(p)]||0)+1;for(const x of items){const base=purchaseBaseKey(x),same=state.purchaseEvents.filter(p=>purchaseBaseKey(p)===base);const exact=same.find(p=>p.source_file===x.source_file&&p.installment_number===x.installment_number&&p.billing_month===x.billing_month);if(exact){duplicates++;continue}x.occurrence_index=(counts[base]||0)+1;counts[base]=x.occurrence_index;state.purchaseEvents.push(x);addReview({source:x.card,date:x.purchase_date,merchant:x.merchant_raw,confidence:x.confidence});added++}return{added,duplicates}}

function parseBankMain(src,file){
  const rows=parseCsv(src.text),hi=findHeader(rows,['取引日','入出金(円)','取引後残高(円)']);if(hi<0)throw new Error('楽天銀行ヘッダーを認識できません。');const h=rows[hi],body=rows.slice(hi+1),items=[];
  for(const r of body){const o=rowObj(h,r),amount=number(o['入出金(円)']),bal=number(o['取引後残高(円)']);if(!o['取引日']||amount===null||bal===null)continue;const c=classifyBank(o['入出金内容'],amount);items.push({id:crypto.randomUUID(),source:'Rakuten Bank',source_file:file.name,account:'main',date:parseDate(o['取引日']),amount,balance_after:bal,description_raw:o['入出金内容'],cashflow_type:c.category,category:c.category,subcategory:c.subcategory||'',is_transfer:c.is_transfer,confidence:c.confidence,ordinary_or_special:c.ordinary_or_special})}
  for(let i=1;i<items.length;i++)if(items[i-1].balance_after+items[i].amount!==items[i].balance_after)throw new Error(`楽天銀行残高整合性エラー: ${items[i].date}`);
  const res=upsertCash(items),last=items.at(-1);if(last){state.settings.cash=last.balance_after;state.assets.bank=last.balance_after}return{...res,review:items.filter(x=>x.confidence<.7).length,source:'楽天銀行',latest:last?.date||'',balance:last?.balance_after};
}
function parseYucho(src,file){
  const rows=parseCsv(src.text),hi=findHeader(rows,['取引日','入出金明細ＩＤ']);if(hi<0)throw new Error('ゆうちょ明細ヘッダーを認識できません。');const h=rows[hi],items=[];for(const r of rows.slice(hi+1)){const o=rowObj(h,r),inAmt=number(o['受入金額（円）'])||0,outAmt=number(o['払出金額（円）'])||0;if(!o['取引日'])continue;const amount=inAmt-outAmt,desc=[o['詳細１'],o['詳細２']].filter(Boolean).join(' '),bal=number(o['現在（貸付）高']);const c=classifyBank(desc,amount);items.push({id:crypto.randomUUID(),source:'Yucho',source_file:file.name,account:'yucho',date:parseDate(o['取引日']),amount,balance_after:bal,description_raw:desc,cashflow_type:c.category,category:c.category,subcategory:c.subcategory||'',is_transfer:c.is_transfer,confidence:c.confidence,ordinary_or_special:c.ordinary_or_special})}const res=upsertCash(items);return{...res,review:items.filter(x=>x.confidence<.7).length,source:'ゆうちょ',latest:items.at(-1)?.date||''}}
function readRakutenCard(src,file){
  const rows=parseCsv(src.text),hi=findHeader(rows,['利用日','利用店名・商品名']);if(hi<0)throw new Error('楽天カードヘッダーを認識できません。');
  const h=rows[hi],items=[],fileMatch=file.name.match(/enavi(\d{4})(\d{2})/i),billingMonth=fileMatch?`${fileMatch[1]}-${fileMatch[2]}`:'';
  const payHeader=h.find(x=>/^\d{1,2}月支払金額$/.test(String(x).trim()));let settlementTotal=0;
  for(const r of rows.slice(hi+1)){
    const o=rowObj(h,r);if(!o['利用日'])continue;const merchant=o['利用店名・商品名']||'',amount=number(o['利用金額']);if(amount===null)continue;
    const payment=o['支払方法']||'',refi=/ﾍﾝｻｲﾍﾝｺｳ|返済方法変更ＷＥＢ|分割変更/i.test(merchant+' '+payment),c=classifyMerchant(merchant),inst=(payment.match(/(\d+)回/)||[])[1];
    if(payHeader){const pv=number(o[payHeader]);if(pv!==null)settlementTotal+=pv}
    items.push({purchase_id:hash32(['Rakuten',o['利用日'],normalizeText(merchant),amount].join('|')),card:'Rakuten',source_file:file.name,purchase_date:parseDate(o['利用日']),merchant_raw:merchant,merchant_normalized:normalizeText(merchant),original_amount:Math.abs(amount),rakuten_credit:amount<0,category:c.category,ordinary_or_special:c.ordinary_or_special,payment_method:payment,installment_count:inst?+inst:null,installment_number:null,is_refinanced:refi,billing_month:billingMonth||ym(parseDate(o['利用日'])),confidence:c.confidence,note:refi?'返済方法変更行。新規購入として集計しない。':''})
  }
  return {items,billingMonth,payHeader,settlementTotal};
}
function parseRakutenCard(src,file){
  const {items,billingMonth,payHeader,settlementTotal}=readRakutenCard(src,file);
  let added=0,duplicates=0,review=0;const withinFile={};
  for(const x of items.filter(x=>!x.is_refinanced)){
    const base=purchaseBaseKey(x),sameExisting=state.purchaseEvents.filter(p=>purchaseBaseKey(p)===base),isInstallment=/分割|リボ|回/.test(x.payment_method||'');
    if(isInstallment&&sameExisting.length){duplicates++;continue}
    const idx=(withinFile[base]||0)+1;withinFile[base]=idx;
    if(window.householdCardStatementV301?.hasRakutenLine(state,x,idx)){duplicates++;continue}
    const exact=sameExisting.find(p=>p.source_file===x.source_file&&Number(p.occurrence_index||1)===idx);if(exact){duplicates++;continue}
    x.occurrence_index=idx;state.purchaseEvents.push(x);if(x.confidence<.7){addReview({source:x.card,date:x.purchase_date,merchant:x.merchant_raw,confidence:x.confidence});review++}added++;
  }
  if(billingMonth&&payHeader&&settlementTotal){
    const [y,m]=billingMonth.split('-').map(Number),due=ruleDate(y,m,27),sid=`rakuten:${billingMonth}`;
    const rec={settlement_id:sid,card:'Rakuten',due_date:due,amount:Math.abs(settlementTotal),principal:null,fee_interest:null,remaining_balance:null,source_file:file.name,confidence:.95};
    const old=state.cardSettlements.find(x=>x.settlement_id===sid);if(old)Object.assign(old,rec);else state.cardSettlements.push(rec);
  }
  return{added,duplicates,review,source:'楽天カード',latest:items.map(x=>x.purchase_date).sort().at(-1)||''}
}
function parseMufg(src,file){
  const rows=parseCsv(src.text),hi=findHeader(rows,['確定情報','ご利用日','ご利用金額（円）']);if(hi<0)throw new Error('MUFG/DC/JALカードヘッダーを認識できません。');const h=rows[hi],raw=[],exact=new Set();for(const r of rows.slice(hi+1)){const o=rowObj(h,r);if(o['確定情報']!=='確定'||!o['ご利用日']||!o['ご利用店名（海外ご利用店名／海外都市名）'])continue;const amount=number(o['ご利用金額（円）']);if(amount===null)continue;const key=JSON.stringify(r);if(exact.has(key))continue;exact.add(key);const merchant=o['ご利用店名（海外ご利用店名／海外都市名）'],c=classifyMerchant(merchant);raw.push({purchase_id:hash32(['MUFG/DC/JAL',o['ご利用日'],normalizeText(merchant),amount].join('|')),card:'MUFG/DC/JAL',source_file:file.name,purchase_date:parseDate(o['ご利用日']),merchant_raw:merchant,merchant_normalized:normalizeText(merchant),original_amount:Math.abs(amount),category:c.category,ordinary_or_special:c.ordinary_or_special,payment_method:`${o['支払回数']||''} ${o['何回目']||''}`.trim(),installment_count:number(o['支払回数']),installment_number:number(o['何回目']),billing_month:parseDate(o['お支払日']).slice(0,7),confidence:c.confidence})}const res=upsertPurchases(raw);return{...res,review:raw.filter(x=>x.confidence<.7).length,source:'MUFG/DC/JAL',latest:raw.map(x=>x.purchase_date).sort().at(-1)||''}}
function parseBrokerCash(src,file){
  const rows=parseCsv(src.text),hi=findHeader(rows,['入出金日','入金額[円]','出金額[円]']);if(hi<0)throw new Error('楽天証券入出金ヘッダーを認識できません。');const h=rows[hi],items=[];for(const r of rows.slice(hi+1)){const o=rowObj(h,r);if(!o['入出金日'])continue;const amount=(number(o['入金額[円]'])||0)-(number(o['出金額[円]'])||0);items.push({id:crypto.randomUUID(),source:'Rakuten Securities',source_file:file.name,account:'broker',date:parseDate(o['入出金日']),amount,balance_after:null,description_raw:[o['内容'],o['出金先']].filter(Boolean).join(' '),cashflow_type:'INTERNAL_TRANSFER',category:'INTERNAL_TRANSFER',is_transfer:true,confidence:1,ordinary_or_special:'TRANSFER'})}const res=upsertCash(items);return{...res,review:0,source:'楽天証券 入出金',latest:items.at(-1)?.date||''}}
function parseAssetSnapshot(src,file){const text=src.text,find=label=>{const line=text.split(/\r?\n/).find(x=>x.includes(label));if(!line)return null;const nums=(line.match(/[-+]?\d[\d,]*/g)||[]).map(x=>number(x)).filter(x=>x!==null);return nums.at(-1)??null};const total=find('資産合計'),cash=find('預り金合計'),snap={snapshot_date:today(),institution:'Rakuten Securities',asset_type:'ALL',market_value:total,cash_balance:cash,source_file:file.name};state.assetSnapshots.push(snap);if(total!==null)state.assets.investment=total;return{added:1,duplicates:0,review:0,source:'楽天証券 資産残高',latest:today()}}
function parseTrade(src,file,type){const rows=parseCsv(src.text),hi=rows.findIndex(r=>r.some(c=>/約定日|受渡日|取引日/.test(c)));if(hi<0)throw new Error('楽天証券取引履歴ヘッダーを認識できません。');const h=rows[hi],items=[];for(const r of rows.slice(hi+1)){const o=rowObj(h,r),date=parseDate(o['約定日']||o['受渡日']||o['取引日']);if(!date)continue;const name=o['銘柄名']||o['ファンド名']||o['商品名']||'',side=o['売買']||o['取引区分']||'',amount=number(o['受渡金額']||o['約定金額']||o['金額']);items.push({investment_id:crypto.randomUUID(),date,broker:'Rakuten Securities',asset_type:type,security_name:name,side,amount:amount??0,quantity:number(o['数量']||o['口数']),account_type:o['口座']||'',source_file:file.name})}const existing=new Set(state.investmentEvents.map(x=>[x.date,x.asset_type,x.security_name,x.side,x.amount,x.quantity].join('|')));let added=0,duplicates=0;for(const x of items){const k=[x.date,x.asset_type,x.security_name,x.side,x.amount,x.quantity].join('|');if(existing.has(k)){duplicates++;continue}existing.add(k);state.investmentEvents.push(x);added++}return{added,duplicates,review:0,source:`楽天証券 取引履歴 ${type}`,latest:items.map(x=>x.date).sort().at(-1)||''}}

async function importOne(file){
  const buf=await file.arrayBuffer(),sha=await fileHash(buf);if(state.imports.some(x=>x.sha256===sha))return{source:'重複ファイル',added:0,duplicates:1,review:0,skipped:true};
  const src=detectSource(file,buf);let result;
  if(src.type==='bank_main')result=parseBankMain(src,file);else if(src.type==='bank_yucho')result=parseYucho(src,file);else if(src.type==='rakuten_card')result=parseRakutenCard(src,file);else if(src.type==='mufg_dc_jal_card')result=parseMufg(src,file);else if(src.type==='broker_cashflow')result=parseBrokerCash(src,file);else if(src.type==='broker_asset_snapshot')result=parseAssetSnapshot(src,file);else if(src.type==='broker_trade_mutual_fund')result=parseTrade(src,file,'MUTUAL_FUND');else if(src.type==='broker_trade_jp')result=parseTrade(src,file,'JP_STOCK');else if(src.type==='broker_trade_us')result=parseTrade(src,file,'US_STOCK');else throw new Error('未対応CSVです。既知ヘッダーと一致しないため自動推測はしません。');
  state.imports.unshift({at:new Date().toISOString(),file:file.name,sha256:sha,type:src.type,...result});save();return result;
}
// Display-only decoding: percent-encoded iPhone file names remain unchanged as
// source evidence, but are readable in the import result (no decode exceptions).
function importDisplayName(file){
 const raw=String(file?.name||'');
 if(!/%[0-9a-f]{2}/i.test(raw))return raw;
 try{return decodeURIComponent(raw)}catch{return raw}
}
async function readCsv(files){
 let changed=false;
 for(const file of [...files]){
  const div=document.createElement('div'),title=esc(importDisplayName(file));
  div.className='card';div.style.marginTop='10px';
  div.innerHTML='<div class="title">'+title+'</div><div class="muted">解析中...</div>';
  $('importResults').prepend(div);
  try{
   const r=await importCommonFileV244(file);
   div.innerHTML='<div class="title">'+title+' <span class="tag">'+esc(r.source)+'</span></div>'+
    (r.read!==undefined?'<div class="row"><span>読み込んだ件数</span><b>'+(r.read||0)+'件</b></div>':'')+
    '<div class="row"><span>追加</span><b>'+(r.added||0)+'件</b></div>'+
    '<div class="row"><span>重複除外</span><b>'+(r.duplicates||0)+'件</b></div>'+
    '<div class="row"><span>要確認</span><b>'+(r.review||0)+'件</b></div>'+
    (r.autoClassified!==undefined?'<div class="row"><span>自動分類</span><b>'+(r.autoClassified||0)+'件</b></div>':'')+
    (r.newFixedCandidates!==undefined?'<div class="row"><span>新しい固定費候補</span><b>'+(r.newFixedCandidates||0)+'件</b></div>':'')+
    (r.linkedCount!==undefined?'<div class="row"><span>自動リンク</span><b>'+(r.linkedCount||0)+'件</b></div>':'')+
    (r.detectedType||r.encoding?'<div class="tiny">判定 '+esc(r.detectedType||'')+' · '+esc(r.encoding||'')+'</div>':'')+
    (r.balance!==undefined?'<div class="row"><span>最新残高</span><b>'+yen(r.balance)+'</b></div>':'')+
    (r.message?'<div class="note" style="white-space:pre-wrap">'+esc(r.message)+'</div>':'');
   if(!r.skipped)changed=true;
  }catch(e){
   div.innerHTML='<div class="title bad">'+title+' · 取込停止</div><div class="note">'+esc(e.message)+'</div>';
  }
 }
 // A multi-file import should refresh the expensive dashboard once per batch,
 // not once for every status card, while leaving ledger/import actions intact.
 if(changed)render();
}

function importRuleSpec(obj){
  if(!obj||!obj.core_principles||!obj.forecast_defaults)return false;
  state.importRules=obj;const d=obj.forecast_defaults||{};
  state.settings.reserve=Number(d.safety_floor_initial)||state.settings.reserve;
  state.settings.salary=Number(d.monthly_salary_net)||state.settings.salary;state.settings.salaryDay=18;
  const defs=[
    ['salary','給与',18,Math.abs(Number(d.monthly_salary_net)||0),'INCOME_SALARY','ORDINARY'],
    ['wife-standard','妻 通常生活費',18,-Math.abs(Number(d.wife_standard_household)||0),'HOUSEHOLD_STANDARD','ORDINARY'],
    ['wife-card','妻 カード補填',19,-Math.abs(Number(d.wife_card_support_baseline)||0),'HOUSEHOLD_EXTRA','ORDINARY'],
    ['car-loan','車ローン',19,-Math.abs(Number(d.car_loan_monthly)||0),'CAR_LOAN','DEBT'],
    ['other-fixed','別固定支払',19,-Math.abs(Number(d.other_fixed_monthly)||0),'OTHER_FIXED','ORDINARY'],
    ['ideco','iDeCo',26,-Math.abs(Number(d.ideco_monthly)||0),'INVESTMENT_CONTRIBUTION','INVESTMENT'],
    ['water','水道',25,-Math.abs(Number(d.water_monthly)||0),'UTILITY_WATER','ORDINARY']
  ];
  for(const [id,name,day,amount,type,ord] of defs){if(!amount)continue;const old=state.rules.find(x=>x.id===id);const rec={id,name,day,amount,type,ordinary_or_special:ord,enabled:true};if(old)Object.assign(old,rec);else state.rules.push(rec)}
  for(const e of obj.known_future_events||[]){const id=`spec:${e.date}:${hash32(e.label)}`;const rec={id,date:e.date,name:e.label,amount:Number(e.amount)||0,type:e.type||(e.principal?'DEBT_PRINCIPAL':'OTHER_SPECIAL'),ordinary_or_special:e.type?.startsWith('INCOME_')?'SPECIAL':'DEBT',principal:e.principal,fee_interest:e.fee,remaining_balance:e.post_payment_balance,estimated:!!e.estimated};const old=state.events.find(x=>x.id===id);if(old)Object.assign(old,rec);else state.events.push(rec);if(e.post_payment_balance!==undefined)state.assets.revolvingBalance=Number(e.post_payment_balance)||state.assets.revolvingBalance}
  save();render();return true;
}

$('drop').onclick=()=>$('csvInput').click();$('csvInput').onchange=e=>{const files=[...e.target.files];e.target.value='';readCsv(files)};$('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();readCsv(e.dataTransfer.files)};
$('exportJson').onclick=()=>{const b=new Blob([JSON.stringify(state,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='household-treasury-backup.json';a.click();URL.revokeObjectURL(a.href)};
function legacySeedHistory(obj){
  return Array.isArray(obj?.wealth)?obj.wealth.map(r=>({month:r[0],bank:+r[1]||0,investment:+r[2]||0,ideco:0,liabilities:+r[3]||0,other:(+r[4]||0)-(+r[1]||0)-(+r[2]||0)+(+r[3]||0)})):[];
}
function isLegacyBootstrapState(obj){
  return !!obj&&typeof obj==='object'&&!obj.schemaVersion&&Array.isArray(obj.wealth)&&!Array.isArray(obj.cashTransactions);
}
function hasCanonicalLocalEvidence(st){
  return ['cashTransactions','cashExpenses','purchaseEvents','cardSettlements','investmentEvents','assetSnapshots','imports'].some(k=>Array.isArray(st?.[k])&&st[k].length>0);
}
function mergeRecordScore(x){
  if(!x||typeof x!=='object')return 0;
  return Object.values(x).reduce((n,v)=>n+(v!==null&&v!==''&&v!==undefined?1:0),0);
}
function evidenceKey(kind,x){
  if(!x||typeof x!=='object')return JSON.stringify(x);
  if(kind==='cashTransactions')return [x.source||'',x.account||'',x.date||'',Number(x.amount)||0,normalizeText(x.description_raw||x.description||'')].join('|');
  if(kind==='cashExpenses'){
    // CSV-issued IDs survive edits to amount/name/date/category. Keying by those
    // mutable fields creates a second cash expense when an old backup is merged.
    if(String(x.id||'').trim())return 'cash-expense-id:'+String(x.id).trim();
    return [x.date||'',normalizeText(x.description||x.description_raw||''),Number(x.amount)||0,x.category||'',x.spending_class||x.expense_scope||''].join('|');
  }
  if(kind==='purchaseEvents'&&x.purchase_id&&x.cardStatementV301)return 'purchase-id:'+String(x.purchase_id);
  if(kind==='purchaseEvents')return [x.card||'',x.purchase_date||'',normalizeText(x.merchant_raw||''),Number(x.original_amount)||0,Number(x.occurrence_index)||1,x.billing_month||'',Number(x.installment_number)||0].join('|');
  if(kind==='cardSettlements')return String(x.settlement_id||x.id||[x.card||'',x.due_date||'',Number(x.amount)||0].join('|'));
  if(kind==='investmentEvents')return [x.date||'',x.asset_type||'',x.security_name||'',x.side||'',Number(x.amount)||0,Number(x.quantity)||0,x.account_type||''].join('|');
  if(kind==='assetSnapshots')return [x.snapshot_date||x.date||'',x.institution||x.source||'',x.source_file||'',Number(x.market_value)||0,Number(x.cash_balance)||0].join('|');
  if(kind==='imports')return String(x.sha256||[x.file||'',x.type||'',x.at||''].join('|'));
  return JSON.stringify(x);
}
function mergeEvidenceArray(kind,localRows,incomingRows){
  const map=new Map();
  const local=Array.isArray(localRows)?localRows:[];
  const incoming=Array.isArray(incomingRows)?incomingRows:[];
  const reconciledIds=kind==='purchaseEvents'?new Set([...local,...incoming]
    .filter(x=>x?.cardStatementV301&&x.purchase_id).map(x=>String(x.purchase_id))):new Set();
  const keyOf=row=>row?.purchase_id&&reconciledIds.has(String(row.purchase_id))?
    'purchase-id:'+String(row.purchase_id):evidenceKey(kind,row);
  for(const row of local){
    const key=keyOf(row),old=map.get(key);
    if(!old||mergeRecordScore(row)>mergeRecordScore(old))map.set(key,structuredClone(row));
  }
  for(const row of incoming){
    const key=keyOf(row),old=map.get(key);
    if(old?.cardStatementV301&&!row?.cardStatementV301)continue;
    if(row?.cardStatementV301&&old&&!old.cardStatementV301){map.set(key,structuredClone(row));continue;}
    if(old?.card_statement_purchase_id && !row?.card_statement_purchase_id)continue;
    if(kind==='cashExpenses'&&old&&String(row.id||'')&&String(old.id||'')===String(row.id)
        &&(old.semantic_manual_override===true||Number(old.semantic_transaction_edit_version||0)>=108)){
      // Preserve the current user's reviewed/editable cash record when restoring
      // an older backup with the same immutable receipt ID.
      continue;
    }
    if(!old||mergeRecordScore(row)>mergeRecordScore(old))map.set(key,structuredClone(row));
  }
  return [...map.values()];
}
function prepareImportedBackup(obj){
  const local=structuredClone(state||{});
  if(isLegacyBootstrapState(obj)&&hasCanonicalLocalEvidence(local)){
    // PRIVATE_IMPORT is a bootstrap seed, not a destructive restore. Once bank/card/
    // asset evidence exists, keep the live state and only fill missing old wealth months.
    const out=local;
    const byMonth=new Map((Array.isArray(out.history)?out.history:[]).map(x=>[String(x.month||''),x]));
    for(const h of legacySeedHistory(obj))if(h.month&&!byMonth.has(h.month))byMonth.set(h.month,h);
    out.history=[...byMonth.values()].sort((a,b)=>String(a.month||'').localeCompare(String(b.month||'')));
    out.lastLegacyBootstrapMergeAt=new Date().toISOString();
    return out;
  }
  const out=structuredClone(obj);
  for(const kind of ['cashTransactions','cashExpenses','purchaseEvents','cardSettlements','investmentEvents','assetSnapshots','imports']){
    out[kind]=mergeEvidenceArray(kind,local[kind],out[kind]);
  }
  if(window.householdWealthHistoryV292)out.wealthArchiveV292=window.householdWealthHistoryV292.mergeBackup(local.wealthArchiveV292,out.wealthArchiveV292);
  return out;
}
window.householdTreasuryEvidenceMergeV104={mergeEvidenceArray,evidenceKey,hasCanonicalLocalEvidence};
// PLANNING_PATCH_V242_BEGIN
// Import only user-selected planning fields; never replace the live ledger.
function preparePlanningPatchV242(current,patch){
 const next=structuredClone(current),changed=[],skipped=[];
 const money=v=>Number.isSafeInteger(v)&&Math.abs(v)<=100000000;
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(patch?.format!=='treasury-planning-patch-v1')throw Error('更新ファイル形式が不正です');
 const apply=(label,obj,key,before,after)=>{
   if(eq(obj[key],after)){skipped.push(label+'：反映済み');return}
   if(!eq(obj[key],before)){skipped.push(label+'：端末で変更済みのため維持');return}
   obj[key]=after;changed.push(label+'：'+String(before)+' → '+String(after));
 };
 if(patch.salary){
   const {before,after}=patch.salary;
   if(!money(before)||!money(after)||after<=0||!next.settings)throw Error('給与の更新値が不正です');
   const old=next.settings.salary;
   apply('月給手取り',next.settings,'salary',before,after);
   if(old===before&&next.settings.salary===after){
     for(const rule of next.rules||[])if(rule.id==='salary'&&Number(rule.amount)===before)rule.amount=after;
   }
 }
 for(const x of patch.masters||[]){
   if(typeof x.id!=='string'||!money(x.before)||!money(x.after)||x.after<0)throw Error('マスター金額が不正です');
   const m=(next.masters?.fixedExpenses||[]).find(y=>y.id===x.id);
   if(!m||m.active===false||m.name!==x.name){skipped.push(x.name+'：対象なし・変更済み');continue}
   const old=m.amount;
   apply(m.name,m,'amount',x.before,x.after);
   if(old===x.before&&m.amount===x.after){
     if(Array.isArray(m.bonusAllocations)&&m.bonusAllocations.length===1&&Number(m.bonusAllocations[0].amount)===old)m.bonusAllocations[0].amount=x.after;
     m.planningNoteV242=String(x.note||'').slice(0,300);
   }
 }
 for(const x of patch.incomeMasters||[]){
   const date=String(x.plannedDate||''),d=new Date(date+'T00:00:00Z');
   if(!/^patch:[a-z0-9:-]{1,100}$/.test(x.id)||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==date||
      !money(x.amount)||x.amount<=0||x.cadence!=='BIMONTHLY'||
      typeof x.name!=='string'||!x.name.trim()||x.name.length>100)
     throw Error('隔月収入マスターの更新値が不正です');
   next.masters=next.masters||{};
   next.masters.fixedExpenses=Array.isArray(next.masters.fixedExpenses)?next.masters.fixedExpenses:[];
   const existing=next.masters.fixedExpenses.find(m=>m.id===x.id||
     (m.active!==false&&String(m.name||'').trim()===x.name.trim()&&m.cadence==='BIMONTHLY'));
   if(existing){skipped.push(x.name+'：既存予定を維持');continue}
   next.masters.fixedExpenses.push({id:x.id,name:x.name.trim(),amount:x.amount,cadence:'BIMONTHLY',
     plannedDate:date,dueDay:Number(date.slice(8,10)),active:true,template_kind:'SCHEDULE',
     economic_type:'INCOME',spending_class:null,expense_scope:'INCOME',ordinary_or_special:'INCOME',
     category:null,subcategory:null,paymentRoute:'DIRECT',payment_route:'DIRECT',forecastEnabled:true,
     createdAt:new Date().toISOString(),source:'planning-patch-v242'});
   changed.push(x.name+'：'+date+'から2か月ごと / '+x.amount+'円（予定）');
 }
 next.events=next.events||[];
 for(const [index,e] of (patch.events||[]).entries()){
   if(!e||!/^patch:[a-z0-9:-]{1,100}$/.test(e.id)||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!money(e.amount)||!e.amount||!['INCOME_OTHER','INCOME_BONUS','OTHER_SPECIAL'].includes(e.type)||typeof e.name!=='string'||!e.name.trim())throw Error(`予定の更新値が不正です（予定 ${index+1} 件目。識別子・日付・金額・区分・名称を確認してください）`);
   const existing=next.events.find(x=>x.id===e.id||(x.date===e.date&&Number(x.amount)===e.amount&&x.name===e.name));
   if(existing){skipped.push(e.name+'：既存予定を維持');continue}
   if((next.eventArchiveV104||[]).some(x=>x.id===e.id||x.source_event_id===e.id)){skipped.push(e.name+'：処理済み');continue}
   // Only suppress the expected inflow on a matching confirmed amount/date;
   // do not guess whether a spouse transfer was actually completed.
   if(e.amount>0&&(next.cashTransactions||[]).some(x=>x.date===e.date&&Number(x.amount)===e.amount)){skipped.push(e.name+'：銀行実績あり');continue}
   // Legacy imports accept INCOME_OTHER. An explicit income kind retains
   // the bonus classification when a patch also needs to work on those clients.
   const income=e.amount>0;
   const bonus=e.type==='INCOME_BONUS'||(e.type==='INCOME_OTHER'&&e.income_kind==='INCOME_BONUS');
   if(income===(e.type==='OTHER_SPECIAL'))throw Error('予定区分と金額の符号が不一致');
   if(bonus){
     const month=e.date.slice(0,7),date=new Date(e.date+'T00:00:00Z');
     if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==e.date)throw Error('賞与の予定日が不正です');
     const sameMonth=x=>String(x.date||'').startsWith(month+'-');
     const isBonus=x=>{
       const text=`${x.name||''} ${x.description_raw||x.description||''} ${x.type||x.cashflow_type||x.category||''}`;
       return Number(x.amount)>0 && /INCOME_BONUS|ボーナス|賞与|期末勤勉|勤勉手当/i.test(text) && !/金利|利息|INTEREST/i.test(text);
     };
     if((next.bonusPlans||[]).some(sameMonth)||next.events.some(x=>sameMonth(x)&&isBonus(x))||
       (next.cashTransactions||[]).some(x=>sameMonth(x)&&isBonus(x))){
       skipped.push(e.name+'：同じ月の賞与予定・実績を維持');continue;
     }
   }
   next.events.push({id:e.id,date:e.date,name:e.name.slice(0,100),amount:e.amount,type:bonus?'INCOME_BONUS':e.type,ordinary_or_special:income?'INCOME':'SPECIAL',expense_scope:income?'INCOME':'SPECIAL',economic_type:income?'INCOME':'EXPENSE',spending_class:income?null:'SPECIAL',future_kind:income?'INCOME':'EXPENSE',certainty:e.confirmed?'CONFIRMED':'ESTIMATED',estimated:!e.confirmed,recurring:'NONE',record_kind:'SCHEDULE',note:String(e.note||'').slice(0,300)});
   changed.push(e.name+'：'+e.date+' / '+e.amount+'円（予定）');
 }
 if(changed.length&&next.masters)next.masters.updatedAt=new Date().toISOString();
 return {next,changed,skipped};
}
function parsePlanningJsonV243(raw){
 return JSON.parse(String(raw||'').replace(/^\uFEFF/,'').trim());
}
// The common Import screen is the only entry point for planning patches.
// Keep the existing backup reader compatible, but never treat a patch as a backup.
function importPlanningPatchV242(obj){
 if(obj?.format!=='treasury-planning-patch-v1')return false;
 const p=preparePlanningPatchV242(state,obj);
 const message=['家計の部分更新（既存明細・残高は保持）',...p.changed,...p.skipped].join('\n');
 if(!p.changed.length)return {source:'家計更新',added:0,duplicates:p.skipped.length,review:0,skipped:true,message};
 if(!confirm(message+'\n\nこの内容を保存しますか？'))return {source:'家計更新',added:0,skipped:true,message:'更新をキャンセルしました。'};
 window.treasuryRecoverySnapshot?.('家計部分更新直前');
 if(window.replaceTreasuryState(p.next)===false)return {source:'家計更新',added:0,skipped:true,message:'変更なし'};
 window.setTreasurySaveStatus?.('家計部分更新済み');
 window.cloudSyncOnLocalSave?.();
 return {source:'家計更新',added:p.changed.length,duplicates:p.skipped.length,review:0,message};
}
function importWealthHistoryV292(obj){
 if(obj?.format!=='treasury-wealth-history-v1')return false;
 const api=window.householdWealthHistoryV292;
 if(!api)throw Error('資産履歴モジュールが未読込です。更新して再試行してください');
 const p=api.prepare(state,obj);
 const message='旧Excelの資産履歴 '+p.first+'〜'+p.last+'\n追加 '+p.added+'件 / 反映済み '+p.duplicates+'件\n現在の残高・明細・予算・投資予定を変更しません。';
 if(!p.added)return {source:'旧資産履歴',added:0,duplicates:p.duplicates,review:0,skipped:true,message};
 if(!confirm(message+'\n\n保存しますか？'))return {source:'旧資産履歴',added:0,skipped:true,message:'取込をキャンセルしました。'};
 window.treasuryRecoverySnapshot?.('旧資産履歴取込直前');
 const next={...state,[api.KEY]:p.rows};
 if(window.replaceTreasuryState(next)===false)return {source:'旧資産履歴',added:0,skipped:true,message:'変更なし'};
 window.setTreasurySaveStatus?.('旧資産履歴保存済み');
 window.cloudSyncOnLocalSave?.();
 return {source:'旧資産履歴',read:p.added+p.duplicates,added:p.added,duplicates:p.duplicates,review:0,message};
}
function wealthImportApiV295(){
 const loaded=window.householdWealthHistoryV292;
 if(loaded?.prepareIdeco&&loaded?.prepareRakuten)return loaded;
 const money=v=>Number.isSafeInteger(v)&&Math.abs(v)<=100000000000;
 const idecoRows=patch=>{
  if(patch?.format!=='treasury-ideco-history-v1'||!Array.isArray(patch.rows)||!patch.rows.length)throw Error('iDeCo評価額履歴JSONの形式が不正です');
  const out=patch.rows.map(r=>{if(!r||!/^(\d{4})-(0[1-9]|1[0-2])$/.test(String(r.month||''))||!money(r.value)||r.value<0)throw Error('iDeCo評価額履歴の月・金額が不正です');return{month:r.month,value:r.value,source:String(r.source||'')}}).sort((a,b)=>a.month.localeCompare(b.month));
  if(new Set(out.map(r=>r.month)).size!==out.length)throw Error('iDeCo評価額履歴が同月重複しています');return out;
 };
 const prepareIdeco=(st,patch)=>{const rows=idecoRows(patch),index=new Map((Array.isArray(st?.idecoHistoryV293)?st.idecoHistoryV293:[]).map(r=>[r.month,r]));let added=0,duplicates=0;for(const r of rows){const old=index.get(r.month);if(old){if(Number(old.value)!==r.value)throw Error('既存のiDeCo評価額と異なる値があります。全件未反映: '+r.month);duplicates++}else{index.set(r.month,r);added++}}return{rows:[...index.values()].sort((a,b)=>a.month.localeCompare(b.month)),added,duplicates,first:rows[0].month,last:rows.at(-1).month};};
 const end=m=>{const [y,mo]=m.split('-').map(Number);return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10)};
 const prepareRakuten=(st,patch)=>{if(patch?.format!=='treasury-rakuten-assets-v1'||!Array.isArray(patch.rows)||!patch.rows.length)throw Error('楽天証券資産履歴JSONの形式が不正です');const rows=patch.rows.map(r=>{if(!r||!/^(\d{4})-(0[1-9]|1[0-2])$/.test(String(r.month||''))||!money(r.total)||!money(r.holdings)||!money(r.cash)||r.total<0||r.holdings<0||r.cash<0||r.holdings+r.cash<r.total-100)throw Error('楽天証券資産履歴の金額が不正です: '+r.month);return r}).sort((a,b)=>a.month.localeCompare(b.month));if(new Set(rows.map(r=>r.month)).size!==rows.length)throw Error('楽天証券資産履歴が同月重複しています');const index=new Map((Array.isArray(st?.assetSnapshots)?st.assetSnapshots:[]).map(r=>[String(r?.source_file||''),r]));let added=0,duplicates=0;for(const r of rows){const sourceFile='screenshot-rakuten-monthly-'+r.month,old=index.get(sourceFile),snap={snapshot_date:end(r.month),snapshot_month:r.month,institution:'Rakuten Securities',asset_type:'ALL_MONTHLY_REFERENCE',market_value:r.total,invested_market_value:r.holdings,cash_balance:r.cash,cash_yen:money(r.cashYen)?r.cashYen:null,cash_foreign_yen_equivalent:money(r.cashForeignYen)?r.cashForeignYen:null,domestic_stocks:money(r.domesticStocks)?r.domesticStocks:null,us_stocks:money(r.usStocks)?r.usStocks:null,mutual_funds:money(r.mutualFunds)?r.mutualFunds:null,source_file:sourceFile,source_note:'画像0409の楽天証券資産表（月次）',parser_version:295};if(old){if(JSON.stringify(old)!==JSON.stringify(snap))throw Error('既存の楽天証券月次履歴と異なる値があります。全件未反映: '+r.month);duplicates++}else{index.set(sourceFile,snap);added++}}return{rows:[...index.values()],added,duplicates,first:rows[0].month,last:rows.at(-1).month};};
 return {IDECO_KEY:'idecoHistoryV293',prepareIdeco,prepareRakuten};
}
function importIdecoHistoryV293(obj){
 if(obj?.format!=='treasury-ideco-history-v1')return false;
 const api=wealthImportApiV295();
 const p=api.prepareIdeco(state,obj);
 const latest=p.rows.at(-1);
 const needsCurrent=Number(state.assets?.ideco||0)!==latest.value;
 const message='iDeCo評価額履歴 '+p.first+'〜'+p.last+'\n追加 '+p.added+'件 / 反映済み '+p.duplicates+'件\n最新評価額 '+yen(latest.value)+' を現在残高のiDeCoに反映します。';
 if(!p.added&&!needsCurrent)return {source:'iDeCo評価額履歴',added:0,duplicates:p.duplicates,review:0,skipped:true,message};
 if(!confirm(message+'\n\n保存しますか？'))return {source:'iDeCo評価額履歴',added:0,skipped:true,message:'更新をキャンセルしました。'};
 window.treasuryRecoverySnapshot?.('iDeCo評価額履歴取込直前');
 const next={...state,[api.IDECO_KEY]:p.rows,assets:{...state.assets,ideco:latest.value}};
 if(window.replaceTreasuryState(next)===false)return {source:'iDeCo評価額履歴',added:0,skipped:true,message:'変更なし'};
 window.setTreasurySaveStatus?.('iDeCo評価額履歴保存済み');
 window.cloudSyncOnLocalSave?.();
 return {source:'iDeCo評価額履歴',read:p.added+p.duplicates,added:p.added,duplicates:p.duplicates,review:0,message};
}
function importRakutenAssetHistoryV295(obj){
 if(obj?.format!=='treasury-rakuten-assets-v1')return false;
 const api=wealthImportApiV295();
 const p=api.prepareRakuten(state,obj);
 const latest=p.rows.filter(r=>r?.institution==='Rakuten Securities').sort((a,b)=>String(a.snapshot_month||a.snapshot_date||'').localeCompare(String(b.snapshot_month||b.snapshot_date||''))).at(-1);
 const needsCurrent=Number(state.assets?.investment||0)!==latest.market_value;
 const message='楽天証券の月次資産履歴 '+p.first+'〜'+p.last+'\n追加 '+p.added+'件 / 反映済み '+p.duplicates+'件\n最新資産 '+yen(latest.market_value)+' を現在残高の投資に反映します。';
 if(!p.added&&!needsCurrent)return {source:'楽天証券月次資産履歴',added:0,duplicates:p.duplicates,review:0,skipped:true,message};
 if(!confirm(message+'\n\n保存しますか？'))return {source:'楽天証券月次資産履歴',added:0,skipped:true,message:'更新をキャンセルしました。'};
 window.treasuryRecoverySnapshot?.('楽天証券月次資産履歴取込直前');
 const next={...state,assetSnapshots:p.rows,assets:{...state.assets,investment:latest.market_value}};
 if(window.replaceTreasuryState(next)===false)return {source:'楽天証券月次資産履歴',added:0,skipped:true,message:'変更なし'};
 window.setTreasurySaveStatus?.('楽天証券月次資産履歴保存済み');
 window.cloudSyncOnLocalSave?.();
 return {source:'楽天証券月次資産履歴',read:p.added+p.duplicates,added:p.added,duplicates:p.duplicates,review:0,message};
}
async function importCommonFileV244(file){
 if(!/\.json$/i.test(importDisplayName(file))&&!/^(application\/json|text\/json)$/i.test(String(file?.type||''))){
   const statement=await globalThis.window?.householdCardStatementV301?.tryImport(file);
   return statement || importOne(file);
 }
 const obj=parsePlanningJsonV243(await file.text());
 const result=importWealthHistoryV292(obj)||importIdecoHistoryV293(obj)||importRakutenAssetHistoryV295(obj)||importPlanningPatchV242(obj);
 if(!result)throw Error('このJSONは部分更新ファイルではありません。全体バックアップは設定のバックアップ読込を使用してください。');
 return result;
}
// PLANNING_PATCH_V242_END

function importBackupState(obj){
  const prepared=prepareImportedBackup(obj);
  window.__treasuryLoadedStateNeedsRebuild=true;
  window.__treasuryImportingBackup=true;
  try{
    if(typeof window.replaceTreasuryState==='function')window.replaceTreasuryState(prepared);
    else{state=prepared;normalize();save();render()}
  }finally{window.__treasuryImportingBackup=false}
  try{window.repairTreasuryBankBalances?.()}catch{}
}
$('importJson').onclick=()=>$('jsonInput').click();
 $('jsonInput').onchange=e=>{const input=e.target,f=input.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const obj=parsePlanningJsonV243(r.result);const patchResult=importWealthHistoryV292(obj)||importIdecoHistoryV293(obj)||importRakutenAssetHistoryV295(obj)||importPlanningPatchV242(obj);if(patchResult)alert(patchResult.message||'家計更新完了');else if(!importRuleSpec(obj))importBackupState(obj)}catch(err){alert('JSONを読み込めませんでした：'+String(err?.message||err))}finally{input.value=''}};r.onerror=()=>{alert('ファイルを開けません：'+String(r.error?.message||'不明なエラー'));input.value=''};r.readAsText(f)};

function ensureHeaderImportShortcut(){
  // Use one header shortcut without changing the sticky Import tab or its router.
  const top=document.querySelector('main.app .top');
  const importTab=document.querySelector('nav.tabs .tab[data-page="imports"]');
  if(!top||!importTab)return;
  let actions=$('treasuryHeaderActionsV180');
  if(!actions){
    actions=document.createElement('div');
    actions.id='treasuryHeaderActionsV180';
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label','インポート・同期・家族共有');
    top.insertBefore(actions,$('saveStatus')||null);
  }
  if($('treasuryHeaderImportV214'))return;
  const b=document.createElement('button');
  b.type='button';
  b.id='treasuryHeaderImportV214';
  b.className='btn secondary header-import-v214';
  b.textContent='＋ Import';
  b.setAttribute('aria-label','CSV・PDFをインポート');
  b.onclick=()=>{
    importTab.click();
    $('imports')?.scrollIntoView?.({behavior:'auto',block:'start'});
  };
  actions.prepend(b);
}

document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));b.classList.add('active');$(b.dataset.page).classList.add('active');render()});
function treasurySemanticComparable(input){
  const VOLATILE_TOP=new Set([
    'updatedAt','bankBalanceAsOf','bankInstitutionBalances','bankAccountBalances',
    'cashflowReconciliationV102','cashflowRolloverV101','recoveredCanonicalEvidenceV104'
  ]);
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
  try{return JSON.stringify(walk(input||{}))}catch{return''}
}
window.getTreasuryState=()=>structuredClone(state);
window.replaceTreasuryState=n=>{
  const next=structuredClone(n||{});
  const before=treasurySemanticComparable(state),after=treasurySemanticComparable(next);
  if(before&&after&&before===after){
    window.__treasuryNoopReplaceCount=(window.__treasuryNoopReplaceCount||0)+1;
    return false;
  }
  // Never leave an in-memory-only state behind if Safari storage is full.
  // A rejected write must keep the previous live and persisted ledger intact.
  const previous=state;
  state=next;
  try{normalize();localStorage.setItem(KEY,JSON.stringify(state))}
  catch(e){state=previous;window.setTreasurySaveStatus?.('端末保存失敗：容量・ストレージ設定を確認してください');throw e}
  injectUi();if(window.__treasuryApplyingRemote){scheduleTreasuryRender()}else render();return true
};
window.setTreasurySaveStatus=t=>$('saveStatus').textContent=t;
let treasuryRenderQueued=false;
function scheduleTreasuryRender(){
 if(treasuryRenderQueued)return;treasuryRenderQueued=true;
 const run=()=>{treasuryRenderQueued=false;render()};
 if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(run);else setTimeout(run,0);
}
load();ensureHeaderImportShortcut();scheduleTreasuryRender();
window.addEventListener('treasury:pagechange',render);
