(() => {
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[m]));
  const yen=n=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
  const norm=s=>String(s??'').normalize('NFKC').replace(/[\s　()（）［］\[\]・\-_/\.]/g,'').toUpperCase();
  const stateNow=()=> (window.getTreasuryStateRaw||window.getTreasuryState)?.()||{};
  const sem=()=>window.householdSemanticV47;
  const ECON=['EXPENSE','INCOME','TRANSFER','INVESTMENT','DEBT_PRINCIPAL','DEBT_INTEREST'];
  const ECON_LABEL={EXPENSE:'支出',INCOME:'収入',TRANSFER:'資金移動',INVESTMENT:'投資',DEBT_PRINCIPAL:'借入元本返済',DEBT_INTEREST:'利息・手数料',UNKNOWN:'未判定'};
  const SPEND_LABEL={NORMAL:'通常費',SPECIAL:'特別費',BONUS:'ボーナス'};
  const ROUTES=['DIRECT','CARD','TRACK_ONLY'];
  const ROUTE_LABEL={DIRECT:'口座・現金から直接',CARD:'カード請求に含む',TRACK_ONLY:'管理のみ'};
  let busy=false,timer=null,observer=null;

  function categoryDefs(){return sem()?.CATEGORY_DEFS||{OTHER:{label:'その他',subs:['OTHER']}}}
  function categoryLabel(c){return categoryDefs()[c]?.label||c||'未分類'}
  function subLabel(c,s){
    if(!s)return'';const names={ELECTRICITY:'電気',WATER:'水道',GAS:'ガス',MOBILE:'携帯',INTERNET:'インターネット',FUEL:'燃料',MAINTENANCE:'整備',PARKING:'駐車場',TOLL:'高速・ETC',LIFE:'生命保険',AUTO:'自動車保険',DIGITAL:'デジタル',MEMBERSHIP:'会費',CARD_FEE:'カード年会費',CLINIC:'医療機関',DENTAL:'歯科',CONTACTS:'コンタクト',PHARMACY:'薬局',GROCERIES:'食料品',EATING_OUT:'外食',CAFE:'カフェ',LODGING:'宿泊',AIR:'航空',CHILDCARE:'保育',SCHOOL:'学校',GIFT:'贈答・おみやげ',EVENT:'イベント',CEREMONY:'冠婚葬祭',OTHER:'その他'};return names[s]||s
  }
  function categoryPath(o){return o?.category?`${categoryLabel(o.category)}${o.subcategory?` > ${subLabel(o.category,o.subcategory)}`:''}`:'カテゴリなし'}
  function semanticLabel(o){
    const e=String(o?.economic_type||'UNKNOWN');if(e==='EXPENSE')return `${(o.bonus_period_v241&&o.bonus_period_v241!=='NONE'?'ボーナス':SPEND_LABEL[o.spending_class]||'通常費')} · ${categoryPath(o)}`;return ECON_LABEL[e]||e
  }
  function recordName(kind,o){
    if(kind==='purchase'||kind==='billing')return o.merchant_raw||o.merchant_normalized||'カード利用';
    if(kind==='settlement')return (o.card||'カード')+' 請求';
    if(kind==='cash_expense')return o.description||o.description_raw||'現金支出';
    return o.description_raw||o.description||'銀行明細'
  }
  function recordDate(kind,o){return(kind==='purchase'||kind==='billing')?(o.purchase_date||''):kind==='settlement'?(o.due_date||''):(o.date||'')}
  function recordAmount(kind,o){
    if(kind==='purchase')return-Math.abs(Number(o.original_amount)||0);
    if(kind==='billing')return-Math.abs(Number(o.billed_amount??o.original_amount)||0);
    if(kind==='settlement')return-Math.abs(Number(o.amount)||0);
    if(kind==='cash_expense')return-Math.abs(Number(o.amount)||0);
    return Number(o.amount)||0
  }
  function recordSource(kind,o){return kind==='purchase'?(o.card||'カード'):kind==='billing'?(o.card||'カード請求明細'):kind==='settlement'?(o.source_file||o.card||'カード請求'):kind==='cash_expense'?'現金':(o.source||'銀行')}
  function recordId(kind,o,i){
    if(kind==='purchase')return String(o.purchase_id||`purchase:${i}`);
    if(kind==='cash_expense')return String(o.id||`cash-expense:${i}`);
    if(kind==='billing')return String(o.billing_line_id||o.line_id||o.id||`billing:${i}`);
    if(kind==='settlement')return String(o.settlement_id||o.id||`settlement:${i}`);
    return String(o.id||`cash:${i}`)
  }
  function findRecord(st,kind,id){
    const arr=kind==='purchase'?(st.purchaseEvents||[]):kind==='cash_expense'?(st.cashExpenses||[]):st.cashTransactions||[];
    const i=arr.findIndex((o,j)=>recordId(kind,o,j)===String(id));return i>=0?arr[i]:null
  }
  function findBillingRecord(st,id){const arr=st.cardBillingLines||[];return arr.find((o,i)=>recordId('billing',o,i)===String(id))||null}
  function findSettlementRecord(st,id){const arr=st.cardSettlements||[];return arr.find((o,i)=>recordId('settlement',o,i)===String(id))||null}
  function linkedBillingLines(st,p){
    let rows=(st.cardBillingLines||[]).filter(x=>p.purchase_id&&String(x.purchase_id||'')===String(p.purchase_id)&&Number(x.occurrence_index||1)===Number(p.occurrence_index||1));
    if(rows.length)return rows;
    return(st.cardBillingLines||[]).filter(x=>norm(x.card)===norm(p.card)&&String(x.purchase_date||'')===String(p.purchase_date||'')&&norm(x.merchant_raw||x.merchant_normalized||'')===norm(p.merchant_raw||p.merchant_normalized||'')&&Math.abs(Number(x.original_amount)||0)===Math.abs(Number(p.original_amount)||0)&&Number(x.occurrence_index||1)===Number(p.occurrence_index||1))
  }
  function persist(st,msg){
    // An editor used to close even when another save was in progress, silently
    // dropping the second edit. Never report success until local persistence has run.
    if(busy)throw Error('直前の保存を処理中です。数秒後にもう一度保存してください。');
    if(typeof window.replaceTreasuryState!=='function')throw Error('台帳保存機能を読み込めません。再読み込みしてください。');
    busy=true;
    try{
      sem()?.migrateState?.(st);
      sem()?.applyAutomationRules?.(st);
      window.treasuryRecoverySnapshot?.(`${msg}直前`);
      const saved=window.replaceTreasuryState(st);
      if(saved===false){
        // replaceTreasuryState returns false for a genuine no-change edit.
        window.setTreasurySaveStatus?.('変更なし・保存済み');
        return false;
      }
      // Confirm this is not a silent no-op before dismissing the editor.
      if(saved!==true)throw Error('保存の完了を確認できません。');
      window.repairTreasuryBankBalances?.();
      window.setTreasurySaveStatus?.(`${msg}・同期中`);
      window.cloudSyncOnLocalSave?.();
      return true;
    }finally{
      setTimeout(()=>{busy=false},0);
      setTimeout(renderAll,0);
    }
  }

  function prepareTransactionsPage(){
    const grid=document.querySelector('#transactions .grid');if(!grid)return;
    if(!$('semanticTransactionsV48')){
      const card=document.createElement('div');card.id='semanticTransactionsV48';card.className='card full';
      card.innerHTML=`<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap"><div><div class="title" style="margin-bottom:3px">明細</div><div class="tiny">銀行・カード・現金を同じ時系列で確認します。行をタップすると詳細と編集を開けます。</div></div><div class="controls"><select id="txEconomicV48"><option value="ALL">すべて</option>${ECON.map(x=>`<option value="${x}">${ECON_LABEL[x]}</option>`).join('')}</select><select id="txCategoryV48"><option value="ALL">全カテゴリ</option>${Object.entries(categoryDefs()).map(([k,v])=>`<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div></div><div id="semanticTransactionRowsV48" style="margin-top:10px"></div>`;
      grid.prepend(card);$('txEconomicV48').onchange=renderTransactions;$('txCategoryV48').onchange=renderTransactions;card.addEventListener('click',transactionClick);
    }
    ensureTransactionDetail();
  }
  function billingLinked(st,line){
    if(line.purchase_id&&(st.purchaseEvents||[]).some(p=>String(p.purchase_id||'')===String(line.purchase_id)&&Number(p.occurrence_index||1)===Number(line.occurrence_index||1)))return true;
    return(st.purchaseEvents||[]).some(p=>norm(p.card)===norm(line.card)&&String(p.purchase_date||'')===String(line.purchase_date||'')&&norm(p.merchant_raw||p.merchant_normalized||'')===norm(line.merchant_raw||line.merchant_normalized||'')&&Math.abs(Number(p.original_amount)||0)===Math.abs(Number(line.original_amount)||0)&&String(p.billing_month||'')===String(line.billing_month||''))
  }
  function collectTransactions(st){
    const out=[],settlements=st.cardSettlements||[],linkedBankIds=new Set(settlements.map(x=>String(x.bank_transaction_id||'')).filter(Boolean));
    (st.purchaseEvents||[]).forEach((o,i)=>{if(o.count_in_spending===false||['ABSORBED_DUPLICATE','RECLASSIFIED_CASH_PAYMENT'].includes(String(o.reconciliation_status||'')))return;out.push({kind:'purchase',o,id:recordId('purchase',o,i),date:recordDate('purchase',o),name:recordName('purchase',o),source:recordSource('purchase',o),amount:recordAmount('purchase',o),economic:String(o.economic_type||'EXPENSE'),category:o.category||''})});
    (st.cashTransactions||[]).forEach((o,i)=>{if(linkedBankIds.has(String(o.id||'')))return;out.push({kind:'cash',o,id:recordId('cash',o,i),date:recordDate('cash',o),name:recordName('cash',o),source:recordSource('cash',o),amount:recordAmount('cash',o),economic:String(o.economic_type||'UNKNOWN'),category:o.category||''})});
    (st.cashExpenses||[]).forEach((o,i)=>{if(o.count_in_spending===false||o.reconciliation_status==='ABSORBED_DUPLICATE'||o.reconciliation_status==='RECLASSIFIED_CARD_PAYMENT')return;out.push({kind:'cash_expense',o,id:recordId('cash_expense',o,i),date:recordDate('cash_expense',o),name:recordName('cash_expense',o),source:'現金',amount:recordAmount('cash_expense',o),economic:String(o.economic_type||'EXPENSE'),category:o.category||''})});
    (st.cardBillingLines||[]).forEach((o,i)=>{if(billingLinked(st,o))return;out.push({kind:'billing',o,id:recordId('billing',o,i),date:recordDate('billing',o),name:recordName('billing',o),source:recordSource('billing',o),amount:recordAmount('billing',o),economic:'EXPENSE',category:o.category||'',note:'未紐付け請求行'})});
    settlements.forEach((o,i)=>{const bank=(st.cashTransactions||[]).find(t=>String(t.id||'')===String(o.bank_transaction_id||''));out.push({kind:'settlement',o,id:recordId('settlement',o,i),date:bank?.date||recordDate('settlement',o),name:recordName('settlement',o),source:bank?.source||recordSource('settlement',o),amount:recordAmount('settlement',o),economic:'TRANSFER',category:'',note:o.detail_reconciled?'内訳一致':Number.isFinite(Number(o.detail_difference))?`内訳差 ${yen(o.detail_difference)}`:''})});
    return out.sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.name).localeCompare(String(b.name),'ja'));
  }
  function rowSemantic(r){if(r.kind==='billing')return'カード請求明細';if(r.kind==='settlement')return'資金移動 · カード請求';return semanticLabel(r.o)}
  function renderTransactions(){
    prepareTransactionsPage();const host=$('semanticTransactionRowsV48');if(!host)return;const st=stateNow(),econ=$('txEconomicV48')?.value||'ALL',cat=$('txCategoryV48')?.value||'ALL';
    const rows=collectTransactions(st).filter(r=>(econ==='ALL'||r.economic===econ)&&(cat==='ALL'||r.category===cat)).slice(0,180);
    host.innerHTML=rows.length?rows.map(r=>`<div class="row" data-v110-tx-detail data-v110-kind="${esc(r.kind)}" data-v110-id="${esc(r.id)}" role="button" tabindex="0" style="align-items:flex-start;cursor:pointer"><div style="min-width:0;flex:1"><b>${esc(r.name)}</b><div class="tiny">${esc(r.date)} · ${esc(r.source)} · ${esc(rowSemantic(r))}${r.note?` · ${esc(r.note)}`:''}</div></div><b class="amt ${r.amount<0?'bad':r.amount>0?'good':''}">${r.amount>0?'+':''}${yen(r.amount)}</b></div>`).join(''):'<div class="muted">該当する明細はありません。</div>';
  }
  function ensureTransactionDetail(){
    if($('transactionDetailV110'))return;const m=document.createElement('div');m.id='transactionDetailV110';m.style.cssText='display:none;position:fixed;inset:0;z-index:12900;background:rgba(3,8,20,.72);padding:14px;overflow:auto';
    m.innerHTML=`<div class="card v208-edit-dialog" style="max-width:700px;margin:5vh auto"><div style="display:flex;justify-content:space-between;gap:10px"><div><div class="title" id="transactionDetailTitleV110"></div><div class="tiny" id="transactionDetailMetaV110"></div></div><button class="btn secondary" data-v110-detail-close>閉じる</button></div><div id="transactionDetailBodyV110" style="margin-top:12px"></div><div class="controls" id="transactionDetailActionsV110" style="margin-top:12px;flex-wrap:wrap"></div></div>`;
    document.body.appendChild(m);m.addEventListener('click',e=>{if(e.target===m||e.target.closest?.('[data-v110-detail-close]'))m.style.display='none';const semEdit=e.target.closest?.('[data-v110-sem-edit]');if(semEdit){m.style.display='none';openTransactionEditor(semEdit.dataset.v110Kind,semEdit.dataset.v110Id)}const cardEdit=e.target.closest?.('[data-v110-card-edit]');if(cardEdit){m.style.display='none';openIntegratedCardEditor(cardEdit.dataset.v110Kind,cardEdit.dataset.v110Id)}})
  }
  function openTransactionDetail(kind,id){
    const r=collectTransactions(stateNow()).find(x=>x.kind===kind&&String(x.id)===String(id));if(!r)return;ensureTransactionDetail();$('transactionDetailTitleV110').textContent=r.name;$('transactionDetailMetaV110').textContent=`${r.date} · ${r.source}`;
    const o=r.o,extra=kind==='purchase'?`<div class="row"><span>請求月</span><b>${esc(o.billing_month||'未設定')}</b></div>`:kind==='billing'?`<div class="row"><span>請求月</span><b>${esc(o.billing_month||'未設定')}</b></div><div class="row"><span>当月請求額</span><b>${yen(o.billed_amount)}</b></div>`:kind==='settlement'?`<div class="row"><span>内訳合計</span><b>${Number.isFinite(Number(o.detail_payment_total))?yen(o.detail_payment_total):'—'}</b></div><div class="row"><span>差額</span><b class="${Math.abs(Number(o.detail_difference)||0)<=1?'good':'warn'}">${Number.isFinite(Number(o.detail_difference))?yen(o.detail_difference):'—'}</b></div>`:'';
    $('transactionDetailBodyV110').innerHTML=`<div class="row"><span>金額</span><b class="${r.amount<0?'bad':'good'}">${r.amount>0?'+':''}${yen(r.amount)}</b></div><div class="row"><span>家計上の扱い</span><b>${esc(rowSemantic(r))}</b></div>${extra}`;
    const actions=[];if(['purchase','cash','cash_expense'].includes(kind))actions.push(`<button class="btn" data-v110-sem-edit data-v110-kind="${esc(kind)}" data-v110-id="${esc(id)}">編集</button>`);if(['purchase','billing','settlement'].includes(kind))actions.push(`<button class="btn secondary" data-v110-card-edit data-v110-kind="${esc(kind)}" data-v110-id="${esc(id)}">カード取込情報を編集</button>`);$('transactionDetailActionsV110').innerHTML=actions.join('');$('transactionDetailV110').style.display='block'
  }


  // Card-master association is explicit. Display/import card labels are never guessed.
  function activeCardMasters(st,linkedId=''){
    return (st.masters?.cards||[]).filter(c=>c&&c.id&&String(c.name||'').trim()&&
      (c.active!==false||String(c.id)===String(linkedId))).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ja'));
  }
  function masterById(st,id){return (st.masters?.cards||[]).find(c=>c.active!==false&&String(c.id)===String(id))||null}
  function sourceCardLabel(o){return String(o?.card||'未特定')}
  function masterPickerHtml(st,o,id,includeCash=false){
    const current=String(o?.card_master_id||''),masters=activeCardMasters(st,current);
    return `<div class="field" style="grid-column:1/-1;min-width:0"><label>登録カードマスター</label>
      <select id="${id}" style="width:100%;max-width:100%">
        <option value="" ${current?'':'selected'}>未紐付け（現在のカード名を保持）</option>
        ${includeCash?'<option value="__CASH__">現金払いに変更</option>':''}
        ${masters.map(c=>`<option value="${esc(c.id)}" ${String(c.id)===current?'selected':''}>${esc(c.name)}${c.active===false?'（停止中）':''}</option>`).join('')}
      </select>
      <div class="tiny">元のカード表記：${esc(sourceCardLabel(o))}。選択するとカードマスターIDで紐付けます。PDF原本の識別表記は維持します。</div>
    </div>`;
  }
  function validateCardMasterChoice(st,o,id){
    if(!id)return null;
    const c=(st.masters?.cards||[]).find(c=>String(c.id)===String(id));
    if(!c||!c.name||(c.active===false&&String(o?.card_master_id||'')!==String(id)))throw Error('選択したカードマスターが存在しないか停止中です。選び直してください。');
    const pdfOrigin=Boolean(o?.mdc_import_v144||o?.pdf_card_identity||/^MDC_PDF_/i.test(String(o?.source_file||'')));
    if(pdfOrigin){
      const issuer=window.householdCardCycleV81?.canonicalCard?.(c.name)||'';
      if(!['JAL','MUFG','DC'].includes(issuer))throw Error('MDC/JAL PDF由来の明細は、JAL・MUFG・DC系のカードマスターにだけ紐付けできます。');
    }
    return c;
  }
  function applyCardMasterChoice(o,c){
    if(!c){delete o.card_master_id;return}
    o.card_master_id=String(c.id);
    // Preserve PDF card identity for scoped reconciliation and source auditing.
    if(!(o.mdc_import_v144||o.pdf_card_identity||/^MDC_PDF_/i.test(String(o.source_file||''))))o.card=String(c.name);
    o.card_master_linked_at=new Date().toISOString();
  }


  // A verified statement month takes precedence over the forecast cycle.
  function isConfirmedMonth(kind,o){
    return kind==='billing'||Boolean(o?.mdc_import_v144||o?.pdf_card_identity||
      /^MDC_PDF_/i.test(String(o?.source_file||''))||
      ['STATEMENT','CONFIRMED','PDF'].includes(String(o?.billing_month_source||'').toUpperCase()));
  }
  function chooseBillingMonth(kind,o,master,date,manual=''){
    const original=String(o?.billing_month||'');
    if(isConfirmedMonth(kind,o)&&/^\d{4}-\d{2}$/.test(original))
      return {mode:'confirmed',month:original};
    const cycle=window.householdCardCycleV81;
    const closing=master?cycle?.closingDayValue?.(master):null;
    if(master&&Number.isInteger(closing)&&closing>=1&&closing<=31){
      const month=cycle?.billingMonthForDate?.(date,closing,1)||'';
      if(/^\d{4}-\d{2}$/.test(month))return {mode:'automatic',month};
    }
    return {mode:master?'missing-closing-day':'manual',month:String(manual||original)};
  }
  function updateAutoMonth(row,choice,master,date){
    if(!master||choice.mode!=='automatic')return;
    row.billing_month=choice.month;
    row.billing_month_source='CARD_MASTER_AUTO';
    if(row.expected_settlement_status==='UNCONFIRMED'&&!row.card_settlement_id){
      const due=window.householdCardCycleV81?.paymentDateForSpend?.(master,date)||'';
      if(/^\d{4}-\d{2}-\d{2}$/.test(due)){
        row.expected_settlement_date=due;
        row.settlement_due_date=due;
      }
    }
  }
  function refreshCardBillingHint(){
    const modal=$('transactionCardEditorV114'),kind=modal?.dataset.kind;
    if(kind!=='purchase'&&kind!=='billing')return;
    const st=stateNow(),record=kind==='purchase'?findRecord(st,'purchase',modal.dataset.id):findBillingRecord(st,modal.dataset.id);
    const input=$('v114Month'),field=$('v114MonthField'),hint=$('v114MonthHint');
    if(!record||!input||!field||!hint)return;
    const masterId=$('v114Card')?.value||'';
    if(kind==='purchase'&&masterId==='__CASH__'){
      field.style.display='none';
      hint.textContent='現金払いに変更します。元のカード購入を計上から外し、現金支出へ移します。';
      return;
    }
    const master=(st.masters?.cards||[]).find(c=>String(c.id)===String(masterId))||null;
    const choice=chooseBillingMonth(kind,record,master,$('v114Date')?.value||'',input.value);
    const hide=choice.mode==='automatic'||choice.mode==='confirmed';
    field.style.display=hide?'none':'';
    if(hide){
      input.value=choice.month;
      hint.textContent='請求月：'+choice.month+(choice.mode==='automatic'?'（利用日・締め日から自動計算）':'（取込明細の確定値）');
    }else{
      hint.textContent=master?'締め日が未設定です。Settingsのカードマスターに締め日を設定すると、自動計算できます。':'';
    }
  }


  function commitCardToCash(st,request,onSaved){
    if(busy)return alert('直前の保存処理を反映中です。再度お試しください。');
    const engine=window.householdCardCashReclassV179;
    if(!engine?.plan)return alert('カード→現金修正機能を読み込めません。再読み込みしてください。');
    let planned;
    try{planned=engine.plan(st,request)}
    catch(e){return alert('変更できません：'+String(e?.message||e))}
    if(typeof window.treasuryRecoverySnapshot!=='function'||typeof window.replaceTreasuryState!=='function')
      return alert('復旧履歴が利用できないため変更しませんでした。');
    if(!window.confirm('カード購入 '+yen(planned.amount)+' を現金支出に変更します。\n'+
      (planned.restored?'以前の現金記録を復元します。':'新しい現金支出に移します。')+
      '\n元のカード購入は履歴として残しますが、請求予測と支出の二重計上から外します。実行しますか？'))return;
    try{persist(planned.next,'カード購入から現金支出へ変更')}
    catch(e){return alert('変更を保存できませんでした：'+String(e?.message||e))}
    onSaved?.();
    setTimeout(()=>{window.renderDashboardV39?.();window.householdPlanningUiV79?.renderDashboard79?.()},0);
  }

  function ensureIntegratedCardEditor(){
    let m=$('transactionCardEditorV114');if(m)return m;
    m=document.createElement('div');m.id='transactionCardEditorV114';m.style.cssText='display:none;position:fixed;inset:0;z-index:13100;background:rgba(3,8,20,.72);padding:14px;overflow:auto';
    m.innerHTML=`<div class="card v208-edit-dialog" style="max-width:700px;margin:5vh auto"><div style="display:flex;justify-content:space-between;gap:10px"><div><div class="title" id="transactionCardEditorTitleV114">カード明細を編集</div><div class="tiny" id="transactionCardEditorMetaV114"></div></div><button class="btn secondary" data-v114-card-close>閉じる</button></div><div id="transactionCardEditorBodyV114" style="margin-top:12px"></div><div class="controls" style="margin-top:12px"><button class="btn" data-v114-card-save>保存</button><button class="btn secondary" data-v114-card-close>キャンセル</button></div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click',e=>{if(e.target===m||e.target.closest?.('[data-v114-card-close]'))m.style.display='none';if(e.target.closest?.('[data-v114-card-save]'))saveIntegratedCardEditor()});
    m.addEventListener('change',e=>{if(e.target?.id==='v114Card'||e.target?.id==='v114Date')refreshCardBillingHint()});
    return m
  }
  function openIntegratedCardEditor(kind,id){
    const st=stateNow(),m=ensureIntegratedCardEditor();m.dataset.kind=kind;m.dataset.id=id;
    if(kind==='purchase'){
      const p=findRecord(st,'purchase',id);if(!p)return alert('カード利用明細が見つかりません。');
      const lines=linkedBillingLines(st,p),line=lines.length===1?lines[0]:null;
      $('transactionCardEditorTitleV114').textContent='カード利用明細を編集';$('transactionCardEditorMetaV114').textContent=p.source_file||'';
      $('transactionCardEditorBodyV114').innerHTML=`<div class="form v208-card-fields">${masterPickerHtml(st,p,'v114Card',true)}<div class="field"><label>利用日</label><input id="v114Date" type="date" value="${esc(p.purchase_date||'')}"></div><div class="field" style="grid-column:1/-1"><label>利用先</label><input id="v114Merchant" value="${esc(p.merchant_raw||p.merchant_normalized||'')}"></div><div class="field"><label>利用額</label><input id="v114Amount" type="number" min="0" value="${Math.abs(Number(p.original_amount)||0)}"></div><div class="field" id="v114MonthField"><label>請求月（締め日未設定の場合のみ）</label><input id="v114Month" type="month" value="${esc(p.billing_month||'')}"></div><div class="tiny" id="v114MonthHint" style="grid-column:1/-1"></div>${line?`<div class="field"><label>当月請求額</label><input id="v114Billed" type="number" min="0" value="${Math.abs(Number(line.billed_amount)||0)}"></div>`:''}</div>`;
    }else if(kind==='billing'){
      const line=findBillingRecord(st,id);if(!line)return alert('カード請求明細が見つかりません。');
      $('transactionCardEditorTitleV114').textContent='カード請求明細を編集';$('transactionCardEditorMetaV114').textContent=line.source_file||'';
      $('transactionCardEditorBodyV114').innerHTML=`<div class="form v208-card-fields">${masterPickerHtml(st,line,'v114Card')}<div class="field"><label>利用日</label><input id="v114Date" type="date" value="${esc(line.purchase_date||'')}"></div><div class="field" style="grid-column:1/-1"><label>利用先</label><input id="v114Merchant" value="${esc(line.merchant_raw||line.merchant_normalized||'')}"></div><div class="field"><label>利用額</label><input id="v114Amount" type="number" min="0" value="${Math.abs(Number(line.original_amount)||0)}"></div><div class="field" id="v114MonthField"><label>請求月（締め日未設定の場合のみ）</label><input id="v114Month" type="month" value="${esc(line.billing_month||'')}"></div><div class="tiny" id="v114MonthHint" style="grid-column:1/-1"></div><div class="field"><label>当月請求額</label><input id="v114Billed" type="number" min="0" value="${Math.abs(Number(line.billed_amount)||0)}"></div></div>`;
    }else if(kind==='settlement'){
      const x=findSettlementRecord(st,id);if(!x)return alert('カード請求が見つかりません。');
      $('transactionCardEditorTitleV114').textContent='カード請求を編集';$('transactionCardEditorMetaV114').textContent=x.source_file||'';
      $('transactionCardEditorBodyV114').innerHTML=`<div class="form">${masterPickerHtml(st,x,'v114Card')}<div class="field"><label>引落日</label><input id="v114Date" type="date" value="${esc(x.due_date||'')}"></div><div class="field"><label>請求額</label><input id="v114Amount" type="number" min="0" value="${Math.abs(Number(x.amount)||0)}"></div></div>`;
    }else return;
    m.style.display='block';refreshCardBillingHint()
  }
  function saveIntegratedCardEditor(){
    const m=$('transactionCardEditorV114'),kind=m?.dataset.kind,id=m?.dataset.id,st=stateNow(),now=new Date().toISOString();if(!kind||!id)return;
    const masterId=$('v114Card')?.value||'',date=$('v114Date')?.value||'',amount=Number($('v114Amount')?.value);
    const existing=kind==='purchase'?findRecord(st,'purchase',id):kind==='billing'?findBillingRecord(st,id):findSettlementRecord(st,id);
    if(!existing)return;
    if(kind==='purchase'&&masterId==='__CASH__'){
      return commitCardToCash(st,{
        id,date,description:$('v114Merchant')?.value||'',amount,
        economicType:existing.economic_type||'EXPENSE',
        spendingClass:existing.spending_class||'NORMAL',
        category:existing.category||'',subcategory:existing.subcategory||'OTHER',
        costNature:existing.cost_nature||'AUTO'
      },()=>{
        m.style.display='none';
        window.householdExpenseUnifiedV148?.render?.();
        setTimeout(renderTransactions,0);
      });
    }
    let selectedMaster;try{selectedMaster=validateCardMasterChoice(st,existing,masterId)}catch(e){return alert(e.message)}
    const card=selectedMaster?.name||sourceCardLabel(existing);
    if(!card||card==='未特定'||!date||!Number.isFinite(amount)||amount<0)return alert('カード・日付・金額を確認してください。');
    if(kind==='purchase'){
      const p=findRecord(st,'purchase',id);if(!p)return;const merchant=$('v114Merchant')?.value.trim()||'';const choice=chooseBillingMonth('purchase',p,selectedMaster,date,$('v114Month')?.value||'');const month=choice.month;if(!merchant||!/^\d{4}-\d{2}$/.test(month))return alert('利用先・請求月を確認してください。');
      const lines=linkedBillingLines(st,p);applyCardMasterChoice(p,selectedMaster);
      Object.assign(p,{purchase_date:date,merchant_raw:merchant,merchant_normalized:norm(merchant),original_amount:Math.abs(amount),billing_month:month,confidence:1,manual_corrected:true,manual_corrected_at:now});updateAutoMonth(p,choice,selectedMaster,date);
      for(const l of lines){applyCardMasterChoice(l,selectedMaster);Object.assign(l,{purchase_date:date,merchant_raw:merchant,merchant_normalized:norm(merchant),original_amount:Math.abs(amount),billing_month:chooseBillingMonth('billing',l,selectedMaster,date,l.billing_month||'').month,manual_corrected:true,manual_corrected_at:now})}
      if(lines.length===1&&$('v114Billed')){const billed=Number($('v114Billed').value);if(Number.isFinite(billed)&&billed>=0)lines[0].billed_amount=Math.abs(billed)}
    }else if(kind==='billing'){
      const l=findBillingRecord(st,id);if(!l)return;const merchant=$('v114Merchant')?.value.trim()||'',billed=Number($('v114Billed')?.value);const choice=chooseBillingMonth('billing',l,selectedMaster,date,$('v114Month')?.value||'');const month=choice.month;if(!merchant||!/^\d{4}-\d{2}$/.test(month)||!Number.isFinite(billed)||billed<0)return alert('利用先・請求月・当月請求額を確認してください。');
      applyCardMasterChoice(l,selectedMaster);Object.assign(l,{purchase_date:date,merchant_raw:merchant,merchant_normalized:norm(merchant),original_amount:Math.abs(amount),billing_month:month,billed_amount:Math.abs(billed),manual_corrected:true,manual_corrected_at:now});updateAutoMonth(l,choice,selectedMaster,date)
    }else if(kind==='settlement'){
      const x=findSettlementRecord(st,id);if(!x)return;applyCardMasterChoice(x,selectedMaster);Object.assign(x,{due_date:date,amount:Math.abs(amount),manual_corrected:true,manual_corrected_at:now,due_date_source:'MANUAL'})
    }
    window.reconcileRakutenBillingV56?.(st);try{persist(st,'カード明細編集')}catch(e){window.alert?.('保存できませんでした：'+String(e?.message||e));return}m.style.display='none';setTimeout(()=>renderTransactions(),0)
  }
  window.openIntegratedCardEditorV114=openIntegratedCardEditor;

  function sameActions(a,next){const x=a||{};return String(x.economic_type||'')===String(next.economic_type||'')&&String(x.spending_class||'')===String(next.spending_class||'')&&String(x.category||'')===String(next.category||'')&&String(x.subcategory||'')===String(next.subcategory||'')}
  function matchingRules(st,kind,o,name){const key=sem()?.ruleKey?.(kind,o)||`${kind}|${norm(name)}`,n=norm(name);return(st.automationRules||[]).filter(r=>{const rk=String(r.match?.key||''),rn=norm(r.match?.name||'');return(rk&&rk===key)||(rn&&rn===n)})}
  function setRememberRule(st,kind,o,name,actions){
    st.automationRules=Array.isArray(st.automationRules)?st.automationRules:[];const key=sem()?.ruleKey?.(kind,o)||`${kind}|${norm(name)}`,hits=matchingRules(st,kind,o,name),now=new Date().toISOString();let primary=hits.find(r=>String(r.match?.key||'')===key)||hits[0]||null;
    if(!primary){primary={id:`rule:${crypto.randomUUID()}`,active:true,match:{kind,key,name},actions:{},source:'semantic-transaction-edit-v108',createdAt:now};st.automationRules.push(primary)}
    primary.active=true;primary.match={kind,key,name};primary.actions=actions;primary.source='semantic-transaction-edit-v108';primary.updatedAt=now;
    for(const r of hits){if(r===primary)continue;r.active=false;r.disabled_reason='duplicate_transaction_rule_v108';r.disabledAt=now}
  }
  function disableConflictingRules(st,kind,o,name,actions){const now=new Date().toISOString();for(const r of matchingRules(st,kind,o,name)){if(r.active===false||sameActions(r.actions,actions))continue;r.active=false;r.disabled_reason='manual_transaction_override_v108';r.disabledAt=now}}


  function cashCardPickerHtml(st){
    return `<div class="field" style="margin-top:12px;min-width:0">
      <label>支払方法（現金からカード払いに変更）</label>
      <select id="transactionCashCardMasterV178" style="width:100%;max-width:100%">
        <option value="">現金のまま</option>
        ${activeCardMasters(st).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}
      </select>
      <div id="transactionCashCardHintV178" class="tiny" style="margin-top:6px">
        カードを選ぶと現金支出からカード購入に移し、締め日から請求月を自動計算します。</div>
    </div>`;
  }
  function refreshCashCardHint(){
    const id=$('transactionCashCardMasterV178')?.value||'',
      date=$('transactionRawDateV110')?.value||'',
      hint=$('transactionCashCardHintV178');
    if(!hint)return;
    if(!id){hint.textContent='現金のまま登録します。';return}
    const st=stateNow(),master=masterById(st,id);
    if(!master){hint.textContent='カードマスターが見つかりません。';return}
    const choice=chooseBillingMonth('purchase',{},master,date);
    if(choice.mode!=='automatic'){hint.textContent='締め日が未設定です。Settings → カードマスターから設定してください。';return}
    const due=window.householdCardCycleV81?.paymentDateForSpend?.(master,date)||'';
    hint.textContent='カード払いへ変更：'+choice.month+'請求'+(due?'（引落予定 '+due+'）':'')+'。元の現金記録は二重計上しません。';
  }

  // Import uses the actual 支出 editor; only the mount location changes.
  const EDITOR_OVERLAY_STYLE='display:none;position:fixed;inset:0;z-index:13000;background:rgba(3,8,20,.72);padding:14px;overflow:auto';
  function importEditSaved(ctx,kind,id){
    if(typeof window.dispatchEvent==='function'&&typeof CustomEvent==='function')
      window.dispatchEvent(new CustomEvent('treasury:import-review-saved',{detail:{kind,id}}));
  }
  function nextAfterSave(ctx,next){
    if(next&&findRecord(stateNow(),next.kind,next.id))
      {
        if(ctx?.source==='imports')window.householdImportPostEditV229?.open(next.kind,next.id);
        else openTransactionEditor(next.kind,next.id);
      }
  }
  function ensureTransactionEditor(){
    let m=$('transactionEditorV108');if(m)return m;m=document.createElement('div');m.id='transactionEditorV108';m.style.cssText=EDITOR_OVERLAY_STYLE;
    m.innerHTML=`<div class="card v208-edit-dialog" style="max-width:720px;margin:5vh auto"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div><div class="title" id="transactionEditorTitleV108" style="margin:0"></div><div class="tiny" id="transactionEditorMetaV108"></div></div><button type="button" class="btn secondary" data-v108-tx-close>閉じる</button></div><div id="transactionEditorRawV110"></div><div class="form v208-editor-form" style="gap:8px;margin-top:12px"><div class="field"><label>お金の性質</label><select id="transactionEditorEconV108">${ECON.map(x=>`<option value="${x}">${ECON_LABEL[x]}</option>`).join('')}</select></div><div class="field"><label>支出区分（通常・特別・ボーナス）</label><select id="transactionEditorSpendV108"><option value="NORMAL">通常費</option><option value="SPECIAL">特別費</option><option value="BONUS_WINTER">ボーナス（冬・11〜5月）</option><option value="BONUS_SPRING">ボーナス（春・6〜12月）</option></select></div><div class="field"><label>支出区分（固定費・変動費・個人費）</label><select id="transactionEditorNatureV159"><option value="AUTO">自動判定</option><option value="FIXED">固定費</option><option value="VARIABLE">変動費</option><option value="PERSONAL">個人費</option><option value="REVIEW">未確定・要確認</option></select></div><div class="field" id="transactionEditorPersonalOwnerFieldV193" style="display:none"><label>個人費の対象</label><select id="transactionEditorPersonalOwnerV193"><option value="">妻・本人を選択</option><option value="wife">妻</option><option value="self">本人</option></select></div><div class="field" id="transactionWifeReferenceFieldV248" hidden><label><input type="checkbox" id="transactionWifeReferenceV248"> 参考扱い（支出計上0円）</label></div><div class="field"><label>カテゴリ</label><select id="transactionEditorCatV108"></select></div><div class="field"><label>サブカテゴリ</label><select id="transactionEditorSubV108"></select></div><div class="field" id="transactionEditorTopupFieldV165" style="display:none"><label>チャージ・資金移動の確認</label><select id="transactionEditorTopupV165"><option value="PENDING">保留（要確認のまま）</option><option value="EXPENSE">買い物・支出と確認</option><option value="TRANSFER">チャージ・資金移動と確認（支出から除外）</option></select></div></div><div class="note" style="margin-top:10px">自分の口座間移動やカード支払用の資金移動は「資金移動」にすると、支出集計から除外されます。</div><p id="transactionSaveFeedbackV184" role="alert" class="note" style="margin-top:10px" hidden></p><div class="controls" style="margin-top:12px"><button type="button" class="btn" data-v108-tx-save>明細を保存</button><label class="tiny"><input type="checkbox" id="transactionRememberV248"> 次回も同じ利用先に分類を適用</label></div></div>`;
    document.body.appendChild(m);m.addEventListener('click',e=>{if(e.target===m||e.target.closest?.('[data-v108-tx-close]'))closeTransactionEditor();if(e.target.closest?.('[data-v108-tx-save]'))saveTransactionEditor(!!$('transactionRememberV248')?.checked,true);if(e.target.closest?.('[data-v108-tx-remember]'))saveTransactionEditor(true,false)});$('transactionEditorRawV110').addEventListener('change',e=>{if(['transactionCashCardMasterV178','transactionRawDateV110'].includes(e.target?.id))refreshCashCardHint()});$('transactionEditorEconV108').addEventListener('change',syncTransactionEditor);$('transactionEditorNatureV159').addEventListener('change',syncTransactionEditor);$('transactionEditorSpendV108').addEventListener('change',syncTransactionEditor);$('transactionEditorPersonalOwnerV193').addEventListener('change',syncTransactionEditor);$('transactionEditorCatV108').addEventListener('change',()=>{
    $('transactionEditorSubV108').innerHTML=subOptions($('transactionEditorCatV108').value,$('transactionEditorSubV108').value);
    if($('transactionEditorCatV108').value==='PERSONAL'&&$('transactionEditorNatureV159').value==='AUTO'){
      $('transactionEditorNatureV159').value='PERSONAL';syncTransactionEditor();
    }
  });$('transactionEditorTopupV165').addEventListener('change',()=>{
    const choice=$('transactionEditorTopupV165').value;
    if(choice==='EXPENSE'||choice==='TRANSFER'){$('transactionEditorEconV108').value=choice;syncTransactionEditor()}
  });return m
  }
  function syncTransactionEditor(){
    const expense=$('transactionEditorEconV108')?.value==='EXPENSE';
    for(const id of ['transactionEditorSpendV108','transactionEditorNatureV159','transactionEditorCatV108','transactionEditorSubV108'])if($(id))$(id).disabled=id==='transactionEditorSpendV108'?!(expense||String($('transactionEditorEconV108')?.value||'').startsWith('DEBT_')):!expense;
    const normal=expense&&$('transactionEditorSpendV108')?.value==='NORMAL';
    if($('transactionEditorNatureV159'))$('transactionEditorNatureV159').disabled=!normal;
    const ownerField=$('transactionEditorPersonalOwnerFieldV193');
    if(ownerField)ownerField.style.display=normal&&$('transactionEditorNatureV159')?.value==='PERSONAL'?'':'none';
    if($('transactionEditorPersonalOwnerV193'))$('transactionEditorPersonalOwnerV193').disabled=!normal;
    const ref=$('transactionWifeReferenceFieldV248');if(ref)ref.hidden=!(normal&&$('transactionEditorNatureV159').value==='PERSONAL'&&$('transactionEditorPersonalOwnerV193').value==='wife'&&['purchase','cash_expense'].includes($('transactionEditorV108').dataset.kind));
  }
  function captureTransactionEditContext(kind,id){
    const hub=window.householdExpenseUnifiedV148?.captureEditContext?.(kind,id);
    if(hub)return {...hub,source:'expenses'};
    const page=$('transactions');
    if(!page?.classList?.contains('active'))return null;
    const entries=[...$('semanticTransactionRowsV48')?.querySelectorAll?.('[data-v110-tx-detail]')||[]]
      .filter(el=>['purchase','cash','cash_expense'].includes(el.dataset.v110Kind));
    const at=entries.findIndex(el=>el.dataset.v110Kind===String(kind)&&el.dataset.v110Id===String(id));
    const st=stateNow();
    const next=at>=0?entries.slice(at+1).find(el=>!findRecord(st,el.dataset.v110Kind,el.dataset.v110Id)?.transaction_reviewed_v273):null;
    return {source:'transactions',scrollY:Number(window.scrollY??window.pageYOffset)||0,
      next:next?{kind:next.dataset.v110Kind,id:next.dataset.v110Id}:null};
  }
  function restoreTransactionEditContext(ctx){
    if(!ctx)return;
    if(ctx.source==='expenses')window.householdExpenseUnifiedV148?.restoreEditContext?.(ctx);
    else if(ctx.source==='transactions'&&$('transactions')?.classList?.contains('active')&&
      typeof window.scrollTo==='function'&&Number.isFinite(ctx.scrollY))
      window.scrollTo(0,ctx.scrollY);
  }
  function openTransactionEditor(kind,id,options=null){
    const st=stateNow(),o=findRecord(st,kind,id);if(!o)return;ensureTransactionEditor();const econ=String(o.economic_type||'UNKNOWN'),sp=String(o.spending_class||'NORMAL'),cat=o.category||'',sub=o.subcategory||'OTHER';
    const currentBonus=window.householdUsageLedgerV157?.bonusForRecord?.(st,o,recordDate(kind,o),kind)||'';
    const m=$('transactionEditorV108'),inlineHost=options?.inlineHost;
    if(inlineHost?.isConnected){
      inlineHost.appendChild(m);
      m.style.cssText='display:block;position:static;inset:auto;z-index:auto;background:transparent;padding:0;overflow:visible';
      const card=m.querySelector('.v208-edit-dialog');if(card)card.style.margin='0';
      m._editContext={source:'imports',host:inlineHost,next:window.householdImportPostEditV229?.nextFor?.(kind,id)||null};
    }else{
      document.body.appendChild(m);m.style.cssText=EDITOR_OVERLAY_STYLE;
      const card=m.querySelector('.v208-edit-dialog');if(card)card.style.margin='5vh auto';
      m._editContext=captureTransactionEditContext(kind,id);
    }
    m.dataset.kind=kind;m.dataset.id=id;
    const next=$('transactionEditorV108')?.querySelector('[data-v108-tx-next]');
    if(next)next.style.display=m._editContext?.next?'':'none';
    m.scrollTop=0;if($('transactionSaveFeedbackV184')){$('transactionSaveFeedbackV184').hidden=true;$('transactionSaveFeedbackV184').textContent=''}$('transactionEditorTitleV108').textContent=recordName(kind,o);$('transactionEditorMetaV108').textContent=`${recordDate(kind,o)} · ${recordSource(kind,o)} · ${yen(Math.abs(recordAmount(kind,o)))}`;
    const raw=$('transactionEditorRawV110');if(raw)raw.innerHTML=kind==='purchase'?masterPickerHtml(st,o,'transactionCardMasterV176',true):kind==='cash_expense'?`<div class="form v208-cash-fields" style="margin-top:12px"><div class="field"><label>日付</label><input id="transactionRawDateV110" type="date" value="${esc(o.date||'')}"></div><div class="field"><label>内容</label><input id="transactionRawNameV110" value="${esc(o.description||'')}"></div><div class="field"><label>金額</label><input id="transactionRawAmountV110" type="number" min="0" value="${Math.abs(Number(o.amount)||0)}"></div></div>${cashCardPickerHtml(st)}`:'';
    const remember=m.querySelector('[data-v108-tx-remember]');if(remember)remember.style.display=kind==='cash_expense'?'none':'';
    const topup=$('transactionEditorTopupFieldV165');
    if(topup)topup.style.display=o.potential_prepaid_topup===true?'':'none';
    if($('transactionEditorTopupV165'))$('transactionEditorTopupV165').value='PENDING';
    $('transactionEditorEconV108').value=ECON.includes(econ)?econ:'EXPENSE';$('transactionEditorSpendV108').value=currentBonus?'BONUS_'+currentBonus.split('-')[1]:sp==='SPECIAL'?'SPECIAL':'NORMAL';$('transactionEditorNatureV159').value=['FIXED','VARIABLE','PERSONAL','REVIEW'].includes(String(o.expense_bucket_v193||'').toUpperCase())?String(o.expense_bucket_v193).toUpperCase():['FIXED','VARIABLE','REVIEW'].includes(String(o.cost_nature||o.cost_behavior||o.fixed_variable_class||'').toUpperCase())?String(o.cost_nature||o.cost_behavior||o.fixed_variable_class).toUpperCase():String(o.category||'').toUpperCase()==='PERSONAL'?'PERSONAL':'AUTO';$('transactionEditorPersonalOwnerV193').value=['wife','self'].includes(String(o.personal_owner_v193||''))?String(o.personal_owner_v193):'';$('transactionEditorCatV108').innerHTML=catOptions(cat);$('transactionEditorCatV108').value=cat;$('transactionEditorSubV108').innerHTML=subOptions(cat,sub);if($('transactionWifeReferenceV248'))$('transactionWifeReferenceV248').checked=o.reference_only_v200===true;if($('transactionRememberV248'))$('transactionRememberV248').checked=false;syncTransactionEditor();m.style.display='block';if(kind==='cash_expense')refreshCashCardHint()
  }
  function closeTransactionEditor(){
    const m=$('transactionEditorV108');if(!m)return;
    m.style.display='none';
    if(m._editContext?.source==='imports'){
      document.body.appendChild(m);m.style.cssText=EDITOR_OVERLAY_STYLE;m._editContext=null;
    }
  }

  function assertCashExpenseSaved(id,expected){
    const live=findRecord(stateNow(),'cash_expense',id);
    let stored;
    // In a browser verify the durable localStorage copy as well as the live model.
    // Unit-test environments without browser storage can verify the live model.
    if(typeof window.localStorage?.getItem!=='function')stored=live;
    else try{
      const raw=window.localStorage.getItem('householdTreasuryMVP');
      if(!raw)throw Error('保存データがありません');
      const disk=JSON.parse(raw);
      const items=Array.isArray(disk.cashExpenses)?disk.cashExpenses:[];
      const index=items.findIndex((r,i)=>recordId('cash_expense',r,i)===String(id));
      if(index<0)throw Error('保存先に現金明細がありません');
      stored=items[index];
    }catch(e){throw Error('端末の保存データを確認できません：'+String(e?.message||e))}
    if(!live)throw Error('現金明細が保存後の一覧から消えました');
    const fields=['date','description','amount','category','subcategory','economic_type','spending_class','cost_nature'];
    const same=(a,b,key)=>key==='amount'?Number(a?.[key])===Number(b?.[key]):
      String(a?.[key]??'')===String(b?.[key]??'');
    const wrong=fields.filter(key=>!same(live,expected,key)||!same(stored,expected,key));
    if(wrong.length)throw Error('保存確認に失敗しました（'+wrong.join('・')+'）。端末のデータを確認してください');
  }
  function cashSaveError(e){
    const message='現金明細を保存できませんでした：'+String(e?.message||e);
    const el=$('transactionSaveFeedbackV184');
    if(el){el.hidden=false;el.textContent=message}
    window.alert?.(message);
  }
  function saveTransactionEditor(remember,advance=false){
    const m=$('transactionEditorV108'),st=stateNow(),kind=m?.dataset.kind,id=m?.dataset.id,o=findRecord(st,kind,id);if(!o)return;let econ=$('transactionEditorEconV108').value;const selectedSpend=$('transactionEditorSpendV108').value,spend=selectedSpend.startsWith('BONUS_')?'SPECIAL':selectedSpend,cat=$('transactionEditorCatV108').value||null,sub=$('transactionEditorSubV108').value||null;
    const bucket=econ==='EXPENSE'&&spend==='NORMAL'?($('transactionEditorNatureV159')?.value||'AUTO'):'AUTO';
    const owner=String($('transactionEditorPersonalOwnerV193')?.value||'');
    if(econ==='EXPENSE'&&bucket==='PERSONAL'&&!['wife','self'].includes(owner))
      return alert('個人費は「妻」または「本人」を選択してください。');
    const pendingTopup=o.potential_prepaid_topup===true;
    const topupDecision=pendingTopup?($('transactionEditorTopupV165')?.value||'PENDING'):'NONE';
    if(topupDecision==='EXPENSE'||topupDecision==='TRANSFER')econ=topupDecision;
    if(econ==='EXPENSE'&&!cat)return alert('支出の場合はカテゴリを選択してください。');
    const bonusChosen=(econ==='EXPENSE'||econ.startsWith('DEBT_'))&&selectedSpend.startsWith('BONUS_');
    const dateForBonus=kind==='cash_expense'?($('transactionRawDateV110')?.value||o.date):recordDate(kind,o);
    const bonusKey=bonusChosen?window.householdUsageLedgerV157?.bonusKey?.(dateForBonus,selectedSpend.slice(6)):'';
    if(bonusChosen&&(!bonusKey||!(econ==='EXPENSE'||econ.startsWith('DEBT_'))))return alert('指定した賞与の適用期間と支出日を確認してください。');
    if(bonusChosen&&remember)return alert('ボーナス区分はこの明細だけに保存してください。');

    // A cashExpense belongs to a different collection from a card purchase.
    // Use an immutable migration so the backup precedes the ledger transition.
    const chosenPayment=kind==='purchase'?String($('transactionCardMasterV176')?.value||''):'';
    if(chosenPayment==='__CASH__'){
      if(bonusChosen||o.bonus_period_v241&&o.bonus_period_v241!=='NONE')return alert('支払方法変更とボーナス区分変更は別々に保存してください。');
      const editContext=m._editContext,nextRecord=advance?editContext?.next:null;
      return commitCardToCash(st,{
        id,date:o.purchase_date,description:o.merchant_raw||o.merchant_normalized||'',
        amount:Math.abs(Number(o.original_amount)||0),
        economicType:econ,spendingClass:spend,category:cat,subcategory:sub,
        costNature:bucket,expenseBucket:bucket,personalOwner:owner
      },()=>{
        closeTransactionEditor();window.householdExpenseUnifiedV148?.render?.();
       importEditSaved(editContext,kind,id);
        restoreTransactionEditContext(editContext);
        if(typeof window.requestAnimationFrame==='function')
          window.requestAnimationFrame(()=>restoreTransactionEditContext(editContext));
        nextAfterSave(editContext,nextRecord);
      });
    }
    const cashCardId=kind==='cash_expense'?String($('transactionCashCardMasterV178')?.value||''):'';
    if(cashCardId){
      if(bonusChosen||o.bonus_period_v241&&o.bonus_period_v241!=='NONE')return alert('支払方法変更とボーナス区分変更は別々に保存してください。');
      const engine=window.householdCashCardReclassV178;
      if(!engine?.plan)return alert('現金→カード修正機能を読み込めません。再読み込みしてください。');
      let planned;
      try{
        planned=engine.plan(st,{
          id,cardMasterId:cashCardId,
          date:$('transactionRawDateV110')?.value||'',
          description:$('transactionRawNameV110')?.value||'',
          amount:Number($('transactionRawAmountV110')?.value),
          economicType:econ,spendingClass:spend,category:cat,
          subcategory:sub,costNature:bucket,expenseBucket:bucket,personalOwner:owner
        });
      }catch(e){return alert('変更できません：'+String(e.message||e))}
      if(typeof window.treasuryRecoverySnapshot!=='function'||typeof window.replaceTreasuryState!=='function')
        return alert('復旧履歴が利用できないため変更しませんでした。');
      if(!window.confirm('この現金支出 '+yen(planned.amount)+' を '+planned.cardName+
        ' の '+planned.billingMonth+'請求に変更します。\n元の現金支出は履歴として残し、支出には重複計上しません。実行しますか？'))return;
      const editContext=m._editContext,nextRecord=advance?editContext?.next:null;
      try{persist(planned.next,'現金支出からカード購入へ変更')}
      catch(e){return alert('変更を保存できませんでした：'+String(e.message||e))}
      closeTransactionEditor();window.householdExpenseUnifiedV148?.render?.();
       importEditSaved(editContext,kind,id);
      restoreTransactionEditContext(editContext);
      if(typeof window.requestAnimationFrame==='function')
        window.requestAnimationFrame(()=>restoreTransactionEditContext(editContext));
      nextAfterSave(editContext,nextRecord);
      setTimeout(()=>{window.renderDashboardV39?.();window.householdPlanningUiV79?.renderDashboard79?.()},0);
      return;
    }
    let chosenCardMaster=null;
    if(kind==='purchase'){
      try{chosenCardMaster=validateCardMasterChoice(st,o,$('transactionCardMasterV176')?.value||'')}catch(e){return alert(e.message)}
    }
    if(kind==='cash_expense'){const d=$('transactionRawDateV110')?.value||'',n=$('transactionRawNameV110')?.value.trim()||'',a=Number($('transactionRawAmountV110')?.value);if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!n||!Number.isFinite(a)||a<=0)return alert('日付・内容・金額を確認してください。');o.date=d;o.description=n;o.amount=Math.abs(a)}
    const actions={economic_type:econ,spending_class:econ==='EXPENSE'?spend:null,category:econ==='EXPENSE'?cat:null,subcategory:econ==='EXPENSE'?sub:null},name=recordName(kind,o),now=new Date().toISOString();
    o.economic_type=actions.economic_type;o.spending_class=actions.spending_class;o.category=actions.category;o.subcategory=actions.subcategory;o.expense_scope=econ==='EXPENSE'?spend:econ==='INVESTMENT'?'INVESTMENT':econ.startsWith('DEBT_')?'DEBT':econ==='TRANSFER'?'TRANSFER':econ==='INCOME'?'INCOME':null;o.ordinary_or_special=o.expense_scope;o.confidence=1;o.review_status=topupDecision==='PENDING'?'NEEDS_REVIEW':'RESOLVED';o.reviewed_at=now;o.semantic_manual_override=!remember;
    o.bonus_period_v241=bonusKey||'NONE';
    if(topupDecision==='EXPENSE'||topupDecision==='TRANSFER')o.potential_prepaid_topup=false;o.semantic_transaction_edit_version=108;
    // Fixed/variable is orthogonal to NORMAL/SPECIAL and economic_type.
    const chosenNature=bucket;
    if(econ==='EXPENSE'&&['FIXED','VARIABLE','REVIEW'].includes(chosenNature))o.cost_nature=chosenNature;
    else delete o.cost_nature;
    if(econ==='EXPENSE'&&['FIXED','VARIABLE','PERSONAL','REVIEW'].includes(chosenNature))
      o.expense_bucket_v193=chosenNature;
    else delete o.expense_bucket_v193;
    if(econ==='EXPENSE'&&chosenNature==='PERSONAL')o.personal_owner_v193=owner;
    else delete o.personal_owner_v193;
    if(['purchase','cash_expense'].includes(kind)){
      const refKind=kind==='purchase'?'purchase':'cash',wanted=econ==='EXPENSE'&&chosenNature==='PERSONAL'&&owner==='wife'&&$('transactionWifeReferenceV248')?.checked;
      if(wanted&&o.count_in_spending!==false){o.wife_original_count_v205=o.count_in_spending??null;o.count_in_spending=false;o.reference_only_v200=true;o.wife_personal_reference_v205=true;if(refKind==='purchase')o.wife_card_claim_preserved_v205=true;}
      else if(!wanted&&o.reference_only_v200===true&&o.wife_personal_reference_v205===true){if(o.wife_original_count_v205==null)delete o.count_in_spending;else o.count_in_spending=o.wife_original_count_v205;for(const k of ['reference_only_v200','wife_personal_reference_v205','wife_card_claim_preserved_v205','wife_original_count_v205'])delete o[k];}
    }
    // Remove obsolete alternative spellings so AUTO truly uses the category rule.
    delete o.cost_behavior;delete o.fixed_variable_class;
    if(kind==='cash')o.is_transfer=econ==='TRANSFER';
    if(kind==='purchase'){
      const choice=chooseBillingMonth('purchase',o,chosenCardMaster,o.purchase_date,o.billing_month||'');
      if(chosenCardMaster&&choice.mode==='missing-closing-day')return alert('カードマスターの締め日が未設定です。Settings → カードで締め日を設定してください。');
      const lines=linkedBillingLines(st,o);
      applyCardMasterChoice(o,chosenCardMaster);updateAutoMonth(o,choice,chosenCardMaster,o.purchase_date);
      for(const l of lines)applyCardMasterChoice(l,chosenCardMaster);
    }
    if(kind!=='cash_expense'){if(remember)setRememberRule(st,kind,o,name,actions);else disableConflictingRules(st,kind,o,name,actions)}
    const editContext=m._editContext;
    o.transaction_reviewed_v273=true;
    const nextRecord=advance?editContext?.next:null;
    st.reviewQueue=(st.reviewQueue||[]).filter(q=>norm(q.merchant||q.description||'')!==norm(name));
    try{
      const saved=persist(st,remember?'取引分類ルール保存済み':'取引分類保存済み');
      // A no-op is only safe when the resulting cash row is already present.
      if(kind==='cash_expense')assertCashExpenseSaved(id,o);
      if(saved===false&&kind!=='cash_expense')
        window.setTreasurySaveStatus?.('変更なし・保存済み');
    }catch(e){if(kind==='cash_expense')cashSaveError(e);else window.alert?.('保存できませんでした：'+String(e?.message||e));return}
    closeTransactionEditor();
    window.householdExpenseUnifiedV148?.render?.();
    importEditSaved(editContext,kind,id);
    restoreTransactionEditContext(editContext);
    // iPhone Safari can update the viewport one frame after a modal closes.
    const retainScroll=()=>restoreTransactionEditContext(editContext);
    if(typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(retainScroll);
    nextAfterSave(editContext,nextRecord);
    setTimeout(()=>{window.renderDashboardV39?.();window.householdPlanningUiV79?.renderDashboard79?.()},0)
  }
  function transactionClick(e){const d=e.target.closest?.('[data-v110-tx-detail]');if(!d)return;e.preventDefault();openTransactionDetail(d.dataset.v110Kind,d.dataset.v110Id)}
  window.openSemanticTransactionEditorV108=openTransactionEditor;

  function needsReview(o){if(o?.review_status==='RESOLVED'||o?.transaction_reviewed_v273===true)return false;return Number(o?.confidence??1)<.7||String(o?.economic_type||'UNKNOWN')==='UNKNOWN'||(String(o?.economic_type)==='EXPENSE'&&!o.category)}
  function reviewRows(st){
    const rows=[];(st.purchaseEvents||[]).forEach((o,i)=>{if(o.count_in_spending!==false&&needsReview(o))rows.push({kind:'purchase',o,id:recordId('purchase',o,i)})});(st.cashTransactions||[]).forEach((o,i)=>{if(needsReview(o))rows.push({kind:'cash',o,id:recordId('cash',o,i)})});return rows.sort((a,b)=>recordDate(b.kind,b.o).localeCompare(recordDate(a.kind,a.o))).slice(0,200)
  }
  function ensureReview(){
    const old=$('reviewCenterCardV40');if(old)old.style.display='none';const grid=document.querySelector('#transactions .grid');if(!grid)return;
    if(!$('semanticReviewV48')){const card=document.createElement('div');card.id='semanticReviewV48';card.className='card full';card.innerHTML=`<div class="title">要確認 <span class="tag">分類 v48</span></div><div class="tiny">「お金の性質」「通常/特別」「用途カテゴリ」を別々に確認します。必要な場合は「次回も同じ利用先に分類を適用」を選んで保存します。</div><div class="controls" style="margin-top:8px"><button type="button" class="btn secondary" data-v48-confirm-all>全件確認済み</button></div><div id="semanticReviewRowsV48" style="margin-top:10px"></div>`;const tx=$('semanticTransactionsV48');tx?.after(card);card.addEventListener('click',reviewClick);card.addEventListener('change',reviewChange)}
  }
  function catOptions(selected){return `<option value="">未分類</option>${Object.entries(categoryDefs()).map(([k,v])=>`<option value="${k}" ${k===selected?'selected':''}>${esc(v.label)}</option>`).join('')}`}
  function subOptions(cat,selected){const defs=categoryDefs()[cat]?.subs||['OTHER'];return defs.map(s=>`<option value="${s}" ${s===selected?'selected':''}>${esc(subLabel(cat,s))}</option>`).join('')}
  function reviewHtml(r){const o=r.o,e=String(o.economic_type||'UNKNOWN'),sp=String(o.spending_class||'NORMAL'),cat=o.category||'',sub=o.subcategory||'OTHER',attrs=`data-v48-kind="${esc(r.kind)}" data-v48-id="${esc(r.id)}"`;return `<div class="card" style="padding:12px;margin-top:8px" ${attrs}><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div><b>${esc(recordName(r.kind,o))}</b><div class="tiny">${esc(recordDate(r.kind,o))} · ${esc(recordSource(r.kind,o))} · confidence ${Number(o.confidence??0).toFixed(2)}</div></div><b class="amt">${yen(Math.abs(recordAmount(r.kind,o)))}</b></div><div class="form" style="grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px"><div class="field"><label>お金の性質</label><select data-v48-econ>${ECON.map(x=>`<option value="${x}" ${x===e?'selected':''}>${ECON_LABEL[x]}</option>`).join('')}</select></div><div class="field"><label>通常 / 特別</label><select data-v48-spend ${e!=='EXPENSE'?'disabled':''}><option value="NORMAL" ${sp==='NORMAL'?'selected':''}>通常費</option><option value="SPECIAL" ${sp==='SPECIAL'?'selected':''}>特別費</option></select></div><div class="field"><label>カテゴリ</label><select data-v48-cat ${e!=='EXPENSE'?'disabled':''}>${catOptions(cat)}</select></div><div class="field"><label>サブカテゴリ</label><select data-v48-sub ${e!=='EXPENSE'?'disabled':''}>${subOptions(cat,sub)}</select></div></div><div class="controls" style="margin-top:8px"><button class="btn" data-v48-review-save>明細を保存</button><label class="tiny"><input type="checkbox" data-v48-review-remember> 次回も同じ利用先に分類を適用</label></div></div>`}
  function renderReview(){ensureReview();const host=$('semanticReviewRowsV48');if(!host)return;const rows=reviewRows(stateNow());host.innerHTML=rows.length?rows.map(reviewHtml).join(''):'<div class="note good">要確認はありません。</div>'}
  function updateReviewSub(card){const cat=card.querySelector('[data-v48-cat]')?.value||'',sub=card.querySelector('[data-v48-sub]');if(sub)sub.innerHTML=subOptions(cat,sub.value)}
  function reviewChange(e){const card=e.target.closest?.('[data-v48-kind]');if(!card)return;if(e.target.matches('[data-v48-cat]'))updateReviewSub(card);if(e.target.matches('[data-v48-econ]')){const expense=e.target.value==='EXPENSE';card.querySelector('[data-v48-spend]').disabled=!expense;card.querySelector('[data-v48-cat]').disabled=!expense;card.querySelector('[data-v48-sub]').disabled=!expense}}
  function saveReviewCard(card,remember){
    const st=stateNow(),o=findRecord(st,card.dataset.v48Kind,card.dataset.v48Id);if(!o)return;const econ=card.querySelector('[data-v48-econ]').value,spend=card.querySelector('[data-v48-spend]').value,cat=card.querySelector('[data-v48-cat]').value||null,sub=card.querySelector('[data-v48-sub]').value||null;
    o.economic_type=econ;o.spending_class=econ==='EXPENSE'?spend:null;o.category=econ==='EXPENSE'?cat:null;o.subcategory=econ==='EXPENSE'?sub:null;o.expense_scope=econ==='EXPENSE'?spend:econ==='INVESTMENT'?'INVESTMENT':econ.startsWith('DEBT_')?'DEBT':econ==='TRANSFER'?'TRANSFER':econ==='INCOME'?'INCOME':null;o.ordinary_or_special=o.expense_scope;o.confidence=1;o.review_status='RESOLVED';o.reviewed_at=new Date().toISOString();
    const name=recordName(card.dataset.v48Kind,o);st.reviewQueue=(st.reviewQueue||[]).filter(q=>norm(q.merchant||q.description||'')!==norm(name));
    if(remember){st.automationRules=Array.isArray(st.automationRules)?st.automationRules:[];const kind=card.dataset.v48Kind,key=sem()?.ruleKey?.(kind,o)||`${kind}|${norm(name)}`;let rule=st.automationRules.find(r=>r.active!==false&&String(r.match?.key||'')===key);const actions={economic_type:econ,spending_class:econ==='EXPENSE'?spend:null,category:econ==='EXPENSE'?cat:null,subcategory:econ==='EXPENSE'?sub:null};if(rule){rule.actions=actions;rule.updatedAt=new Date().toISOString()}else st.automationRules.push({id:`rule:${crypto.randomUUID()}`,active:true,match:{kind,key,name},actions,source:'semantic-review-v48',createdAt:new Date().toISOString()})}
    persist(st,remember?'分類ルール保存済み':'分類保存済み');
  }
  function confirmAllSemanticReviews(){
    const st=stateNow(),rows=reviewRows(st),queued=Array.isArray(st.reviewQueue)?st.reviewQueue.length:0;
    if(!rows.length&&!queued)return;
    if(!window.confirm('要確認 '+rows.length+'件と確認キュー '+queued+'件を確認済みにします。金額・分類は変更しません。'))return;
    const now=new Date().toISOString();
    for(const r of rows){
      r.o.review_status='RESOLVED';
      r.o.transaction_reviewed_v273=true;
      r.o.reviewed_at=now;
      r.o.reviewed_by='user_bulk_confirm';
    }
    st.reviewQueue=[];
    persist(st,'要確認の一括確認済み');
    renderReview();
  }
  function reviewClick(e){
    if(e.target.closest?.('[data-v48-confirm-all]'))return confirmAllSemanticReviews();
    const card=e.target.closest?.('[data-v48-kind]');if(!card)return;if(e.target.closest('[data-v48-review-save]'))saveReviewCard(card,!!card.querySelector('[data-v48-review-remember]')?.checked)}

  function ensureFixedMaster(){
    const old=$('unifiedFixedMasterV43');if(old)old.style.display='none';const old2=$('phase10FixedCardV41');if(old2)old2.style.display='none';const old3=$('phase10AnnualCardV41');if(old3)old3.style.display='none';
    const grid=document.querySelector('#settings .grid');if(!grid)return;
    if(!$('semanticFixedMasterV48')){const card=document.createElement('div');card.id='semanticFixedMasterV48';card.className='card full';card.innerHTML=`<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap"><div><div class="title" style="margin-bottom:3px">予定・固定費マスタ <span class="tag">v48</span></div><div class="tiny">これは実績取引ではなく予定テンプレートです。支出の用途と、現金がどこから出るかを分けて管理します。</div></div><div class="controls"><button class="btn" data-v48-add="MONTHLY">＋毎月</button><button class="btn secondary" data-v48-add="SEMI_FIXED">＋準固定</button><button class="btn secondary" data-v48-add="ONCE">＋単発</button><button class="btn secondary" data-v48-add="BIMONTHLY">＋隔月収入</button><button class="btn secondary" data-v48-add="ANNUAL">＋年払い</button></div></div><div id="semanticFixedRowsV48" style="margin-top:10px"></div>`;grid.prepend(card);card.addEventListener('click',fixedClick);card.addEventListener('change',fixedChange)}
  }
  function paymentCards(st){return (st.masters?.cards||[]).filter(c=>c.active!==false)}
  function fixedRow(x,st){
    const id=esc(String(x.id)),e=String(x.economic_type||'EXPENSE'),sp=String(x.spending_class||'NORMAL'),cat=x.category||'',sub=x.subcategory||'OTHER',route=e==='INCOME'?'DIRECT':String(x.paymentRoute||x.payment_route||'DIRECT'),cad=String(x.cadence||'MONTHLY'),cards=paymentCards(st),months=Array.isArray(x.activeMonths)?x.activeMonths.map(Number):[],bon=Array.isArray(x.bonusAllocations)?x.bonusAllocations:[],b1=bon[0]||{},b2=bon[1]||{};
    const dated=['ONCE','BIMONTHLY'].includes(cad),cadLabel=({MONTHLY:'毎月',SEMI_FIXED:'準固定',ANNUAL:'年払い',ONCE:'単発',BIMONTHLY:'隔月'})[cad]||cad;const summary=e==='EXPENSE'?`${SPEND_LABEL[sp]||sp} · ${categoryPath(x)}`:ECON_LABEL[e]||e;
    return `<details class="card" style="padding:12px;margin-top:8px" data-v48-fixed="${id}"><summary style="cursor:pointer;display:flex;justify-content:space-between;gap:8px;align-items:flex-start"><div><b>${esc(x.name||'未設定')}</b><div class="tiny">${esc(cadLabel)}${dated?` ${esc(x.plannedDate||"日付未設定")}`:""} · ${yen(x.amount)} · ${esc(summary)} · ${esc(ROUTE_LABEL[route]||route)}</div></div><span class="tag">${x.active===false?'停止':'有効'}</span></summary><div class="form" style="grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px"><div class="field"><label>名称</label><input data-f-name value="${esc(x.name||'')}"></div><div class="field"><label>金額</label><input data-f-amount type="number" min="0" value="${Math.abs(Number(x.amount)||0)}"></div><div class="field"><label>周期</label><select data-f-cad><option value="MONTHLY" ${cad==='MONTHLY'?'selected':''}>毎月</option><option value="SEMI_FIXED" ${cad==='SEMI_FIXED'?'selected':''}>準固定</option><option value="ANNUAL" ${cad==='ANNUAL'?'selected':''}>年払い</option><option value="ONCE" ${cad==='ONCE'?'selected':''}>単発</option><option value="BIMONTHLY" ${cad==='BIMONTHLY'?'selected':''}>隔月</option></select></div><div class="field"><label>お金の性質</label><select data-f-econ>${ECON.map(v=>`<option value="${v}" ${v===e?'selected':''}>${ECON_LABEL[v]}</option>`).join('')}</select></div><div class="field"><label>通常 / 特別</label><select data-f-spend ${e!=='EXPENSE'?'disabled':''}><option value="NORMAL" ${sp==='NORMAL'?'selected':''}>通常費</option><option value="SPECIAL" ${sp==='SPECIAL'?'selected':''}>特別費</option></select></div><div class="field"><label>カテゴリ</label><select data-f-cat ${e!=='EXPENSE'?'disabled':''}>${catOptions(cat)}</select></div><div class="field"><label>サブカテゴリ</label><select data-f-sub ${e!=='EXPENSE'?'disabled':''}>${subOptions(cat,sub)}</select></div><div class="field"><label>支払経路</label><select data-f-route ${e==='INCOME'?'disabled':''}>${ROUTES.map(v=>`<option value="${v}" ${v===route?'selected':''}>${ROUTE_LABEL[v]}</option>`).join('')}</select></div><div class="field"><label>支払カード</label><select data-f-card ${route!=='CARD'?'disabled':''}><option value="">未指定</option>${cards.map(c=>`<option value="${esc(c.name)}" ${String(x.paymentCard||'')===String(c.name)?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div><div class="field" data-f-day-wrap ${dated?'hidden':''}><label>支払・入金日</label><input data-f-day type="number" min="1" max="31" value="${Number(x.dueDay||x.paymentDay||x.day)||''}" placeholder="1〜31"></div><div class="field" data-f-date-wrap ${dated?'':'hidden'}><label data-f-date-label>${cad==='BIMONTHLY'?'初回入金日':route==='CARD'?'カード利用予定日':'予定日'}</label><input data-f-date type="date" value="${esc(x.plannedDate||'')}"><div class="tiny">単発は1回だけ、隔月は初回から2か月ごと。カードは利用日ではなく引落日に残高へ反映。</div></div></div>${cad==='SEMI_FIXED'?`<div style="margin-top:8px"><div class="tiny">適用月</div><div class="controls" style="flex-wrap:wrap;margin-top:5px">${Array.from({length:12},(_,i)=>i+1).map(m=>`<label class="tag"><input type="checkbox" data-f-month="${m}" ${months.includes(m)?'checked':''}> ${m}月</label>`).join('')}</div></div>`:''}${cad==='ANNUAL'?`<div class="form" style="grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px"><div class="field"><label>支払月</label><input data-f-due-month type="number" min="1" max="12" value="${Number(x.dueMonth)||''}"></div><div class="field"><label>積立済額</label><input data-f-reserved type="number" min="0" value="${Number(x.reservedAmount)||0}"></div><div class="field"><label>積立方式</label><select data-f-mode><option value="AUTO" ${String(x.reserveMode||'AUTO')!=='CUSTOM'?'selected':''}>期日までに自動</option><option value="CUSTOM" ${String(x.reserveMode)==='CUSTOM'?'selected':''}>毎月額指定</option></select></div><div class="field"><label>毎月積立額（自動は計算結果）</label><input data-f-monthly type="number" min="0" ${String(x.reserveMode||'AUTO')==='AUTO'?'readonly':''} value="${String(x.reserveMode||'AUTO')==='CUSTOM'?Number(x.monthlyReserveAmount)||0:0}"></div><div class="field"><label>ボーナス1 月 / 額</label><div class="controls"><input data-f-bm1 type="number" min="1" max="12" value="${b1.month||''}"><input data-f-ba1 type="number" min="0" value="${b1.amount||''}"></div></div><div class="field"><label>ボーナス2 月 / 額</label><div class="controls"><input data-f-bm2 type="number" min="1" max="12" value="${b2.month||''}"><input data-f-ba2 type="number" min="0" value="${b2.amount||''}"></div></div></div>`:''}<div class="controls" style="margin-top:10px"><button class="btn" data-v48-fixed-save>保存</button><button class="btn secondary" data-v48-fixed-del>削除</button></div></details>`
  }
  function renderFixed(){ensureFixedMaster();const host=$('semanticFixedRowsV48');if(!host)return;const st=stateNow(),items=[...(st.masters?.fixedExpenses||[])].filter(x=>x.active!==false).sort((a,b)=>String(a.cadence).localeCompare(String(b.cadence))||String(a.name).localeCompare(String(b.name),'ja'));host.innerHTML=items.length?items.map(x=>fixedRow(x,st)).join(''):'<div class="muted">予定はまだありません。</div>'}
  function fixedChange(e){const box=e.target.closest?.('[data-v48-fixed]');if(!box)return;if(e.target.matches('[data-f-cat]')){const sub=box.querySelector('[data-f-sub]');sub.innerHTML=subOptions(e.target.value,sub.value)}if(e.target.matches('[data-f-econ]')){const ex=e.target.value==='EXPENSE';box.querySelector('[data-f-spend]').disabled=!ex;box.querySelector('[data-f-cat]').disabled=!ex;box.querySelector('[data-f-sub]').disabled=!ex}if(e.target.matches('[data-f-cad],[data-f-econ],[data-f-route]')){const cad=box.querySelector('[data-f-cad]').value,econ=box.querySelector('[data-f-econ]'),route=box.querySelector('[data-f-route]'),dated=['ONCE','BIMONTHLY'].includes(cad);if(cad==='BIMONTHLY')econ.value='INCOME';const income=econ.value==='INCOME';if(income)route.value='DIRECT';route.disabled=income;box.querySelector('[data-f-card]').disabled=income||route.value!=='CARD';for(const selector of ['[data-f-spend]','[data-f-cat]','[data-f-sub]'])box.querySelector(selector).disabled=econ.value!=='EXPENSE';box.querySelector('[data-f-day-wrap]').hidden=dated;box.querySelector('[data-f-date-wrap]').hidden=!dated;box.querySelector('[data-f-date-label]').textContent=cad==='BIMONTHLY'?'初回入金日':route.value==='CARD'?'カード利用予定日':'予定日'}}
  function validMasterDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(s||'')))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s}
  function fixedClick(e){
    const add=e.target.closest?.('[data-v48-add]');if(add){const name=prompt('名称','');if(!name)return;const amount=Number(prompt('金額',''));if(!Number.isFinite(amount)||amount<0)return;const st=stateNow();st.masters=st.masters||{};st.masters.fixedExpenses=Array.isArray(st.masters.fixedExpenses)?st.masters.fixedExpenses:[];const cadence=add.dataset.v48Add,income=cadence==='BIMONTHLY',category=income?null:sem()?.inferCategory?.(name,null)||null,spending=income?null:['ANNUAL','ONCE'].includes(cadence)?'SPECIAL':'NORMAL';let plannedDate=null;if(['ONCE','BIMONTHLY'].includes(cadence)){plannedDate=prompt(income?'初回入金日（YYYY-MM-DD）':'予定日（YYYY-MM-DD）',new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10));if(!validMasterDate(plannedDate))return alert('予定日を確認してください。')}st.masters.fixedExpenses.push({id:`fixed:${crypto.randomUUID()}`,name:name.trim(),amount:Math.abs(amount),cadence,plannedDate,active:true,template_kind:'SCHEDULE',economic_type:income?'INCOME':'EXPENSE',spending_class:spending,expense_scope:income?'INCOME':spending,ordinary_or_special:income?'INCOME':spending,category,subcategory:income?null:sem()?.inferSubcategory?.(category,name,null)||null,paymentRoute:'DIRECT',payment_route:'DIRECT',forecastEnabled:true,createdAt:new Date().toISOString(),source:'semantic-master-v48'});persist(st,'予定マスタ追加');return}
    const box=e.target.closest?.('[data-v48-fixed]');if(!box)return;const id=box.dataset.v48Fixed,st=stateNow(),x=(st.masters?.fixedExpenses||[]).find(v=>String(v.id)===String(id));if(!x)return;
    if(e.target.closest('[data-v48-fixed-del]')){if(confirm(`${x.name||'この予定'}を削除しますか？`)){st.masters.fixedExpenses=st.masters.fixedExpenses.filter(v=>String(v.id)!==String(id));persist(st,'予定マスタ削除')}return}
    if(!e.target.closest('[data-v48-fixed-save]'))return;const name=box.querySelector('[data-f-name]').value.trim(),amount=Number(box.querySelector('[data-f-amount]').value),cad=box.querySelector('[data-f-cad]').value,econ=box.querySelector('[data-f-econ]').value,spend=box.querySelector('[data-f-spend]').value,cat=box.querySelector('[data-f-cat]').value||null,sub=box.querySelector('[data-f-sub]').value||null,route=box.querySelector('[data-f-route]').value,card=box.querySelector('[data-f-card]').value||null,dayRaw=box.querySelector('[data-f-day]').value,day=dayRaw===''?null:Number(dayRaw);const dated=['ONCE','BIMONTHLY'].includes(cad),plannedDate=box.querySelector('[data-f-date]')?.value||null;if(!name||!Number.isFinite(amount)||amount<0)return alert('名称・金額を確認してください。');if(dated&&!validMasterDate(plannedDate))return alert('予定日を確認してください。');if(cad==='BIMONTHLY'&&econ!=='INCOME')return alert('隔月は収入として登録してください。');if(econ==='INCOME'&&(route!=='DIRECT'||cad==='ANNUAL'))return alert('収入は直接入金・年払い以外で登録してください。');if(route==='CARD'&&!card)return alert('支払カードを選択してください。');if(day!==null&&(!Number.isInteger(day)||day<1||day>31))return alert('支払日を確認してください。');Object.assign(x,{name,amount:Math.abs(amount),cadence:cad,plannedDate:dated?plannedDate:null,economic_type:econ,spending_class:econ==='EXPENSE'?spend:null,expense_scope:econ==='EXPENSE'?spend:econ==='INVESTMENT'?'INVESTMENT':econ.startsWith('DEBT_')?'DEBT':econ==='TRANSFER'?'TRANSFER':econ==='INCOME'?'INCOME':null,ordinary_or_special:econ==='EXPENSE'?spend:econ==='INVESTMENT'?'INVESTMENT':econ.startsWith('DEBT_')?'DEBT':econ==='TRANSFER'?'TRANSFER':econ==='INCOME'?'INCOME':null,category:econ==='EXPENSE'?cat:null,subcategory:econ==='EXPENSE'?sub:null,paymentRoute:route,payment_route:route,paymentCard:route==='CARD'?card:null,dueDay:dated?Number(plannedDate.slice(8,10)):day,forecastEnabled:true});
    if(cad==='SEMI_FIXED')x.activeMonths=[...box.querySelectorAll('[data-f-month]:checked')].map(c=>Number(c.dataset.fMonth));else delete x.activeMonths;
    if(cad==='ANNUAL'){const dm=Number(box.querySelector('[data-f-due-month]')?.value),reserved=Math.max(0,Number(box.querySelector('[data-f-reserved]')?.value)||0),mode=box.querySelector('[data-f-mode]')?.value||'AUTO',monthly=Math.max(0,Number(box.querySelector('[data-f-monthly]')?.value)||0),bonus=[];for(const n of [1,2]){const m=Number(box.querySelector(`[data-f-bm${n}]`)?.value),a=Number(box.querySelector(`[data-f-ba${n}]`)?.value);if(m>=1&&m<=12&&a>0)bonus.push({month:m,amount:a})}x.dueMonth=dm>=1&&dm<=12?dm:null;x.reservedAmount=reserved;x.reserveMode=mode;x.monthlyReserveAmount=mode==='CUSTOM'?monthly:0;x.bonusAllocations=bonus}
    persist(st,'予定マスタ保存済み');
  }

  function ensureCardSettings(){
    const grid=document.querySelector('#settings .grid');if(!grid)return;
    if(!$('semanticCardSettingsV48')){const card=document.createElement('div');card.id='semanticCardSettingsV48';card.className='card full';card.innerHTML=`<div class="title">カード設定 <span class="tag">v48</span></div><div class="tiny">カード払い固定費のCash Flow見込には、カードごとの引落日を使います。過去の請求CSVがあれば自動推定もできます。</div><div id="semanticCardRowsV48" style="margin-top:8px"></div>`;const fixed=$('semanticFixedMasterV48');if(fixed)fixed.after(card);else grid.prepend(card);card.addEventListener('click',e=>{const b=e.target.closest?.('[data-v48-card-save]');if(!b)return;const st=stateNow(),c=(st.masters?.cards||[]).find(x=>String(x.id)===String(b.dataset.v48CardSave));if(!c)return;const input=card.querySelector(`[data-v48-card-day="${CSS.escape(String(c.id))}"]`),raw=input?.value,day=raw===''?null:Number(raw);if(day!==null&&(!Number.isInteger(day)||day<1||day>31))return alert('引落日を確認してください。');c.settlementDay=day;persist(st,'カード設定保存済み')})}
  }
  function inferredCardDay(st,name){const rows=(st.cardSettlements||[]).filter(s=>s.due_date&&norm(s.card).includes(norm(name).replace(/カード/g,''))).sort((a,b)=>String(b.due_date).localeCompare(String(a.due_date)));return rows.length?Number(String(rows[0].due_date).slice(8,10))||null:null}
  function renderCardSettings(){ensureCardSettings();const host=$('semanticCardRowsV48');if(!host)return;const st=stateNow(),cards=(st.masters?.cards||[]).filter(c=>c.active!==false);host.innerHTML=cards.length?cards.map(c=>{const inferred=inferredCardDay(st,c.name),value=Number(c.settlementDay||c.paymentDay||c.dueDay)||'';return `<div class="row"><div><b>${esc(c.name||'カード')}</b><div class="tiny">${value?`引落日 ${value}日`:inferred?`過去請求から ${inferred}日を推定可能`:'引落日未設定'}</div></div><div class="controls"><input style="width:90px" type="number" min="1" max="31" placeholder="日" data-v48-card-day="${esc(String(c.id))}" value="${value}"><button class="btn secondary" data-v48-card-save="${esc(String(c.id))}">保存</button></div></div>`}).join(''):'<div class="muted">カードマスタがありません。</div>'}

  function renderCashflowTable(){
    const body=$('eventsBody');if(!body||typeof forecast!=='function')return;const horizon=Number($('forecastHorizon')?.value)||90,f=forecast(horizon);const th=body.closest('table')?.querySelector('thead tr');if(th&&th.children[2])th.children[2].textContent='家計上の扱い';
    body.innerHTML=f.rows.map(e=>`<tr><td>${esc(e.date||'')}</td><td>${esc(e.name||'')}</td><td>${esc(semanticLabel(e))}</td><td class="${Number(e.amount)<0?'bad':Number(e.amount)>0?'good':''}">${Number(e.amount)>0?'+':''}${yen(e.amount)}</td><td>${yen(e.balance)}</td><td>${e.generated?'':`<button class="btn secondary" onclick="delEvent('${esc(e.id)}')">削除</button>`}</td></tr>`).join('')
  }
  function dashboardTotals(st){return sem()?.monthEconomicTotals?.()||{ordinary:0,special:0,investment:0,debt:0,transfer:0,income:0}}
  function renderDashboardSemantic(){
    const st=stateNow(),t=dashboardTotals(st),month=$('dashboardMonthV39');if(month)month.innerHTML=`<div class="row"><span>通常支出</span><b>${yen(t.ordinary)}</b></div><div class="row"><span>特別費</span><b>${yen(t.special)}</b></div><div class="tiny" style="margin-top:8px">以下は「支出」ではなく資金の性質です。</div><div class="row"><span>投資</span><b>${yen(t.investment)}</b></div><div class="row"><span>借入返済</span><b>${yen(t.debt)}</b></div><div class="row"><span>資金移動</span><b>${yen(t.transfer)}</b></div><div class="controls" style="margin-top:8px"><button class="btn secondary" data-dashboard-go="transactions">明細を見る</button></div>`;
    let upcoming=[];try{upcoming=generated(180).slice(0,8)}catch{}const up=$('dashboardUpcomingV39');if(up)up.innerHTML=(upcoming.length?upcoming.map(e=>`<div class="row" style="align-items:flex-start"><div><b>${esc(e.name||'予定')}</b><div class="tiny">${esc(e.date||'')} · ${esc(semanticLabel(e))}</div></div><b class="amt ${Number(e.amount)<0?'bad':Number(e.amount)>0?'good':''}">${Number(e.amount)>0?'+':''}${yen(e.amount)}</b></div>`).join(''):'<div class="muted">6か月以内の予定なし</div>')+`<div class="controls" style="margin-top:8px"><button class="btn secondary" data-dashboard-go="cashflow">Cash Flowを見る</button></div>`;
    const ob=$('dashboardObligationsV39'),sched=window.householdAnnualReserveScheduleV41?.();if(ob&&sched){const current=sched.months?.[0],reserve=Number(sched.totals?.[current]||0),liab=(st.masters?.liabilities||[]).filter(x=>x.active!==false).reduce((a,x)=>a+Math.max(0,Number(x.balance??x.referenceBalance??0)||0),0);ob.innerHTML=`<div class="row"><span>今月の年払い積立</span><b>${yen(reserve)}</b></div><div class="row"><span>負債マスタ参考合計</span><b>${yen(liab)}</b></div><div class="tiny" style="margin-top:8px">年払い積立はボーナス配分を含む現在の積立プランを使用します。</div><div class="controls" style="margin-top:8px"><button class="btn secondary" data-dashboard-go="settings">予定・負債を管理</button></div>`}
    const alerts=$('dashboardAlertsV39');if(alerts){const rev=reviewRows(st).length,unknown=(st.events||[]).filter(e=>String(e.date||'')>=new Date().toISOString().slice(0,10)&&(e.amount===null||e.amount===''||!Number.isFinite(Number(e.amount)))).length,issues=[];if(rev)issues.push(`分類の要確認 ${rev}件`);if(unknown)issues.push(`金額未定の予定 ${unknown}件`);const cardMissing=(st.masters?.fixedExpenses||[]).filter(m=>m.active!==false&&String(m.paymentRoute||m.payment_route)==='CARD'&&!m.paymentCard).length;if(cardMissing)issues.push(`支払カード未指定のカード固定費 ${cardMissing}件`);alerts.innerHTML=issues.length?issues.map(x=>`<div class="note warn" style="margin-bottom:8px">${esc(x)}</div>`).join(''):'<div class="note good">主要な要確認事項はありません。</div>'}
    ['kpiNet','kpiCash','kpiLow','kpiInvest','nextEvents','safety'].forEach(id=>{const c=$(id)?.closest('.card');if(c)c.style.display='none'});
  }
  function patchCardDetails(){document.querySelectorAll('#cardClaimsRowsV46 .row .tiny').forEach(el=>{if(el.dataset.v48Patched)return;el.dataset.v48Patched='1'})}
  function renderAll(){
    // Replacing rows mutates the observed app tree. Do not schedule another
    // full render for mutations produced by this render itself.
    observer?.disconnect();
    try{
      prepareTransactionsPage();ensureReview();ensureFixedMaster();ensureCardSettings();
      if($('transactions')?.classList.contains('active')){renderTransactions();renderReview();patchCardDetails()}
      if($('settings')?.classList.contains('active')){renderFixed();renderCardSettings()}
      if($('cashflow')?.classList.contains('active'))renderCashflowTable();
      if($('dashboard')?.classList.contains('active'))renderDashboardSemantic();
    }
    finally{const main=document.querySelector('main.app');if(observer&&main)observer.observe(main,{childList:true,subtree:true})}
  }
  function queue(mutations){
    // Avoid rebuilding every page for background/hidden DOM updates. The active
    // page still receives a full render on navigation and when focus returns.
    if(Array.isArray(mutations)&&mutations.length){
      const active=document.querySelector('main.app .page.active');
      if(!active||!mutations.some(m=>active.contains(m.target)))return;
    }
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(document.hidden)return;
      renderAll();
    },150);
  }
  function boot(){renderAll();document.addEventListener('click',e=>{if(e.target.closest?.('[data-page]'))setTimeout(renderAll,0)});document.addEventListener('change',e=>{if(e.target?.id==='forecastHorizon')setTimeout(renderCashflowTable,0)});const main=document.querySelector('main.app');if(main){observer=new MutationObserver(queue);observer.observe(main,{childList:true,subtree:true})}window.addEventListener('focus',queue);window.renderSemanticUiV48=renderAll}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else setTimeout(boot,0);
})();
