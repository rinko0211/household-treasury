'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('private-ledger-repair-v199.js','utf8');
const fmt='HOUSEHOLD_TREASURY_PRIVATE_LEDGER_V199';
const specimen=()=>({
 purchaseEvents:[
  {purchase_id:'kabu:first',card:'KABU&',source_file:'old.csv',purchase_date:'2026-10-01',
    merchant_raw:'ＫＡＢＵ＆（プラス／プレミアム）',original_amount:500},
  {purchase_id:'kabu:second',card:'KABU&',source_file:'new.csv',purchase_date:'2026-10-01',
    merchant_raw:'ＫＡＢＵ＆〔プラス／プレミアム〕',original_amount:500}
 ],
 cashTransactions:[
  {id:'b1',date:'2026-10-19',amount:-12000,economic_type:'EXPENSE',expense_scope:'NORMAL',
    spending_class:'NORMAL',category:'OTHER',subcategory:'OTHER'}
 ],
 personalExpenses:[{id:'personal:original',owner:'self',amount:6000,date:'2026-10-30',
   description:'飲み会',cycle_start:'2026-10-16',cycle_end:'2026-11-17'}],
 cardSettlements:[{settlement_id:'kabu:2026-11-10',card:'KABU&',due_date:'2026-11-10',amount:500,
   purchase_ids:['kabu:second']}]
});
function setup(){
 let st=specimen(),saved=0,snapshots=0,sync=0,registration;
 const win={
  householdUnifiedRepairDeskV161:{register:x=>{registration=x}},
  getTreasuryStateRaw:()=>st,
  treasuryRecoverySnapshot:()=>snapshots++,
  replaceTreasuryState:x=>{st=structuredClone(x);saved++;return true},
  cloudSyncOnLocalSave:()=>sync++
 };
 vm.runInNewContext(code,{window:win,structuredClone,Number,Array,String,Date,Object,Set,Error});
 return{win,get state(){return st},get saved(){return saved},
   get snapshots(){return snapshots},get sync(){return sync},get registration(){return registration}};
}
const ref=(id,merchant)=>({id,date:'2026-10-01',card:'KABU&',merchant,amount:500});
const patch={format:fmt,entries:[
 {op:'suppress_duplicate',duplicate:ref('kabu:second','ＫＡＢＵ＆〔プラス／プレミアム〕'),
   canonical:ref('kabu:first','ＫＡＢＵ＆（プラス／プレミアム）')},
 {op:'bank_classification',id:'b1',date:'2026-10-19',amount:-12000,to:'DEBT_PRINCIPAL',vehicle_loan:'LAPIN'},
 {op:'add_personal',record:{id:'personal:extra',owner:'self',date:'2026-10-30',amount:3000,
   description:'追加飲み会',cycle_start:'2026-10-16',cycle_end:'2026-11-17'}},
 {op:'add_purchase',record:{purchase_id:'image:1',card:'Dカード',purchase_date:'2026-10-29',
   merchant_raw:'ohora_jp',original_amount:6578,billing_month:'2026-12',
   category:'DAILY_GOODS',subcategory:'BEAUTY',spending_class:'NORMAL',
   cost_nature:'REVIEW',source_file:'SCREENSHOT',payment_method:'1回払い'}},
 {op:'add_settlement',record:{settlement_id:'kabu:2026-12-10',card:'KABU&',
   due_date:'2026-12-10',amount:8730,purchase_ids:['kabu:first']}}
]};
test('verified private adjustments apply atomically and do not reapply',()=>{
 const e=setup();assert.equal(e.registration.format,fmt);
 const p=e.win.householdPrivateLedgerRepairV199.plan(e.state,patch);
 assert.equal(p.changed,5);assert.equal(p.total,500+3000+6578);
 assert.equal(e.state.purchaseEvents.length,2,'preview must not mutate state');
 const out=e.win.householdPrivateLedgerRepairV199.apply(patch);
 assert.equal(out.changed,5);assert.equal(e.saved,1);assert.equal(e.snapshots,1);assert.equal(e.sync,1);
 assert.equal(e.state.purchaseEvents[1].count_in_spending,false);
 assert.equal(e.state.purchaseEvents[0].count_in_spending,undefined);
 assert.deepEqual(e.state.cardSettlements[0].purchase_ids,['kabu:first']);
 assert.equal(e.state.cashTransactions[0].economic_type,'DEBT_PRINCIPAL');
 assert.equal(e.state.personalExpenses.reduce((a,x)=>a+x.amount,0),9000);
 assert.equal(e.state.purchaseEvents.length,3);
 const again=e.win.householdPrivateLedgerRepairV199.apply(patch);
 assert.equal(again.alreadyApplied,true);
 assert.equal(e.saved,1);
});
test('tampered original bank or purchase blocks the entire patch',()=>{
 const e=setup();
 const bad=structuredClone(patch);bad.entries[1].amount=-12001;
 assert.throws(()=>e.win.householdPrivateLedgerRepairV199.apply(bad),/銀行原本/);
 assert.equal(e.saved,0);assert.equal(e.snapshots,0);
 assert.equal(e.state.purchaseEvents[1].count_in_spending,undefined);
});
test('duplicate purchaser identity and conflicting IDs are rejected',()=>{
 const e=setup();
 const bad=structuredClone(patch);bad.entries[0].canonical.amount=501;
 assert.throws(()=>e.win.householdPrivateLedgerRepairV199.plan(e.state,bad),/カード原本/);
 const doubled=structuredClone(patch);
 doubled.entries.push(doubled.entries[3]);
 assert.throws(()=>e.win.householdPrivateLedgerRepairV199.plan(e.state,doubled),/重複/);
 assert.equal(e.saved,0);
});


test('three independent new purchases and their settlement are distinct operations',()=>{
 const e=setup();
 e.state.personalExpenses.push({id:'synthetic-wife-allowance',owner:'wife',
    amount:20000,date:'',cycle_start:'2026-10-16',cycle_end:'2026-11-17'});
 const newPurchase=(id,card,merchant,price,extra={})=>({
   op:'add_purchase',record:{
     purchase_id:id,card,purchase_date:'2026-10-25',merchant_raw:merchant,
     original_amount:price,billing_month:'2026-12',
     category:'OTHER',subcategory:'OTHER',spending_class:'NORMAL',
     cost_nature:'VARIABLE',source_file:'SYNTHETIC-IMAGE',...extra
   }
 });
 const p={format:fmt,entries:[
   newPurchase('synthetic:a','KABU&','電気',2500),
   newPurchase('synthetic:b','Dカード','妻の購入',1600,{
      reference_only_v200:true,personal_owner_v193:'wife',
      expense_bucket_v193:'PERSONAL',count_in_spending:false
   }),
   newPurchase('synthetic:c','Dカード','病院',200),
   {op:'add_settlement',record:{settlement_id:'synthetic:bill',
     card:'KABU&',due_date:'2026-12-10',amount:2500,purchase_ids:['synthetic:a']}}
 ]};
 const preview=e.win.householdPrivateLedgerRepairV199.plan(e.state,p);
 assert.equal(preview.changed,4);
 assert.equal(preview.total,2700,'reference is not added to expense totals');
 assert.equal(e.win.householdPrivateLedgerRepairV199.apply(p).changed,4);
 assert.equal(e.state.purchaseEvents.find(x=>x.purchase_id==='synthetic:b').count_in_spending,false);
 assert.equal(e.state.purchaseEvents.find(x=>x.purchase_id==='synthetic:b').personal_owner_v193,'wife');
 assert.equal(e.state.personalExpenses.find(x=>x.owner==='wife').amount,20000);
 assert.equal(e.win.householdPrivateLedgerRepairV199.apply(p).alreadyApplied,true);
 assert.equal(e.saved,1);
});
test('reference-only receipt requires a prior counted allowance',()=>{
 const e=setup();
 const p={format:fmt,entries:[{op:'add_purchase',record:{
   purchase_id:'synthetic:ref',card:'Dカード',purchase_date:'2026-10-25',
   merchant_raw:'カード購入',original_amount:1600,billing_month:'2026-12',
   category:'OTHER',subcategory:'OTHER',spending_class:'NORMAL',
   cost_nature:'REVIEW',source_file:'SYNTHETIC-IMAGE',
   reference_only_v200:true,personal_owner_v193:'wife',count_in_spending:false
 }}]};
 assert.throws(()=>e.win.householdPrivateLedgerRepairV199.plan(e.state,p),
   /既存個人費/);
 assert.equal(e.saved,0);
});

function wifeReferenceFixture(){
 const e=setup();
 const base={purchase_date:'2026-11-15',original_amount:1234,
   billing_month:'2026-12',card_master_id:'synthetic-card',personal_owner_v193:'wife',
   expense_bucket_v193:'PERSONAL',count_in_spending:false,reference_only_v200:true,
   wife_card_claim_preserved_v205:true};
 const old={...base,purchase_id:'synthetic:receipt',card:'JAL/DC系',
   merchant_raw:'Synthetic Store receipt',source_file:'synthetic-receipt.csv',
   source_cash_expense_id:'synthetic:cash',receipt_reconciliation_pending:true};
 const canonical={...base,purchase_id:'synthetic:statement',card:'MUFG/DC/JAL',
   merchant_raw:'SYNTH STORE',source_file:'synthetic-pdf.csv',
   mdc_import_v144:true,pdf_card_identity:'synthetic-card-id'};
 e.state.purchaseEvents.push(old,canonical);
 // An unrelated legacy cash record must not obstruct this narrowly scoped change.
 e.state.cashExpenses=[{id:'unrelated',reconciliation_status:'ABSORBED_DUPLICATE'}];
 const toRef=x=>({id:x.purchase_id,date:x.purchase_date,amount:x.original_amount,
   merchant:x.merchant_raw,card:x.card,source_file:x.source_file,
   card_master_id:x.card_master_id,billing_month:x.billing_month});
 const p={format:fmt,entries:[{op:'suppress_wife_reference_duplicate',
   duplicate:toRef(old),canonical:toRef(canonical)}]};
 return {e,p,old,canonical};
}
test('wife reference duplicates: only old purchase is suppressed, canonical and other state preserved',()=>{
 const {e,p,old,canonical}=wifeReferenceFixture();
 const before=structuredClone(e.state),a=e.win.householdPrivateLedgerRepairV199;
 const preview=a.plan(e.state,p);
 assert.equal(preview.changed,1);
 assert.equal(preview.total,0);
 assert.deepEqual(e.state,before);
 a.apply(p);
 const after=e.state;
 for(const k of Object.keys(before))if(k!=='purchaseEvents')assert.deepEqual(after[k],before[k]);
 const oldAfter=after.purchaseEvents.find(x=>x.purchase_id===old.purchase_id);
 assert.equal(oldAfter.reconciliation_status,'ABSORBED_DUPLICATE');
 assert.equal(oldAfter.absorbed_into_purchase_id,canonical.purchase_id);
 assert.equal(oldAfter.count_in_spending,false);
 assert.equal(oldAfter.reference_only_v200,false);
 assert.equal(oldAfter.wife_card_claim_preserved_v205,false);
 assert.equal(oldAfter.receipt_reconciliation_pending,false);
 assert.deepEqual(after.purchaseEvents.filter(x=>x.purchase_id!==old.purchase_id),
   before.purchaseEvents.filter(x=>x.purchase_id!==old.purchase_id));
 assert.equal(a.apply(p).alreadyApplied,true);
 assert.equal(e.saved,1);
});
test('wife reference duplicates: reject changed amounts, source, card, repeated identity or existing settlement',()=>{
 const attacks=[
   ({old})=>{old.original_amount=1235},
   ({canonical})=>{canonical.source_file='unexpected.csv'},
   ({canonical})=>{canonical.card_master_id='different-card'},
   ({e,old})=>{e.state.purchaseEvents.push(structuredClone(old))},
   ({e,old})=>{e.state.cardSettlements[0].purchase_ids.push(old.purchase_id)},
   ({old})=>{old.count_in_spending=true},
   ({old})=>{old.mdc_import_v144=true}
 ];
 for(const mutate of attacks){
  const f=wifeReferenceFixture();mutate(f);
  const before=structuredClone(f.e.state);
  assert.throws(()=>f.e.win.householdPrivateLedgerRepairV199.apply(f.p));
  assert.deepEqual(f.e.state,before);
  assert.equal(f.e.saved,0);
  assert.equal(f.e.snapshots,0);
 }
});
