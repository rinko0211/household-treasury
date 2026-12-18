(() => {
  if (window.__cashflowReconciliationV102) return;
  window.__cashflowReconciliationV102 = true;

  const VERSION = 102;
  const LOAD_REBUILD_VERSION = 105;
  const HORIZON_DAYS = 400;
  const $ = id => document.getElementById(id);
  const stateNow = () => (window.getTreasuryStateRaw || window.getTreasuryState)?.() || {};
  const iso = d => {
    const x = new Date(d);
    return Number.isNaN(x.getTime()) ? '' : `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`;
  };
  const today = () => iso(new Date());
  const norm = s => String(s ?? '').normalize('NFKC').replace(/[\s　()（）［］\[\]・\-_/\.]/g,'').toUpperCase();
  const yen = n => new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
  const esc = s => String(s ?? '').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  let internalWrite = false;
  let timer = null;
  let rebuildPending = false;

  function ensureModel(st) {
    const legacy = st.cashflowRolloverV101 && typeof st.cashflowRolloverV101 === 'object' ? st.cashflowRolloverV101 : null;
    const cur = st.cashflowReconciliationV102 && typeof st.cashflowReconciliationV102 === 'object'
      ? st.cashflowReconciliationV102
      : (legacy ? structuredClone(legacy) : {});
    cur.version = VERSION;
    cur.pending = Array.isArray(cur.pending) ? cur.pending : [];
    cur.history = Array.isArray(cur.history) ? cur.history : [];
    st.cashflowReconciliationV102 = cur;
    return cur;
  }

  const EVIDENCE_KEYS=['cashTransactions','purchaseEvents','cardSettlements','investmentEvents','assetSnapshots','imports'];

  function recoveryEvidenceCandidates(){
    if(typeof localStorage==='undefined')return[];
    const out=[];
    try{
      const history=JSON.parse(localStorage.getItem('householdTreasuryRecoveryHistoryV1')||'[]');
      if(Array.isArray(history))for(const x of history)if(x?.state&&typeof x.state==='object')out.push(x.state);
    }catch{}
    for(const key of ['householdTreasuryConflictBackup','householdTreasuryRemoteConflictBackup']){
      try{
        const x=JSON.parse(localStorage.getItem(key)||'null');
        if(x?.state&&typeof x.state==='object')out.push(x.state);
      }catch{}
    }
    return out;
  }

  function salvageCanonicalEvidence(st){
    const api=window.householdTreasuryEvidenceMergeV104;
    if(!api?.mergeEvidenceArray)return {changed:false,recovered:0,sources:0};
    const currentDate=mainBankRows(st).at(-1)?.t?.date||'';
    const ranked=recoveryEvidenceCandidates().map(cand=>({
      cand,
      bankDate:mainBankRows(cand).at(-1)?.t?.date||'',
      evidenceCount:EVIDENCE_KEYS.reduce((n,k)=>n+(Array.isArray(cand?.[k])?cand[k].length:0),0)
    })).filter(x=>x.bankDate&&x.bankDate>currentDate)
      .sort((a,b)=>String(b.bankDate).localeCompare(String(a.bankDate))||b.evidenceCount-a.evidenceCount);
    const best=ranked[0];
    if(!best)return {changed:false,recovered:0,sources:0};
    let changed=false,recovered=0;
    for(const kind of EVIDENCE_KEYS){
      const before=Array.isArray(st[kind])?st[kind]:[];
      const merged=api.mergeEvidenceArray(kind,before,best.cand?.[kind]);
      if(merged.length!==before.length||JSON.stringify(merged)!==JSON.stringify(before)){
        recovered+=Math.max(0,merged.length-before.length);
        st[kind]=merged;
        changed=true;
      }
    }
    if(changed){
      st.recoveredCanonicalEvidenceV104={
        at:new Date().toISOString(),
        recovered,
        sources:1,
        fromBankDate:best.bankDate
      };
      try{window.repairTreasuryBankBalances?.()}catch{}
    }
    return {changed,recovered,sources:changed?1:0,fromBankDate:best.bankDate};
  }

  function mainBankRows(st) {
    return (st.cashTransactions || []).map((t,index)=>({t,index})).filter(({t})=>{
      if (!t?.date || t.balance_after === null || t.balance_after === '' || !Number.isFinite(Number(t.balance_after))) return false;
      const source = norm(t.source);
      const account = norm(t.account);
      return account === 'MAIN' || source.includes('RAKUTENBANK') || source.includes('楽天銀行');
    }).sort((a,b)=>String(a.t.date).localeCompare(String(b.t.date)) || a.index-b.index);
  }
  function latestImportedAnchor(st) {
    const rows = mainBankRows(st);
    if (!rows.length) return null;
    const x = rows.at(-1).t;
    return {date:String(x.date), balance:Number(x.balance_after), source:'BANK_IMPORT', label:String(x.source||'銀行取込')};
  }
  function earliestImportedDate(st) {
    const rows = mainBankRows(st);
    return rows.length ? String(rows[0].t.date||'') : '';
  }

  function anchorFor(st, now=today()) {
    const model = ensureModel(st);
    const imported = latestImportedAnchor(st);
    if (imported) return imported;

    const cash = Number(st.settings?.cash) || 0;
    if (!model.manualAnchorDate || Number(model.manualAnchorBalance) !== cash) {
      model.manualAnchorDate = now;
      model.manualAnchorBalance = cash;
    }
    return {date:String(model.manualAnchorDate||now), balance:cash, source:'MANUAL_BASELINE', label:'手動開始残高'};
  }

  function addMonthsDate(date,n) {
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth()+n);
    const last = new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    d.setDate(Math.min(day,last));
    return iso(d);
  }
  function addYearsDate(date,n) {
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    const m=d.getMonth(),day=d.getDate();
    d.setFullYear(d.getFullYear()+n,0,1);
    d.setMonth(m,1);
    const last=new Date(d.getFullYear(),m+1,0).getDate();
    d.setDate(Math.min(day,last));
    return iso(d);
  }
  function dateForYm(ym,day) {
    const [y,m]=String(ym).split('-').map(Number);
    if(!y||!m)return'';
    const last=new Date(y,m,0).getDate();
    return `${ym}-${String(Math.min(Math.max(1,Number(day)||1),last)).padStart(2,'0')}`;
  }
  function monthsBetween(fromExclusive,toExclusive) {
    const out=[];
    const a=new Date(`${fromExclusive}T12:00:00`),z=new Date(`${toExclusive}T12:00:00`);
    if(Number.isNaN(a.getTime())||Number.isNaN(z.getTime()))return out;
    for(let d=new Date(a.getFullYear(),a.getMonth(),1);d<z;d.setMonth(d.getMonth()+1)){
      out.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
    }
    return out;
  }
  const inElapsedRange=(date,fromExclusive,toExclusive)=>!!date && date>fromExclusive && date<toExclusive;

  function semanticKey(row) {
    const date=String(row?.date||''),amount=Number(row?.amount)||0;
    const type=String(row?.type||'').toUpperCase(),source=String(row?.source||'').toLowerCase();
    if(type==='SALARY'||source.includes('salary')||/給与|SALARY/i.test(String(row?.name||''))) return `SALARY|${date}|${Math.round(amount)}`;
    if(row?.master_id) return `MASTER|${row.master_id}|${date}|${Math.round(amount)}`;
    if(row?.parent_event_id) return `EVENT|${row.parent_event_id}|${date}|${Math.round(amount)}`;
    if(row?.card && (type.includes('CARD')||source.includes('card_'))) return `CARD|${norm(row.card)}|${date}|${Math.round(amount)}`;
    if(row?.transfer_id) return `TRANSFER|${row.transfer_id}|${date}|${Math.round(amount)}`;
    return `${date}|${norm(row?.name)}|${Math.round(amount)}|${type}`;
  }

  function compact(row, origin='SNAPSHOT') {
    const amount = row?.amount===null || row?.amount==='' || !Number.isFinite(Number(row?.amount)) ? null : Number(row.amount);
    return {
      key: semanticKey(row),
      date:String(row?.date||''),
      name:String(row?.name||'予定'),
      amount,
      type:String(row?.type||''),
      source:String(row?.source||''),
      card:String(row?.card||''),
      billing_month:String(row?.billing_month||''),
      master_id:String(row?.master_id||row?.source_master_id||''),
      parent_event_id:String(row?.parent_event_id||''),
      transfer_id:String(row?.transfer_id||''),
      certainty:String(row?.certainty||''),
      origin,
      capturedAt:new Date().toISOString()
    };
  }

  function eventOccurrences(st,fromExclusive,toExclusive) {
    const out=[];
    const archived=(Array.isArray(st.eventArchiveV104)?st.eventArchiveV104:[]).map(x=>({...x,id:x.source_event_id||x.id}));
    for(const e of [...(st.events||[]),...archived]) {
      const base=String(e.date||'');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(base))continue;
      if(e.amount===null||e.amount===''||!Number.isFinite(Number(e.amount)))continue;
      const rec=String(e.recurring||'NONE').toUpperCase();
      if(rec==='NONE') {
        if(inElapsedRange(base,fromExclusive,toExclusive)) out.push(compact({...e,parent_event_id:e.parent_event_id||e.id,source:e.source||'future_event'},'BACKFILL_EVENT'));
        continue;
      }
      let d=base,guard=0;
      while(d<=fromExclusive&&guard++<1200)d=rec==='MONTHLY'?addMonthsDate(d,1):addYearsDate(d,1);
      while(d&&d<toExclusive&&guard++<2400) {
        out.push(compact({...e,date:d,parent_event_id:e.id,source:'future_recurring'},'BACKFILL_EVENT'));
        d=rec==='MONTHLY'?addMonthsDate(d,1):addYearsDate(d,1);
      }
    }
    return out;
  }

  function salaryOccurrences(st,fromExclusive,toExclusive) {
    const day=Math.min(31,Math.max(1,Number(st.settings?.salaryDay)||18));
    // Shift a Saturday/Sunday payday to the preceding Friday.
    // Bank statements, not scheduled income, remain authoritative.
    const businessPayDate = ym => {
      const nominal=dateForYm(ym,day),weekday=new Date(nominal+'T12:00:00').getDay();
      return weekday===0?addDaysDate(nominal,-2):weekday===6?addDaysDate(nominal,-1):nominal;
    };
    return monthsBetween(fromExclusive,toExclusive).map(ym=>({
      id:`salary:${ym}`,date:businessPayDate(ym),name:'給与',amount:window.householdSalaryCanonicalV135?.salaryForMonth?.(st,ym)??Math.max(0,Number(st.settings?.salary)||0),type:'SALARY',source:'settings_salary'
    })).filter(x=>x.amount>0).filter(x=>inElapsedRange(x.date,fromExclusive,toExclusive)).map(x=>compact(x,'BACKFILL_SALARY'));
  }

  function routeOf(m){return String(m?.paymentRoute||m?.payment_route||'DIRECT').toUpperCase();}
  function masterDay(m){if(['ONCE','BIMONTHLY'].includes(String(m?.cadence||'').toUpperCase())&&/^\d{4}-\d{2}-\d{2}$/.test(String(m.plannedDate||'')))return Number(m.plannedDate.slice(8,10));for(const v of [m?.dueDay,m?.paymentDay,m?.day]){const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=31)return n}return 1;}
  function masterOccurs(m,ym){
    const cad=String(m?.cadence||'MONTHLY').toUpperCase(),month=Number(String(ym).slice(5,7));
    if(['ONCE','BIMONTHLY'].includes(cad)){const first=String(m.plannedDate||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(first))return false;const [y,mo]=ym.split('-').map(Number),[fy,fm]=first.slice(0,7).split('-').map(Number),diff=(y-fy)*12+mo-fm;return diff>=0&&(cad==='ONCE'?diff===0:diff%2===0)}
    if(cad==='MONTHLY')return true;
    if(cad==='SEMI_FIXED')return (m.activeMonths||m.months||[]).map(Number).includes(month);
    if(cad==='ANNUAL')return Number(m.dueMonth||m.paymentMonth||m.annualMonth||m.month)===month;
    return false;
  }
  function masterOccurrences(st,fromExclusive,toExclusive) {
    const out=[],months=monthsBetween(fromExclusive,toExclusive);
    for(const m of st.masters?.fixedExpenses||[]) {
      if(m.active===false||m.forecastEnabled===false||routeOf(m)!=='DIRECT')continue;
      const amount=Math.abs(Number(m.amount)||0),income=String(m.economic_type||'').toUpperCase()==='INCOME';if(!amount)continue;
      for(const ym of months) {
        if(!masterOccurs(m,ym))continue;
        const date=dateForYm(ym,masterDay(m));
        if(!inElapsedRange(date,fromExclusive,toExclusive))continue;
        out.push(compact({
          id:`master:${m.id}:${ym}`,date,name:m.name||'固定費',amount:income?amount:-amount,
          type:income?'MASTER_INCOME':String(m.cadence||'').toUpperCase()==='ANNUAL'?'MASTER_ANNUAL':'MASTER_FIXED',
          source:String(m.cadence||'').toUpperCase()==='ANNUAL'?'master_annual':'master_fixed',master_id:m.id
        },'BACKFILL_MASTER'));
      }
    }
    return out;
  }

  function legacyRuleOccurrences(st,fromExclusive,toExclusive) {
    const out=[],months=monthsBetween(fromExclusive,toExclusive);
    const masters=(st.masters?.fixedExpenses||[]).filter(x=>x.active!==false);
    const masterIds=new Set(masters.map(x=>String(x.id)));
    const masterNames=new Set(masters.map(x=>norm(x.name)).filter(Boolean));
    for(const r of st.rules||[]) {
      if(r.enabled===false||String(r.id)==='salary'||/給与|SALARY/i.test(String(r.name||r.type||'')))continue;
      const mid=String(r.source_master_id||r.master_id||'');
      if((mid&&masterIds.has(mid))||masterNames.has(norm(r.name)))continue;
      if(!Number.isFinite(Number(r.amount))||!Number(r.amount))continue;
      for(const ym of months) {
        const o=(st.overrides||[]).find(x=>x.name===r.name&&x.month===ym);
        const amount=o?Number(o.amount)||0:Number(r.amount)||0;
        const date=dateForYm(ym,r.day||1);
        if(!amount||!inElapsedRange(date,fromExclusive,toExclusive))continue;
        out.push(compact({id:`rule:${r.id}:${ym}`,date,name:r.name||'固定費',amount,type:r.type||'fixed',source:'rule'},'BACKFILL_RULE'));
      }
    }
    return out;
  }

  function settlementOccurrences(st,fromExclusive,toExclusive) {
    return (st.cardSettlements||[]).filter(s=>inElapsedRange(String(s.due_date||''),fromExclusive,toExclusive)&&Number.isFinite(Number(s.amount))&&Math.abs(Number(s.amount))>0)
      .map(s=>compact({
        id:`settlement:${s.settlement_id||s.id||semanticKey(s)}`,date:s.due_date,name:`${s.card||'カード'}カード支払`,
        amount:-Math.abs(Number(s.amount)||0),type:'CARD_SETTLEMENT',source:'card_settlement',card:s.card||'',billing_month:String(s.due_date||'').slice(0,7)
      },'BACKFILL_SETTLEMENT'));
  }

  function cardEstimateReplacedByStatement(st,r) {
    if(String(r?.type||'').toUpperCase()!=='CARD_ESTIMATE'||!r?.card)return false;
    const ym=String(r.billing_month||r.date||'').slice(0,7);
    const api=window.householdCardCycleV81;
    const match=(a,b)=>{
      try{
        const x=api?.resolveCardName?.(a)||a,y=api?.resolveCardName?.(b)||b;
        return window.householdCardIdentityV51?.sameCard?.(x,y) ?? norm(x)===norm(y);
      }catch{return norm(a)===norm(b);}
    };
    return (st.cardSettlements||[]).some(s=>String(s.due_date||'').slice(0,7)===ym&&match(s.card,r.card)&&Math.abs(Number(s.amount)||0)>0);
  }
  function elapsedCardEstimateOccurrences(st,fromExclusive,toExclusive) {
    // When today passes a card payment date, a forecast estimate must not
    // vanish just because the forward-looking generated() no longer includes it.
    // Recompute the authoritative v81 card plan from the bank balance anchor.
    // A confirmed card settlement (if present) takes precedence over estimates.
    const from=new Date(`${fromExclusive}T12:00:00`),to=new Date(`${toExclusive}T12:00:00`);
    if(Number.isNaN(from.getTime())||Number.isNaN(to.getTime())||to<=from)return[];
    const api=window.householdCardCycleV81;
    if(typeof api?.buildPlan!=='function')return[];
    const days=Math.ceil((to-from)/86400000);
    let rows=[];
    try{rows=api.buildPlan(days,fromExclusive)?.rows||[];}catch{return[];}
    return rows.filter(r=>
      String(r.type||'')==='CARD_ESTIMATE' &&
      inElapsedRange(String(r.date||''),fromExclusive,toExclusive) &&
      !cardEstimateReplacedByStatement(st,r)
    ).map(r=>compact(r,'BACKFILL_CARD_ESTIMATE'));
  }

  function backfillCandidates(st,fromExclusive,toExclusive) {
    const all=[
      ...salaryOccurrences(st,fromExclusive,toExclusive),
      ...eventOccurrences(st,fromExclusive,toExclusive),
      ...masterOccurrences(st,fromExclusive,toExclusive),
      ...legacyRuleOccurrences(st,fromExclusive,toExclusive),
      ...elapsedCardEstimateOccurrences(st,fromExclusive,toExclusive),
      ...settlementOccurrences(st,fromExclusive,toExclusive)
    ];
    const m=new Map();
    for(const x of all) {
      if(x.amount===null||!Number.isFinite(Number(x.amount)))continue;
      if(!m.has(x.key))m.set(x.key,x);
      else if(String(x.origin).includes('SETTLEMENT'))m.set(x.key,x);
    }
    return [...m.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,'ja'));
  }

  function historyMap(model){return new Map((model.history||[]).map(x=>[String(x.key||semanticKey(x)),x]));}

  function addDaysDate(date,n) {
    const d=new Date(`${date}T12:00:00`);
    if(Number.isNaN(d.getTime()))return'';
    d.setDate(d.getDate()+Number(n||0));
    return iso(d);
  }
  function dayDistance(a,b) {
    const x=new Date(`${a}T12:00:00`),y=new Date(`${b}T12:00:00`);
    if(Number.isNaN(x.getTime())||Number.isNaN(y.getTime()))return 9999;
    return Math.abs(Math.round((x-y)/86400000));
  }
  function plannedKind(x) {
    const type=String(x?.type||'').toUpperCase(),source=String(x?.source||'').toLowerCase(),name=String(x?.name||'');
    if(type==='BONUS'||source.includes('bonus')||/ボーナス|賞与|期末勤勉|勤勉手当|BONUS/i.test(name))return'BONUS';
    if(type==='SALARY'||source.includes('salary')||/給与|俸給|SALARY/i.test(name))return'SALARY';
    if(type.includes('CARD')||source.includes('card_'))return'CARD';
    if(type.includes('TRANSFER')||source.includes('transfer'))return'TRANSFER';
    return'OTHER';
  }
  function actualKind(t) {
    const type=String(t?.cashflow_type||t?.category||'').toUpperCase();
    const name=String(t?.description_raw||t?.description||'');
    if(type==='INCOME_BONUS'||/ボーナス|賞与|期末勤勉|勤勉手当|BONUS/i.test(name))return'BONUS';
    if(type==='INCOME_SALARY'||/給与|俸給|SALARY/i.test(name))return'SALARY';
    if(type==='CARD_SETTLEMENT'||type==='DEBT_PRINCIPAL'||type==='DEBT_INTEREST')return'CARD';
    if(t?.is_transfer||type==='INTERNAL_TRANSFER')return'TRANSFER';
    return'OTHER';
  }
  function reconcileHistoryStatuses(st,model,anchor,now) {
    const actual=(st.cashTransactions||[]).map((t,index)=>({t,index})).filter(({t})=>t?.date&&String(t.date)<=anchor.date&&Number.isFinite(Number(t.amount)));
    const used=new Set();
    const rows=[...(model.history||[])].sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.name||'').localeCompare(String(b.name||''),'ja'));
    for(const x of rows) {
      delete x.actual_transaction_id; delete x.actual_date; delete x.actual_description; delete x.actual_amount;
      if(String(x.date)>anchor.date && String(x.date)<now) { x.status='AWAITING_IMPORT'; continue; }
      if(String(x.date)>anchor.date)continue;
      const want=Number(x.amount)||0,pk=plannedKind(x);
      let best=null;
      for(const a of actual) {
        if(used.has(a.index))continue;
        const got=Number(a.t.amount)||0,ak=actualKind(a.t);
        if(Math.sign(want)!==Math.sign(got))continue;
        const flexibleIncome=(pk==='SALARY'&&(ak==='SALARY'||ak==='BONUS'))||(pk==='BONUS'&&(ak==='BONUS'||ak==='SALARY'));
        if(!flexibleIncome&&Math.abs(want-got)>1)continue;
        const dist=dayDistance(x.date,a.t.date);
        if(dist>(flexibleIncome?10:5))continue;
        const kindPenalty=pk==='OTHER'||ak===pk?0:flexibleIncome?2:4;
        const amountPenalty=flexibleIncome?Math.min(3,Math.abs(want-got)/Math.max(1,Math.abs(want))):0;
        const score=dist+kindPenalty+amountPenalty;
        if(!best||score<best.score)best={...a,score};
      }
      if(best) {
        used.add(best.index);
        x.status='MATCHED_ACTUAL';
        x.actual_transaction_id=String(best.t.id||`cash:${best.index}`);
        x.actual_date=String(best.t.date||'');
        x.actual_description=String(best.t.description_raw||best.t.description||'銀行明細');
        x.actual_amount=Number(best.t.amount)||0;
      } else x.status='ANCHOR_ABSORBED';
    }
    model.history=rows;
    return {matched:rows.filter(x=>x.status==='MATCHED_ACTUAL').length,absorbed:rows.filter(x=>x.status==='ANCHOR_ABSORBED').length,awaiting:rows.filter(x=>x.status==='AWAITING_IMPORT').length};
  }

  function archiveSettledEvents(st,model,anchor) {
    st.eventArchiveV104=Array.isArray(st.eventArchiveV104)?st.eventArchiveV104:[];
    const archivedById=new Map(st.eventArchiveV104.map(x=>[String(x.source_event_id||x.id||''),x]));
    const historyByEvent=new Map();
    for(const x of model.history||[]){
      const id=String(x.parent_event_id||'');
      if(id)historyByEvent.set(id,x);
    }
    const keep=[];let archived=0;
    for(const e of st.events||[]){
      const id=String(e?.id||''),date=String(e?.date||''),rec=String(e?.recurring||'NONE').toUpperCase();
      const h=historyByEvent.get(id);
      const settled=h&&(h.status==='MATCHED_ACTUAL'||h.status==='ANCHOR_ABSORBED');
      if(!id||rec!=='NONE'||!date||date>anchor.date||!settled){keep.push(e);continue}
      const recRow={
        ...structuredClone(e),
        source_event_id:id,
        archivedAt:new Date().toISOString(),
        reconciliation_status:h.status,
        actual_transaction_id:h.actual_transaction_id||'',
        actual_date:h.actual_date||'',
        actual_description:h.actual_description||'',
        actual_amount:Number.isFinite(Number(h.actual_amount))?Number(h.actual_amount):null,
        anchor_date:anchor.date,
        anchor_balance:anchor.balance
      };
      const old=archivedById.get(id);
      if(old)Object.assign(old,recRow);
      else{st.eventArchiveV104.push(recRow);archivedById.set(id,recRow)}
      archived++;
    }
    if(archived)st.events=keep;
    return archived;
  }

  function repairCurrentMonthHistory(st,anchor) {
    if(anchor?.source!=='BANK_IMPORT')return false;
    st.history=Array.isArray(st.history)?st.history:[];
    const month=today().slice(0,7);
    let row=st.history.find(x=>String(x?.month||'')===month);
    const next={
      bank:currentBalanceFromState(st),
      investment:Number(st.assets?.investment)||0,
      ideco:Number(st.assets?.ideco)||0,
      other:Number(st.assets?.other)||0,
      liabilities:window.householdLiabilityTotalV246?.(st)??(Number(st.assets?.liabilities)||0)
    };
    let changed=false;
    if(!row){
      row={month,...next,autoReconciled:true,reconciledAt:new Date().toISOString()};
      st.history.push(row);
      st.history.sort((a,b)=>String(a.month||'').localeCompare(String(b.month||'')));
      return true;
    }
    for(const [k,v] of Object.entries(next))if(Number(row[k]||0)!==v){row[k]=v;changed=true}
    if(changed)row.reconciledAt=new Date().toISOString();
    return changed;
  }

  function generatedSnapshot() {
    try {
      if(typeof generated!=='function')return[];
      return (generated(HORIZON_DAYS)||[]).filter(r=>{
        const d=String(r?.date||'');
        return d>=today() && r?.amount!==null && r?.amount!=='' && Number.isFinite(Number(r?.amount));
      }).map(r=>compact(r,'FORECAST_SNAPSHOT')).slice(0,800);
    } catch { return []; }
  }

  function serializeComparable(model) {
    return JSON.stringify({
      pending:(model.pending||[]).map(x=>[x.key,x.date,x.amount,x.name,x.type,x.card,x.billing_month]),
      history:(model.history||[]).map(x=>[x.key,x.date,x.amount,x.name,x.type,x.origin,x.status,x.actual_transaction_id||'']),
      manualAnchorDate:model.manualAnchorDate||'',
      manualAnchorBalance:Number(model.manualAnchorBalance)||0,
      loadRebuildVersion:Number(model.loadRebuildVersion)||0
    });
  }

  function reconcile({persist=true,refresh=true,rebuildDerived=false}={}) {
    const st=stateNow(),model=ensureModel(st),now=today(),before=serializeComparable(model);
    const salvage=salvageCanonicalEvidence(st);
    const anchor=anchorFor(st,now);
    const importedStart=earliestImportedDate(st);
    const needsLoadMigration=!!importedStart&&Number(model.loadRebuildVersion||0)<LOAD_REBUILD_VERSION;
    const rebuild=!!rebuildDerived||!!window.__treasuryLoadedStateNeedsRebuild||needsLoadMigration;
    if(rebuild){
      // pending/history are derived state. On an external load, never trust stale
      // unverified rows inside the imported JSON. Preserve only history older than
      // the bank-statement coverage; rebuild the auditable period from canonical data.
      model.pending=[];
      if(importedStart)model.history=(model.history||[]).filter(x=>String(x?.date||'')<importedStart);
      model.loadRebuildVersion=LOAD_REBUILD_VERSION;
      model.lastLoadRebuildAt=new Date().toISOString();
      window.__treasuryLoadedStateNeedsRebuild=false;
    }
    const hist=historyMap(model);

    for(const p of model.pending||[]) {
      if(!p?.date||p.date>=now)continue;
      if(p.date<=anchor.date)continue;
      const key=String(p.key||semanticKey(p));
      if(!hist.has(key))hist.set(key,{...p,key,rolledAt:new Date().toISOString(),status:'ELAPSED_PLANNED'});
    }

    const backfillStart=importedStart ? addDaysDate(importedStart,-1) : anchor.date;
    for(const x of backfillCandidates(st,backfillStart,now)) {
      if(!hist.has(x.key))hist.set(x.key,{...x,rolledAt:new Date().toISOString(),status:'ELAPSED_PLANNED'});
    }

    model.history=[...hist.values()]
      .filter(x=>x?.date&&Number.isFinite(Number(x.amount)))
      .sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.name||'').localeCompare(String(b.name||''),'ja'))
      .slice(-1200);
    const reconciliation=reconcileHistoryStatuses(st,model,anchor,now);
    const archivedEvents=archiveSettledEvents(st,model,anchor);
    const repairedCurrentMonthHistory=repairCurrentMonthHistory(st,anchor);
    model.pending=generatedSnapshot();
    model.lastReconciledAt=new Date().toISOString();
    model.lastAnchor={...anchor};
    model.lastReconciliation={...reconciliation,archivedEvents,archivedTotal:(st.eventArchiveV104||[]).length,repairedCurrentMonthHistory,recoveredEvidence:salvage.recovered,recoverySources:salvage.sources,actualTransactions:mainBankRows(st).length,at:new Date().toISOString()};

    const after=serializeComparable(model),changed=before!==after||archivedEvents>0||repairedCurrentMonthHistory||salvage.changed;
    if(changed&&persist&&typeof window.replaceTreasuryState==='function') {
      internalWrite=true;
      try {
        window.treasuryRecoverySnapshot?.('銀行実績と過去予定の照合直前');
        window.replaceTreasuryState(st);
        window.setTreasurySaveStatus?.(salvage.recovered>0?`整合修復済み · 原記録 ${salvage.recovered}件復旧・同期中`:'銀行実績と過去予定を照合済み・同期中');
        window.cloudSyncOnLocalSave?.();
      } finally { internalWrite=false; }
    }
    if(refresh)refreshUi();
    return {changed,anchor,current:currentBalanceFromState(st,now),planningStart:planningStartBalanceFromState(st,now),reconciliation,archivedEvents,repairedCurrentMonthHistory,salvage,history:model.history,pending:model.pending};
  }

  // Unverified payroll belongs ONLY to the projected balance. Rebuild it
  // from the current salary schedule, not from potentially stale pending/history.
  // A dated bank/manual balance already covers movements through that date.
  function balanceAnchorDate(st,now=today()){
    const imported=latestImportedAnchor(st);
    const manualDate=String(st.settings?.cashAsOf||'').slice(0,10);
    const valid=/^\d{4}-\d{2}-\d{2}$/.test(manualDate)&&Number.isFinite(Date.parse(manualDate));
    return valid&&(!imported||manualDate>=imported.date)?manualDate:(imported?.date||now);
  }
  function elapsedSalaryRows(st,now=today(),anchorDate=balanceAnchorDate(st,now)){
    if(anchorDate>=now)return[];
    return salaryOccurrences(st,anchorDate,now).filter(x=>{
      // Early payroll already present in the anchor must not be added again.
      const paid=mainBankRows(st).some(({t})=>String(t.date)<=anchorDate&&
        String(t.date).slice(0,7)===x.date.slice(0,7)&&
        actualKind(t)==='SALARY'&&Number(t.amount)>=Number(x.amount)*0.5&&
        dayDistance(t.date,x.date)<=7);
      return !paid;
    }).map(x=>({...x,status:'AWAITING_IMPORT'}));
  }
  function activeElapsed(st,now=today()) {
    const model=ensureModel(st),anchor=anchorFor(st,now);
    const rows=(model.history||[]).filter(x=>x.date>balanceAnchorDate(st,now)&&x.date<now&&Number.isFinite(Number(x.amount))&&
      !(Number(x.amount)>0&&plannedKind(x)==='SALARY'));
    return {anchor,rows:[...rows,...elapsedSalaryRows(st,now)]};
  }
  function currentBalanceFromState(st,now=today()) {
    const raw=st?.settings?.cash;
    if(raw!==null&&raw!==''&&Number.isFinite(Number(raw)))return Number(raw);
    return anchorFor(st,now).balance;
  }
  function planningStartBalanceFromState(st,now=today()) {
    // A dated balance is a snapshot, not a perpetually current balance.
    // Carry forward unverified planned movements strictly before today. Today's events remain in the future-event stream.
    const base=currentBalanceFromState(st,now);
    const anchorDate=balanceAnchorDate(st,now);
    if(anchorDate>=now)return base;
    const model=ensureModel(st);
    // A new calendar day can arrive before reconcile() has moved yesterday's
    // pending rows into history (or a remote restore can reload old pending).
    // Include both: otherwise due card estimates simply disappear at midnight.
    const historical=[...(model.history||[]),...(model.pending||[])]
      .filter(x=>!cardEstimateReplacedByStatement(st,x))
      .filter((x,i,all)=>all.findIndex(y=>String(y.key||semanticKey(y))===String(x.key||semanticKey(x)))===i);
    for(const x of backfillCandidates(st,anchorDate,now)){
      // The current card cycle is authoritative if a previously stored amount
      // was edited: never count old and new estimates for the same card/date.
      if(String(x.type||'')==='CARD_ESTIMATE'){
        const old=historical.findIndex(y=>String(y.type||'')==='CARD_ESTIMATE'&&
          String(y.date||'')===x.date&&norm(y.card)===norm(x.card));
        if(old>=0){historical[old]=x;continue;}
      }
      if(!historical.some(y=>String(y.key||semanticKey(y))===x.key))historical.push(x);
    }
    const elapsed=historical.filter(x=>
      String(x.date||'')>anchorDate && String(x.date||'')<now &&
      Number.isFinite(Number(x.amount)) &&
      // Salary is rebuilt exactly once from the schedule below, not from
      // historical snapshots that may contain different estimated amounts.
      !(Number(x.amount)>0&&plannedKind(x)==='SALARY') &&
      x.status!=='MATCHED_ACTUAL' && x.status!=='ANCHOR_ABSORBED' && x.status!=='ABSORBED_IN_BALANCE'
    );
    return base+elapsed.reduce((sum,x)=>sum+Number(x.amount),0)+
      elapsedSalaryRows(st,now,anchorDate).reduce((sum,x)=>sum+Number(x.amount),0);
  }
  function currentBalance(){return currentBalanceFromState(stateNow(),today());}
  function planningStartBalance(){return planningStartBalanceFromState(stateNow(),today());}

  const previousForecast = typeof forecast==='function' ? forecast : null;
  if(previousForecast&&!window.__cashflowForecastReconciliationV102) {
    window.__cashflowForecastReconciliationV102=true;
    forecast=function forecastReconciliationV102(days=90) {
      const st=stateNow(),f=previousForecast(days)||{rows:[],low:0,lowDate:today(),endBalance:0};
      const actual=currentBalanceFromState(st,today()),desired=planningStartBalanceFromState(st,today()),base=Number(st.settings?.cash)||0,delta=desired-base;
      const elapsed=activeElapsed(st,today()).rows.reduce((a,x)=>a+Number(x.amount||0),0);
      const extra={actualBalanceV102:actual,actualBalanceAsOfV102:String(st.settings?.cashAsOf||today()),planningStartBalanceV102:desired,unverifiedElapsedImpactV102:desired-actual,unverifiedElapsedReferenceV105:elapsed,unverifiedSalaryImpactV224:elapsedSalaryRows(st,today()).reduce((sum,x)=>sum+Number(x.amount),0)};
      if(!delta)return {...f,...extra,rollforwardStartBalanceV101:desired,rollforwardDeltaV101:0};
      const rows=(f.rows||[]).map(r=>({...r,balance:Number.isFinite(Number(r.balance))?Number(r.balance)+delta:r.balance}));
      const out={...f,...extra,rows,low:Number(f.low||0)+delta,endBalance:Number(f.endBalance||0)+delta,rollforwardStartBalanceV101:desired,rollforwardDeltaV101:delta};
      if(Number.isFinite(Number(f.safeBaseLow)))out.safeBaseLow=Number(f.safeBaseLow)+delta;
      const safety=Number.isFinite(Number(f.safetyFloor))?Number(f.safetyFloor):Math.max(0,Number(st.settings?.reserve)||0);
      const reserved=Number.isFinite(Number(f.reservedSpecial))?Number(f.reservedSpecial):Math.max(0,Number(st.settings?.reservedSpecial)||0);
      const liab=Math.max(0,Number(f.shortTermLiabilities)||0);
      const safeBase=Number.isFinite(Number(out.safeBaseLow))?Number(out.safeBaseLow):Number(out.low)||0;
      out.safeToSpend=Math.max(0,safeBase-safety-reserved-liab);
      return out;
    };
  }

  function ensureUi() {
    const grid=document.querySelector('#cashflow .grid');if(!grid)return null;
    const legacy=$('cashflowRolloverCardV101');if(legacy)legacy.remove();
    let card=$('cashflowReconciliationCardV102');
    if(card)return card;
    card=document.createElement('div');card.id='cashflowReconciliationCardV102';card.className='card full';
    card.innerHTML='<div class="title">実績・予定の照合 <span class="tag">v105</span></div><div class="controls" style="margin-bottom:8px"><button type="button" class="btn secondary" id="reconcileNowV104">整合修復を実行</button></div><div id="cashflowReconciliationSummaryV102"></div><details style="margin-top:8px"><summary class="tiny">過去予定の照合結果を表示</summary><div id="cashflowReconciliationRowsV102" style="margin-top:8px"></div></details>';
    card.querySelector('#reconcileNowV104').onclick=()=>{
      window.__treasuryLoadedStateNeedsRebuild=true;
      const r=reconcile({persist:true,refresh:true,rebuildDerived:true});
      const recovered=Number(r.salvage?.recovered)||0,archived=Number(r.archivedEvents)||0;
      window.setTreasurySaveStatus?.(`整合修復済み · 原記録 ${recovered}件復旧 · 過去イベント ${archived}件整理`);
    };
    const mobile=$('mobileCashflowV60');
    if(mobile&&mobile.parentElement===grid)mobile.after(card);else grid.prepend(card);
    return card;
  }

  function refreshUi() {
    const st=stateNow(),now=today(),model=ensureModel(st),{anchor,rows}=activeElapsed(st,now);
    const actual=currentBalanceFromState(st,now),delta=rows.reduce((a,x)=>a+Number(x.amount||0),0),planning=planningStartBalanceFromState(st,now);
    const rec=model.lastReconciliation||{matched:0,absorbed:0,awaiting:rows.length,actualTransactions:mainBankRows(st).length};
    const imported=latestImportedAnchor(st);
    const card=ensureUi(),summary=$('cashflowReconciliationSummaryV102'),host=$('cashflowReconciliationRowsV102');
    if(card&&summary)summary.innerHTML=`<div class="row"><div><b>記録残高（確定・手動）</b><div class="tiny">${esc(String(st.settings?.cashAsOf||now))} · 記録された残高（予測開始額とは異なる場合があります）</div></div><b class="amt">${yen(actual)}</b></div>${imported?`<div class="row"><div><span>銀行CSV最終確認</span><div class="tiny">${esc(imported.date)} · ${esc(imported.label)}</div></div><b class="amt">${yen(imported.balance)}</b></div>`:''}<div class="row"><span>CSV以降の未照合予定（参考）</span><b class="amt ${delta<0?'bad':delta>0?'good':''}">${delta>0?'+':''}${yen(delta)}</b></div><div class="row"><span>推定残高（本日開始時点）</span><b class="amt">${yen(planning)}</b></div><div class="tiny" style="margin-top:6px">将来予測は残高基準日から今日までの未照合予定を繰り越して開始します。給与も未確認の予定として予測にのみ繰り越します。銀行CSV等で残高を更新すると、基準日以前の予定は再計上しません。</div><div class="tiny" style="margin-top:6px">照合: 実績一致 ${Number(rec.matched)||0}件 · 残高に包含 ${Number(rec.absorbed)||0}件 · 未照合 ${Number(rec.awaiting)||0}件 · 照合済み履歴 ${Number(rec.archivedTotal)||0}件 · 復旧原記録 ${Number(rec.recoveredEvidence)||0}件 · 銀行実績 ${Number(rec.actualTransactions)||0}件</div>`;
    if(host){
      const recent=[...(model.history||[])].filter(x=>x.date<now).slice(-40).reverse();
      host.innerHTML=recent.length?recent.map(x=>{
        const status=x.status==='MATCHED_ACTUAL'?`実績一致 ${esc(x.actual_date||'')} · ${esc(x.actual_description||'銀行明細')}`:x.status==='AWAITING_IMPORT'?'未照合 · 次回CSV待ち（実残高には未反映）':'最新実績残高に包含 · 個別明細は未一致';
        return `<div class="row"><div><b>${esc(x.name||'予定')}</b><div class="tiny">${esc(x.date)} · ${status}</div></div><b class="amt ${Number(x.amount)<0?'bad':'good'}">${Number(x.amount)>0?'+':''}${yen(x.amount)}</b></div>`;
      }).join(''):'<div class="muted">まだ照合対象の過去予定はありません。</div>';
    }
    if($('dashboard')?.classList?.contains('active')){
      if(typeof window.updateBankBalanceKpiV237==='function')window.updateBankBalanceKpiV237(actual,planning,balanceAnchorDate(st,now),now);
      else {const kpi=$('kpiCash');if(kpi)kpi.textContent=yen(actual);}
    }
  }

  function schedule(ms=120,{rebuildDerived=false}={}){
    if(rebuildDerived)rebuildPending=true;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      const rebuild=rebuildPending||!!window.__treasuryLoadedStateNeedsRebuild;
      rebuildPending=false;
      reconcile({persist:true,refresh:true,rebuildDerived:rebuild});
    },ms);
  }

  const previousReplace=window.replaceTreasuryState;
  if(typeof previousReplace==='function'&&!window.__cashflowReconciliationReplaceV102){
    window.__cashflowReconciliationReplaceV102=true;
    window.replaceTreasuryState=function(next){
      const externalLoad=!!window.__treasuryApplyingRemote||!!window.__treasuryRecoveryRestoring||!!window.__treasuryImportingBackup;
      if(externalLoad)window.__treasuryLoadedStateNeedsRebuild=true;
      const result=previousReplace(next);
      // Base replace returns false for a semantic no-op. Do not turn that no-op
      // into another bank repair + reconciliation cycle.
      if(result===false)return false;
      if(!internalWrite){
        try{window.repairTreasuryBankBalances?.()}catch{}
        schedule(externalLoad?0:120,{rebuildDerived:externalLoad});
      }
      return result;
    };
  }

  document.addEventListener('click',e=>{if(e.target.closest?.('[data-page="cashflow"],[data-page="dashboard"]'))schedule(40)},false);
  window.addEventListener('treasury:pagechange',()=>schedule(60));
  window.addEventListener('pageshow',()=>schedule(80));
  window.addEventListener('focus',()=>schedule(100));

  window.householdCashflowReconciliationV102={
    reconcile,
    currentBalance,
    currentBalanceFromState,
    planningStartBalance,
    planningStartBalanceFromState,
    latestImportedAnchor,
    earliestImportedDate,
    anchorFor,
    activeElapsed,
    elapsedSalaryRows,
    backfillCandidates,
    reconcileHistoryStatuses,
    generatedSnapshot,
    semanticKey,
    salvageCanonicalEvidence,
    archiveSettledEvents,
    repairCurrentMonthHistory,
    refreshUi,
    reconcileLoadedState:()=>{window.__treasuryLoadedStateNeedsRebuild=true;return reconcile({persist:true,refresh:true,rebuildDerived:true})}
  };

  setTimeout(()=>reconcile({persist:true,refresh:true,rebuildDerived:!!window.__treasuryLoadedStateNeedsRebuild}),0);
})();