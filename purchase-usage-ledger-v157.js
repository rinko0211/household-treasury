(() => {
'use strict';
if(window.householdUsageLedgerV157)return;
const n=v=>Number.isFinite(Number(v))?Number(v):0;
const iso=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):'';
const normalized=v=>String(v||'').normalize('NFKC').replace(/[\s　()（）._\-／/・]/g,'').toUpperCase();
const fullAmount=r=>Math.abs(n(r.purchase_total??r.original_amount??r.amount));
const paidOnce=r=>r.count_in_spending!==false&&r.deleted!==true&&!r.deleted_at&&r.absorbed!==true&&r.manually_deleted_v192!==true&&r.reference_only_v200!==true&&!['ABSORBED_DUPLICATE','RECLASSIFIED_CARD_PAYMENT','RECLASSIFIED_CASH_PAYMENT'].includes(String(r.reconciliation_status||'').toUpperCase())&&!r.is_refinanced&&!r.is_refinance_adjustment;
const expense=r=>!r.economic_type||String(r.economic_type).toUpperCase()==='EXPENSE';
const cardSig=r=>[
  normalized(r.card),normalized(r.pdf_card_identity||''),r.purchase_date,r.billing_month,
  normalized(r.merchant_raw||r.merchant_normalized),fullAmount(r),r.occurrence_index||1,
  r.installment_number||0,r.source_original_id||''
].join('|');
function period(st,month,basis){
 const ledger=window.treasuryLedgerV145;
 if(!ledger)throw Error('家計台帳を読み込めません');
 const p=ledger.period(st,month,basis);
 if(basis!=='payday')return {...p,auditCycle:null};
 const audits=(st.auditMigrations||[]).filter(m=>
   iso(m.period_start)&&iso(m.period_end)&&m.period_start.slice(0,7)===month);
 if(!audits.length)return {...p,auditCycle:null};
 const audit=audits[audits.length-1];
 return {...p,start:audit.period_start,end:audit.period_end,
   auditCycle:'cycle:'+audit.period_start+':'+audit.period_end};
}
function belongs(r,dateField,p){
 const date=iso(r?.[dateField]);
 if(p.basis==='calendar')return !!date&&date>=p.start&&date<=p.end;
 const tagged=String(r?.audit_cycle||'');
 const pair=iso(r?.cycle_start)&&iso(r?.cycle_end)?
   'cycle:'+r.cycle_start+':'+r.cycle_end:'';
 if(tagged||pair){
   const explicit=tagged||pair;
   if(p.auditCycle)return explicit===p.auditCycle;
   // An expense booked provisionally on a new payday can belong to the
   // previous audited cycle, not both; do not re-add it in the next cycle.
   if(date&&date>=p.start&&date<=p.end)return false;
 }
 if(p.auditCycle&&r?.provisional_attribution&&r?.provisional_date===p.end)return true;
 return !!date&&date>=p.start&&date<=p.end;
}
function bankKind(r){
 const type=String(r.cashflow_type||'').toUpperCase(),eco=String(r.economic_type||'').toUpperCase();
 const label=normalized(r.description_raw||r.description);
 if(type.includes('CASH_WITHDRAWAL')||type.includes('ATM_WITHDRAWAL')||
   /カード出金|ATM出金|ATM引出/.test(String(r.description_raw||'')))return 'transfer';
 if(type==='CARD_SETTLEMENT'||type==='CARD_PAYMENT'||/ニコス|ラクテンカード|JCB/.test(label)&&n(r.amount)<0)return 'cardSettlement';
 if(type==='INVESTMENT_CONTRIBUTION'||eco==='INVESTMENT')return 'investment';
 if(type==='DEBT_PRINCIPAL'||type==='DEBT_PAYMENT'||eco==='DEBT_PRINCIPAL')return 'debt';
 if(r.is_transfer===true||eco==='TRANSFER'||type.includes('TRANSFER'))return 'transfer';
 if(n(r.amount)>0&&eco==='INCOME')return 'income';
 if(n(r.amount)<0&&eco==='EXPENSE')return 'expense';
 return 'unclassified';
}
// Latest previously confirmed recipient can safely identify an imported UNKNOWN
// loan/transfer. Bank records remain unchanged; only the view is reclassified.
function recipientKey(r){
 const label=String(r?.description_raw||'');
 const head=label.split(/（依頼人名|（管理番号|管理番号[:：]/)[0];
 if(!/銀行|信用金庫|ゆうちょ/.test(head)||!/普通預金|当座預金/.test(head))return '';
 return normalized(head);
}
// A per-calculation history index, not a persisted or global cache.
// Account equality and recipient normalization are identical to the original
// filter. Sorting stays stable for transactions on the same date.
function buildBankHistoryIndex(st){
 const accounts=new Map();
 for(const row of st?.cashTransactions||[]){
   const key=recipientKey(row);
   if(!key)continue;
   let groups=accounts.get(row.account);
   if(!groups){groups=new Map();accounts.set(row.account,groups)}
   let matches=groups.get(key);
   if(!matches){matches=[];groups.set(key,matches)}
   matches.push({row,date:String(row.date||'')});
 }
 for(const groups of accounts.values())for(const matches of groups.values()){
   matches.sort((a,b)=>String(b.row.date).localeCompare(String(a.row.date)));
   matches.isoDates=matches.every(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date));
 }
 return {
   confirmed(target,key){
     return accounts.get(target.account)?.get(key)?.find(x=>x.row!==target&&x.date<String(target.date||'')&&bankKind(x.row)==='debt')?.row||null;
   },
   previous(target,key){
     // Map uses SameValueZero; the original === comparison rejects NaN.
     if(Number.isNaN(target.account))return null;
     const matches=accounts.get(target.account)?.get(key);
     if(!matches?.length)return null;
     const date=String(target.date||'');
     // ISO YYYY-MM-DD sorts identically under lexical and locale order.
     // For legacy malformed dates, preserve the original linear predicate.
     const isoOnly=/^\d{4}-\d{2}-\d{2}$/.test(date)&&matches.isoDates;
     if(!isoOnly)return matches.find(x=>x.row!==target&&x.date<date)?.row||null;
     let low=0,high=matches.length;
     while(low<high){
       const mid=(low+high)>>1;
       if(matches[mid].date>=date)low=mid+1;
       else high=mid;
     }
     return matches[low]?.row||null;
   }
 };
}
// Only confirmed loan recipients + active matching master schedules can
// explain a changed seasonal repayment. Never infer from amount/date alone.
function seasonalLoan(r,st,history){
 const day=iso(r.date),key=recipientKey(r),amt=Math.abs(n(r.amount));
 if(!day||!key||!amt)return null;
 const nat=window.householdExpenseNatureV152;
 const masters=(st.masters?.fixedExpenses||[]).filter(m=>m.active!==false&&m.forecastEnabled!==false&&
   (String(m.economic_type||'').toUpperCase()==='DEBT_PRINCIPAL'||String(m.expense_scope||'').toUpperCase()==='DEBT'));
 if(!masters.length||!nat?.masterKey)return null;
 const prior=history.confirmed(r,key);
 if(!prior)return null;
 const regular=masters.filter(m=>['LOAN_PRADO','LOAN_LAPIN'].includes(nat.masterKey(m))&&
   String(m.cadence||'MONTHLY').toUpperCase()==='MONTHLY'&&n(m.amount)===Math.abs(n(prior.amount)));
 if(regular.length!==1||amt<=n(regular[0].amount))return null;
 const car=nat.masterKey(regular[0]).slice(5);
 const ym=day.slice(0,7),month=Number(ym.slice(5)),d=Number(day.slice(8));
 const candidates=masters.filter(m=>{
   const k=nat.masterKey(m),mode=String(m.cadence||'').toUpperCase();
   const months=mode==='SEMI_FIXED'?(m.activeMonths||m.months||[]):mode==='ANNUAL'?[m.dueMonth||m.paymentMonth||m.annualMonth]:[];
   return (k===car+'_SUMMER'||k===car+'_WINTER')&&months.map(Number).includes(month)&&
     Math.abs(d-n(m.dueDay||m.paymentDay||m.day||1))<=5&&n(m.amount)>0&&
     Math.abs(amt-n(m.amount))<=n(m.amount)*0.25;
 });
 return candidates.length===1?candidates[0]:null;
}
function bankKindWithHistory(r,st,indexProvider){
 const given=bankKind(r);
 if(given!=='expense'||String(r.cashflow_type||'').toUpperCase()!=='UNKNOWN')return given;
 // Explicit owner classification takes precedence over recipient history.
 if(r.semantic_manual_override===true)return given;
 const fingerprint=recipientKey(r);
 if(!fingerprint||!st?.cashTransactions)return given;
 // Public call remains compatible with the previous exact search. The hot
 // monthly paths supply a lazily constructed index on first eligible lookup.
 const previous=indexProvider?
   indexProvider().previous(r,fingerprint):
   st.cashTransactions.filter(x=>
     x!==r&&String(x.date||'')<String(r.date||'')&&
     x.account===r.account&&recipientKey(x)===fingerprint)
     .sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0];
 if(!previous)return given;
 const prevKind=bankKind(previous);
 if(prevKind==='transfer')return 'transfer';
 if(prevKind==='debt'&&Number(previous.amount)===Number(r.amount))return 'debt';
 if(seasonalLoan(r,st,indexProvider?indexProvider():buildBankHistoryIndex(st)))return 'debt';
 return given;
}
function bankClassifier(st){
 let historyIndex=null;
 const history=()=>historyIndex||(historyIndex=buildBankHistoryIndex(st));
 const classify=r=>bankKindWithHistory(r,st,history);
 classify.seasonal=r=>seasonalLoan(r,st,history());
 return classify;
}
function assignedPersonal(r){
 return String(r.expense_bucket_v193||'').toUpperCase()==='PERSONAL'&&
   ['wife','self'].includes(String(r.personal_owner_v193||'').toLowerCase());
}
function isReview(r,classification){
 // Personal allocation is a final budget classification, independent of
 // fixed/variable nature. Preserve genuine prepaid ambiguity.
 if(assignedPersonal(r))return r.potential_prepaid_topup===true;
 const status=String(r.review_status||'').toUpperCase();
 return ['NEEDS_REVIEW','PENDING','OPEN','UNREVIEWED','REVIEW_REQUIRED'].includes(status)||
   classification==='REVIEW'||r.potential_prepaid_topup===true;
}
// Bonus accounting has its own explicit period identity. November and
// December are shared eligibility months, never shared accounting rows.
function bonusRange(key){
 const m=String(key||'').match(/^(\d{4})-(WINTER|SPRING)$/);
 if(!m)return null;
 const y=Number(m[1]),winter=m[2]==='WINTER';
 return {key:m[0],year:y,season:m[2],start:winter?y+'-11-01':y+'-06-01',end:winter?(y+1)+'-05-31':y+'-12-31'};
}
function bonusKey(date,season){
 const d=iso(date);if(!d)return '';
 const y=Number(d.slice(0,4)),m=Number(d.slice(5,7));
 const chosen=season|| (m>=6&&m<=10?'SPRING':'WINTER');
 const k=(chosen==='WINTER'&&m<=5?y-1:y)+'-'+chosen;
 const range=bonusRange(k);return range&&d>=range.start&&d<=range.end?k:'';
}
function assignedBonus(r,date,automatic=false){
 const explicit=String(r?.bonus_period_v241||'');
 if(explicit==='NONE')return '';
 if(explicit){const q=bonusRange(explicit);return q&&date>=q.start&&date<=q.end?explicit:''}
 // Legacy ordinary SPECIAL is not a bonus. Only confirmed seasonal debt
 // (or a debt explicitly labelled bonus) is automatically assigned.
 return automatic?bonusKey(date):'';
}
function bonusForRecord(st,r,date,kind){
 if(kind!=='cash'||r.bonus_period_v241)return assignedBonus(r,date);
 const classifier=bankClassifier(st);
 return assignedBonus(r,date,classifier(r)==='debt'&&
  (!!classifier.seasonal(r)||/賞与|ボーナス|BONUS/i.test(r.description_raw||r.description||'')));
}
function calculate(st,month,basis='payday',range=null){
 const p=range?{month,basis:'calendar',start:range.start,end:range.end,auditCycle:null}:period(st,month,basis),classifyBank=bankClassifier(st);
 const rows=[],seenBank=new Set(),seenCash=new Set(),seenPurchase=new Set(),flags=[],bankExpenses=[];
 const subtotals={cashExpenses:0,purchaseEvents:0,directBank:0,ordinary:0,special:0,
   normalFixed:0,normalVariable:0,normalUndetermined:0,
   debt:0,ideco:0,investment:0,income:0,bonusIncome:0,unresolvedBankFee:0};
 const byKind={cash:[],purchase:[],bank:[],debt:[],ideco:[],investment:[],income:[]};
 // Ephemeral lookups: preserve original strict date equality and merchant
 // normalization without persisting new state or changing source records.
 let pendingCardIndex=null;
 const typedKey=(date,amount,label)=>JSON.stringify([typeof date,date,amount,normalized(label)]);
 const reconciledByCard=cash=>{
   if(!pendingCardIndex){
     pendingCardIndex=new Set();
     for(const card of st.purchaseEvents||[]){
       if(!paidOnce(card)||!expense(card))continue;
       pendingCardIndex.add(typedKey(card.purchase_date,fullAmount(card),
         card.merchant_raw||card.merchant_normalized||''));
     }
   }
   return pendingCardIndex.has(typedKey(cash.date,fullAmount(cash),
     cash.description||cash.name||''));
 };
 const cashSpendingIndex=new Set();
 const add=(kind,row)=>{
   rows.push(row);byKind[kind]?.push(row);
 };
 const classify=(r,kind)=>{
   const sem=window.householdSemanticV47,nat=window.householdExpenseNatureV152;
   const cat=sem?.normalizeCategoryValue?.(r.category)||sem?.inferCategory?.(
     r.description||r.description_raw||r.merchant_raw,r.category)||'OTHER';
   const sub=sem?.inferSubcategory?.(cat,r.description||r.description_raw||r.merchant_raw,r.subcategory)||'OTHER';
   return nat?.classify?.({source:r,kind,label:r.description||r.description_raw||r.merchant_raw,
     category:cat,subcategory:sub,semantic:sem})?.nature||'REVIEW';
 };
 const addExpense=(source,kind,i,date,label,amount,payment)=>{
   const nature=classify(source,kind);
   const bonusPeriod=assignedBonus(source,date);
   const special=!!bonusPeriod||String(source.spending_class||source.expense_scope||source.ordinary_or_special||'').toUpperCase()==='SPECIAL'||
      (!source.spending_class&&!source.expense_scope&&nature==='SPECIAL');
   // Spending purpose (NORMAL / SPECIAL) and cost behavior (FIXED /
   // VARIABLE / REVIEW) are independent. Preserve approved past totals:
   // a NORMAL source transaction with a conflicting SPECIAL subcategory
   // remains NORMAL, but its fixed-variable nature is left undetermined.
   const costBucket=special?'SPECIAL':nature==='FIXED'?'FIXED':
      nature==='VARIABLE'?'VARIABLE':'UNDETERMINED';
   const conflictingRule=!special&&nature==='SPECIAL';
   const row={kind,identity:kind+':'+i,date:date||'',label,amount,source:payment,
      costNature:nature,costBucket,spendingClass:special?'SPECIAL':'NORMAL',bonusPeriod,
      needsReview:isReview(source,nature)||(conflictingRule&&!assignedPersonal(source)),status:'confirmed',
      provisional:!date||source.provisional_attribution===true||source.no_source_date===true};
   add(kind,row);
   subtotals[special?'special':'ordinary']+=amount;
   if(!special)subtotals[costBucket==='FIXED'?'normalFixed':
      costBucket==='VARIABLE'?'normalVariable':'normalUndetermined']+=amount;
   if(row.needsReview)flags.push(row);
 };
 for(const [i,r] of (st.cashExpenses||[]).entries()){
   if(!belongs(r,'date',p)||!paidOnce(r)||!expense(r))continue;
   // A chat-reported transaction can be reconciled to a later imported
   // card purchase. The imported source becomes canonical, not an addition.
   if(r.manual_reconciliation_pending===true&&reconciledByCard(r))continue;
   const amount=fullAmount(r);if(!amount)continue;
   const key=String(r.id||[r.date,r.description,amount,r.source_file].join('|'));
   if(seenCash.has(key))continue;seenCash.add(key);
   const date=iso(r.date);
   const label=String(r.description||r.name||'現金・商品券等');
   addExpense(r,'cash',i,date,label,amount,String(r.payment_method||'現金・商品券等'));
   cashSpendingIndex.add(typedKey(date,amount,label));
   subtotals.cashExpenses+=amount;
 }
 for(const [i,r] of (st.purchaseEvents||[]).entries()){
   if(!belongs(r,'purchase_date',p)||!paidOnce(r)||!expense(r))continue;
   const amount=fullAmount(r);if(!amount)continue;
   const key=cardSig(r);
   if(seenPurchase.has(key))continue;seenPurchase.add(key);
   addExpense(r,'purchase',i,iso(r.purchase_date),
      String(r.merchant_raw||r.merchant_normalized||'カード購入'),amount,String(r.card||'カード')+'利用');
   subtotals.purchaseEvents+=amount;
 }
 for(const [i,r] of (st.cashTransactions||[]).entries()){
   if(!belongs(r,'date',p)||!n(r.amount))continue;
   const amount=n(r.amount),date=iso(r.date),label=String(r.description_raw||r.description||'銀行明細');
   const key=[r.source,r.account,date,amount,normalized(label),r.balance_after??''].join('|');
   if(seenBank.has(key))continue;seenBank.add(key);
   const kind=classifyBank(r);
   if(amount>0){
     if(kind==='income'){
       // The payroll deposit on the audited period's closing payday belongs
       // to the NEXT cycle. A same-day non-salary refund may still belong here.
       const incomeKind=window.treasuryLedgerV145?.incomeKind?.(r,st)||(String(r.cashflow_type||'').toUpperCase()==='INCOME_SALARY'?'salary':'income');
       const isSalary=incomeKind==='salary';
       if(p.auditCycle&&date===p.end&&isSalary)continue;
       subtotals.income+=amount;
       if(incomeKind==='bonus')subtotals.bonusIncome+=amount;
       add('income',{kind:'income',incomeKind,bonusPeriod:incomeKind==='bonus'?bonusKey(date):'',identity:'bank:'+i,date,label,amount,source:'銀行入金',status:'confirmed'});
     }
     continue;
   }
   if(kind==='cardSettlement'||kind==='transfer'||kind==='unclassified')continue;
   if(kind==='debt'){
     subtotals.debt+=-amount;
     const seasonal=classifyBank.seasonal(r);
     const bonusPeriod=assignedBonus(r,date,!!seasonal||/賞与|ボーナス|BONUS/i.test(label));
     add('debt',{kind:'debt',identity:'bank:'+i,date,label:seasonal?String(seasonal.name)+'（銀行実績）':label,amount:-amount,source:'銀行・ローン',status:'confirmed',
        spendingClass:seasonal||String(r.spending_class||r.expense_scope||r.ordinary_or_special||'').toUpperCase()==='SPECIAL'||/賞与|ボーナス|BONUS/i.test(label)?'SPECIAL':'NORMAL',seasonalMasterId:seasonal?.id||null,bonusPeriod});
     continue;
   }
   if(kind==='investment'){
     const idc=/IDECO|イデコ|コクミンネンキンキキン|国民年金基金/.test(normalized(label));
     const key=idc?'ideco':'investment';
     subtotals[key]+=-amount;
     add(key,{kind:key,identity:'bank:'+i,date,label,amount:-amount,source:'投資拠出',status:'confirmed'});
     continue;
   }
   if(kind!=='expense')continue;
   const duplicate=cashSpendingIndex.has(typedKey(date,-amount,label));
   if(duplicate)continue;
   // Retain a genuine bank fee in records but expose the explicitly disputed
   // amount separately, rather than making a silently adjusted total.
   const disputed=Math.max(0,Math.min(-amount,n(r.reconciliation_disputed_difference)));
   subtotals.unresolvedBankFee+=disputed;
   const accepted=-amount-disputed;
   if(accepted){
     addExpense(r,'bank',i,date,label,accepted,'銀行直接支出');
     subtotals.directBank+=accepted;
   }
   if(disputed)bankExpenses.push({date,label,amount:disputed,identity:'bank:'+i});
 }
 const consumption=subtotals.ordinary+subtotals.special;
 const funds=consumption+subtotals.debt+subtotals.ideco+subtotals.investment;
 return {
   ...p,month,basis,rows,byKind,flags,bankExpenses,subtotals,
   ordinary:subtotals.ordinary,special:subtotals.special,
   normalFixed:subtotals.normalFixed,normalVariable:subtotals.normalVariable,
   normalUndetermined:subtotals.normalUndetermined,consumption,
   debt:subtotals.debt,ideco:subtotals.ideco,investment:subtotals.investment,
   income:subtotals.income,bonusIncome:subtotals.bonusIncome,ordinaryIncome:subtotals.income-subtotals.bonusIncome,funds,net:subtotals.income-funds,
   reviewCount:flags.length,unresolvedBankFee:subtotals.unresolvedBankFee,
   // Current cashflow is deliberately a separate accounting lens.
   usageRows:rows.filter(r=>!['income'].includes(r.kind))
 };
}
function bankFlow(st,month,basis='payday'){
 const p=period(st,month,basis),seen=new Set(),buckets=new Map(),classifyBank=bankClassifier(st);
 const labels={
  cardSettlement:'カード精算（銀行残高管理のみ）',
  transfer:'ATM出金・口座間振替',
  debt:'ローン返済',
  investment:'投資・iDeCo等',
  expense:'口座直接支出',
  unclassified:'銀行引落（要点検）'
 };
 for(const [i,r] of (st.cashTransactions||[]).entries()){
  // Bank-account flow always uses the POSTED BANK DATE, never provisional
  // spending dates or purchase events. The audited previous-cycle closing
  // payroll is an income of the following period only.
  const date=iso(r.date),amount=n(r.amount);
  if(!date||date<p.start||date>p.end||!amount)continue;
  if(amount>=0)continue;
  const sig=[r.source,r.account,date,amount,
    normalized(r.description_raw),r.balance_after??''].join('|');
  if(seen.has(sig))continue;seen.add(sig);
  const kind=classifyBank(r);
  if(!buckets.has(kind))buckets.set(kind,{id:kind,label:labels[kind],items:[],amount:0});
  const x=buckets.get(kind);
  x.items.push({identity:'bank:'+i,kind,date,label:r.description_raw||'銀行引落',
     amount:Math.abs(amount),source:'銀行口座',status:'confirmed'});
  x.amount+=Math.abs(amount);
 }
 const list=Object.values(labels).length;
 const groups=Object.keys(labels).map(k=>buckets.get(k)).filter(Boolean);
 return {...p,buckets:groups,total:groups.reduce((a,x)=>a+x.amount,0)};
}
window.householdUsageLedgerV157={period,belongs,bankKind,bankKindWithHistory,calculate,bankFlow,bonusRange,bonusKey,assignedBonus,bonusForRecord};
})();