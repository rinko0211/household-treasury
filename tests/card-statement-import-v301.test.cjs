'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {parseCsvV73}=require('../csv-parser-v73.js');

const header='format,card_id,holder,purchase_date,merchant,amount,payment_method,billing_month,due_date,status,line_id,source,transaction_type,bill_total,billing_month_status';
const card={id:'card-test',name:'Test Card',settlementDay:10,closingDay:15,baseline:1200};
const other={id:'other',name:'Other Card',settlementDay:10,closingDay:15,baseline:0};
const csv=(...items)=>[header,...items.map((x,i)=>[
  'treasury-card-v1',x.card || card.id,x.holder || '',x.date || '2026-12-08',x.merchant || 'Example Bakery',
  x.amount || 1000,x.method || '1回払い',x.month || '2027-01',x.due || '',x.status || 'pending',
  x.line ?? 'row-'+i,'test statement',x.type || 'purchase',x.bill || '',x.monthStatus || 'verified'
].join(','))].join('\r\n');
const initial=()=>({purchaseEvents:[],cashExpenses:[],cashTransactions:[],cardSettlements:[],imports:[],settings:{cash:23000},
  assets:{bank:23000,investment:19000},assetSnapshots:[{id:'keep'}],history:[{id:'history'}],masters:{cards:[card,other],fixedExpenses:[]}});
function runtime(st=initial()){
  let live=st;
  const window={getTreasuryStateRaw:()=>live,householdPlanningV79:{baselineOf:c=>c.baseline || 0},addEventListener(){}};
  const document={addEventListener(){},getElementById(){return null},querySelector(){return null}};
  const ctx=vm.createContext({window,document,structuredClone,TextDecoder,parseCsv:parseCsvV73,Intl,Date,
    normalizeText:s=>String(s).trim().toUpperCase(),classifyMerchant:()=>({category:'FOOD',confidence:.9}),
    setTimeout(){},console,parseMufg(){},hash32:s=>s,esc:s=>String(s),yen:n=>String(n)});
  for(const file of ['card-cycle-v81.js','mdc-pdf-delta-v144.js','card-statement-import-v301.js','treasury-ledger-v145.js'])
    vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
  const api=window.householdCardStatementV301;
  return {api,window,read:s=>api.read(s,'sample.csv'),set:s=>{live=s}};
}
const receipt=(extra={})=>({purchase_id:'original',card:card.name,card_master_id:card.id,purchase_date:'2026-12-08',
  billing_month:'2027-01',original_amount:1000,merchant_raw:'Example Bakery',economic_type:'EXPENSE',
  expense_scope:'SPECIAL',personal_owner_v193:'wife',reference_only_v200:true,count_in_spending:false,category:'PERSONAL',...extra});

test('complete and normalized merchant matches preserve IDs and all user classifications',()=>{
  const st=initial(),r=runtime(st);
  st.purchaseEvents.push(receipt());
  const src=r.read(csv({merchant:'Ｅｘａｍｐｌｅ　Ｂａｋｅｒｙ'}));
  const p=r.api.plan(st,src);
  assert.equal(p.details[0].kind,'A');
  assert.equal(p.updated,1);
  assert.equal(p.after,p.before);
  const item=p.next.purchaseEvents[0];
  for(const k of ['purchase_id','expense_scope','personal_owner_v193','reference_only_v200','count_in_spending','category']){
    assert.equal(item[k],st.purchaseEvents[0][k]);
  }
  assert.equal(st.purchaseEvents[0].cardStatementV301,undefined);
  const reload=JSON.parse(JSON.stringify(p.next));
  const second=r.api.plan(reload,src);
  assert.equal(second.duplicates,1);
  assert.equal(second.changed,false);
  r.set(reload);
  const forecast=r.window.householdCardCycleV81.buildPlan(31,'2027-01-01');
  assert.equal(forecast.rows[0].known_purchase_total,1000);
});

test('qualified branch name match is high confidence when uniquely supported',()=>{
  const st=initial(),r=runtime(st);
  st.purchaseEvents.push(receipt({merchant_raw:'Example Bakery Kyoto',count_in_spending:true}));
  const p=r.api.plan(st,r.read(csv({})));
  assert.equal(p.details[0].kind,'B');
  assert.equal(p.next.purchaseEvents.length,1);
});

test('different provisional card requires a choice and recalculates the original purchase',()=>{
  const st=initial(),r=runtime(st);
  st.purchaseEvents.push(receipt({card:other.name,card_master_id:other.id,original_amount:1080,
    purchase_total:1080,payment_amount:1080,count_in_spending:true}));
  const input=r.read(csv({}));
  const held=r.api.plan(st,input);
  assert.equal(held.details[0].kind,'C');
  assert.equal(held.review,1);
  assert.equal(held.after,held.before);
  assert.equal(held.bills[0].after.pending,1000);
  const p=r.api.plan(held.next,input,{0:'merge:purchase:0'});
  assert.equal(p.after-p.before,-80);
  assert.equal(p.next.purchaseEvents[0].card_master_id,card.id);
  assert.equal(p.next.purchaseEvents[0].payment_amount,1000);
  assert.equal(p.next.purchaseEvents[0].purchase_id,'original');
  assert.deepEqual(p.next.assets,st.assets);
  assert.deepEqual(p.next.assetSnapshots,st.assetSnapshots);
  assert.equal(r.api.plan(p.next,input).changed,false);
});

test('nearby dates and cash-coded receipts are updated only with approval and preserved for audit',()=>{
  const st=initial(),r=runtime(st);
  st.cashExpenses.push({id:'receipt-1',date:'2026-12-07',description:'Example Bakery',amount:1010,
    payment_method:'UNCONFIRMED',category:'PERSONAL',personal_owner_v193:'wife'});
  const p=r.api.plan(st,r.read(csv({})),{0:'merge:cash:0'});
  assert.equal(p.details[0].kind,'C');
  assert.equal(p.after-p.before,-10);
  assert.equal(p.next.cashExpenses[0].id,'receipt-1');
  assert.equal(p.next.cashExpenses[0].reconciliation_status,'ABSORBED_DUPLICATE');
  assert.equal(p.next.purchaseEvents[0].personal_owner_v193,'wife');
  assert.equal(p.next.purchaseEvents[0].cardStatementV301.audit.amount,1010);
});

test('same date and amount with unrelated merchants do not auto-merge and a choice is one-to-one',()=>{
  const st=initial(),r=runtime(st);
  st.purchaseEvents.push(receipt({merchant_raw:'Different Store',count_in_spending:true}));
  const input=r.read(csv({},{merchant:'Second Bakery'}));
  const p=r.api.plan(st,input);
  assert.equal(p.review,2);
  assert.equal(p.after,p.before);
  assert.throws(()=>r.api.plan(st,input,{0:'merge:purchase:0',1:'merge:purchase:0'}),/複数行/);
  const resolved=r.api.plan(st,input,{0:'separate',1:'separate'});
  assert.equal(resolved.added,2);
  assert.equal(resolved.after-resolved.before,2000);
});

test('identical legitimate occurrences survive repeat CSVs, including without issuer IDs',()=>{
  const st=initial(),r=runtime(st);
  const input=r.read(csv({line:''},{line:''}));
  const p=r.api.plan(st,input);
  assert.equal(p.next.purchaseEvents.length,2);
  assert.notEqual(p.next.purchaseEvents[0].purchase_id,p.next.purchaseEvents[1].purchase_id);
  assert.equal(r.api.plan(p.next,input).duplicates,2);
});

test('a prepaid charge can remain bank/card expense only or stand in for unrecorded consumption',()=>{
  const st=initial(),r=runtime(st);
  st.cashExpenses.push({id:'prepaid-use',date:'2026-12-08',description:'Café prepaid use',amount:440});
  const r1=r.read(csv({merchant:'Mobile PASMO charge',type:'topup'}));
  const transfer=r.api.plan(st,r1,{0:'transfer'});
  assert.equal(transfer.after,transfer.before);
  assert.equal(transfer.bills[0].after.usage,1000);
  assert.equal(transfer.next.purchaseEvents[0].economic_type,'TRANSFER');
  assert.equal(r.api.plan(st,r1,{0:'separate'}).after,1440);
  assert.equal(r.api.plan(st,r1).review,1);
});

test('fixed special expense linked to a confirmed purchase is only added once, and baseline remains a floor',()=>{
  const st=initial(),r=runtime(st);
  st.masters.fixedExpenses.push({id:'special',name:'Example Bakery',cadence:'ONCE',plannedDate:'2026-12-08',
    amount:1000,paymentRoute:'CARD',paymentCard:card.name});
  st.purchaseEvents.push(receipt({fixed_expense_master_id:'special',count_in_spending:true}));
  const p=r.api.plan(st,r.read(csv({})));
  r.set(p.next);
  const row=r.window.householdCardCycleV81.buildPlan(31,'2027-01-01').rows[0];
  assert.equal(row.posted_special_total,1000);
  assert.equal(row.planned_special_total,0);
  assert.equal(row.amount,-2200);
  assert.equal(p.bills[0].after.budgetRemaining,200);
});

test('authoritative bill replaces the estimate and bank actual is reconciled by issuer',()=>{
  const st=initial(),r=runtime(st);
  const pending=r.api.plan(st,r.read(csv({due:'2027-01-12'})));
  r.set(pending.next);
  assert.equal(r.window.householdCardCycleV81.buildPlan(31,'2027-01-01').rows[0].date,'2027-01-12');
  const input=r.read(csv({status:'confirmed',bill:1040,due:'2027-01-12'}));
  const final=r.api.plan(pending.next,input);
  assert.equal(final.next.cardSettlements.length,1);
  assert.equal(final.bills[0].after.confirmed,1040);
  assert.equal(final.bills[0].after.difference,40);
  assert.equal(r.api.plan(final.next,input).changed,false);
  r.set(final.next);
  assert.equal(r.window.householdCardCycleV81.buildPlan(31,'2027-01-01').rows.length,0);
  final.next.cashTransactions.push({date:'2027-01-12',amount:-1040,description_raw:'Unrelated direct debit'});
  assert.equal(r.api.summary(final.next,card,'2027-01').bank,null);
  final.next.cashTransactions.push({date:'2027-01-13',amount:-1050,card_master_id:card.id});
  const summary=r.api.summary(final.next,card,'2027-01');
  assert.equal(summary.bank,1050);
  assert.equal(summary.bankDifference,10);
  assert.equal(final.next.assets.bank,23000);
});

test('JAL/DC PDF evidence deduplicates common CSV while keeping usage date and identity',()=>{
  const st=initial(),r=runtime(st);
  st.masters.cards=[{...card,name:'JAL/DC系'}];
  st.purchaseEvents.push({purchase_id:'pdf-et0',card:'MUFG/DC/JAL',pdf_card_identity:'JAL card sample',
    purchase_date:'2026-12-08',merchant_raw:'Example ETC',original_amount:1000,billing_month:'2027-01'});
  const p=r.api.plan(st,r.read(csv({merchant:'Example ETC'})));
  assert.equal(p.duplicates,1);
  assert.equal(p.changed,false);
  assert.equal(p.next.purchaseEvents[0].pdf_card_identity,'JAL card sample');
});

test('malformed files and stale statement IDs do not mutate input state',()=>{
  const st=initial(),r=runtime(st);
  const original=JSON.stringify(st);
  assert.throws(()=>r.read(csv({},{date:'2026-02-30'})),/日付/);
  assert.throws(()=>r.read(csv({method:'3回払い'})),/分割/);
  assert.throws(()=>r.api.plan(st,r.read(csv({line:'a'},{line:'a'}))),/重複/);
  assert.equal(JSON.stringify(st),original);
  const p=r.api.plan(st,r.read(csv({line:'x'})));
  assert.throws(()=>r.api.plan(p.next,r.read(csv({line:'x',amount:1005}))),/原本/);
});

module.exports={runtime,initial};
