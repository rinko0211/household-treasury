'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('cross-source-audit-v201.js','utf8');
const make=(rows={})=>{
 let state={
  purchaseEvents:rows.purchaseEvents||[],cashExpenses:rows.cashExpenses||[],
  cashTransactions:rows.cashTransactions||[],cardSettlements:rows.cardSettlements||[],
  personalExpenses:rows.personalExpenses||[],crossSourceReviewDecisionsV201:[]
 };
 let writes=0,backups=0,syncs=0;
 const win={
  getTreasuryStateRaw:()=>state,
  replaceTreasuryState:st=>{state=structuredClone(st);writes++;return true},
  treasuryRecoverySnapshot:()=>backups++,
  cloudSyncOnLocalSave:()=>syncs++
 };
 const doc={readyState:'loading',addEventListener:()=>{},getElementById:()=>null};
 vm.runInNewContext(source,{window:win,document:doc,Intl,Number,String,Object,Date,
    Array,Map,Set,Math,JSON,RegExp,Error,structuredClone});
 return {audit:win.householdCrossSourceAuditV201,
  get state(){return state},get writes(){return writes},
  get backups(){return backups},get syncs(){return syncs}};
};
const entry=(id,source,extra={})=>({
 purchase_id:id,card:'KABU&',source_file:source,record_kind:'CARD_PURCHASE',
 purchase_date:'2026-10-01',merchant_raw:'KABU&（プラス）',
 original_amount:500,occurrence_index:1,economic_type:'EXPENSE',...extra
});
const selections=list=>list.map(x=>({key:x.key,keepSig:x.keepSig,
  duplicateSig:x.duplicateSig,action:'DUPLICATE'}));
test('same purchase in renamed file is a candidate, not automatically excluded',()=>{
 const e=make({purchaseEvents:[
  entry('id-old','old-export.csv'),
  entry('id-new','new-export.csv',{merchant_raw:'ＫＡＢＵ＆〔プラス〕'})]});
 const v=e.audit.scan();
 assert.equal(v.high,1);assert.equal(v.review,0);assert.equal(v.blocked,0);
 assert.equal(e.state.purchaseEvents[0].count_in_spending,undefined);
 assert.equal(e.writes,0);
 const chosen=selections(v.candidates);
 assert.equal(e.audit.plan(e.state,chosen).amount,500);
 const done=e.audit.apply(chosen,true);
 assert.equal(done.excluded,1);assert.equal(done.amount,500);
 assert.equal(e.state.purchaseEvents.filter(x=>x.count_in_spending===false).length,1);
 assert.equal(e.state.purchaseEvents.length,2,'original records remain');
 assert.equal(e.writes,1);assert.equal(e.backups,1);assert.equal(e.syncs,1);
 assert.equal(e.audit.scan().candidates.length,0);
 assert.throws(()=>e.audit.apply(chosen,true),/照合対象/);
});
test('two legitimate purchases in the same file are not automatically collapsed',()=>{
 const e=make({purchaseEvents:[entry('a','same.csv',{occurrence_index:1}),
  entry('b','same.csv',{occurrence_index:2})]});
 assert.equal(e.audit.scan().candidates.length,0);
 assert.equal(e.writes,0);
});
test('different cards and distinct physical identifiers are blocked',()=>{
 const e=make({purchaseEvents:[
  entry('a','file-a.csv',{card:'MUFG/DC/JAL',pdf_card_identity:'CARD-1111'}),
  entry('b','file-b.csv',{card:'dカード',pdf_card_identity:'CARD-2222'})]});
 const v=e.audit.scan();
 assert.equal(v.blocked,1);
 assert.throws(()=>e.audit.apply(selections(v.candidates),true),/一致しない/);
 assert.equal(e.writes,0);
});
test('a cash-coded old CSV and a PDF needs manual review; card settlements are ignored',()=>{
 const e=make({
  cashExpenses:[{id:'manual',date:'2026-10-10',description:'セブンイレブン 青森',
      source_file:'old-cash.csv',amount:1500,economic_type:'EXPENSE',payment_method:'CASH'}],
  purchaseEvents:[{purchase_id:'pdf1',date:'',purchase_date:'2026-10-10',
      merchant_raw:'セブンイレブン 青森',card:'MUFG/DC/JAL',
      source_file:'MDC_PDF_sample.csv',original_amount:1500,
      pdf_card_identity:'card-last4',mdc_import_v144:true}],
  cardSettlements:[{settlement_id:'b',amount:1500,due_date:'2026-11-10'}]});
 const v=e.audit.scan();
 assert.equal(v.review,1);assert.equal(v.scanned,2);
 const done=e.audit.apply(selections(v.candidates),true);
 assert.equal(done.excluded,1);
 assert.equal(e.state.cashExpenses[0].count_in_spending,false);
 assert.equal(e.state.purchaseEvents[0].count_in_spending,undefined);
 assert.equal(e.state.cardSettlements.length,1);
});
test('receipt date shift within three days is reviewable, not an automatic duplicate',()=>{
 const e=make({purchaseEvents:[
  {purchase_id:'r',card:'MUFG/DC/JAL',purchase_date:'2026-10-01',
    merchant_raw:'セブンイレブン　三沢',original_amount:950,
    source_file:'receipt.csv',receipt_reconciliation_pending:true},
  {purchase_id:'p',card:'MUFG/DC/JAL',purchase_date:'2026-10-03',
    merchant_raw:'セブンイレブン　三沢',original_amount:950,
    source_file:'MDC_PDF_2026.csv',mdc_import_v144:true,pdf_card_identity:'same'}
 ]});
 const v=e.audit.scan();assert.equal(v.review,1);
 assert.equal(v.candidates[0].keep.type,'pdf');
});
test('known excluded and reference-only expenses never enter overlap scan',()=>{
 const e=make({purchaseEvents:[
  entry('counted','a.csv'),
  entry('excluded','b.csv',{count_in_spending:false}),
  entry('wife-reference','c.csv',{reference_only_v200:true,count_in_spending:false}),
  entry('old-tombstone','d.csv',{manually_deleted_v192:true}),
  entry('refinanced','e.csv',{is_refinanced:true})]});
 assert.equal(e.audit.scan().scanned,1);
 assert.equal(e.audit.scan().candidates.length,0);
});
test('reviewed separate purchases remain counted, with no future warning',()=>{
 const e=make({purchaseEvents:[entry('a','a.csv'),entry('b','b.csv')]});
 const p=e.audit.scan().candidates[0];
 const select=[{key:p.key,keepSig:p.keepSig,duplicateSig:p.duplicateSig,action:'SEPARATE'}];
 const result=e.audit.apply(select,true);
 assert.equal(result.excluded,0);assert.equal(result.amount,0);
 assert.equal(e.audit.scan().candidates.length,0);
 assert.equal(e.state.purchaseEvents.every(x=>x.count_in_spending!==false),true);
 assert.equal(e.state.crossSourceReviewDecisionsV201.length,1);
});
test('one source cannot be matched to two others in a single batch',()=>{
 const e=make({purchaseEvents:[entry('a','a.csv'),entry('b','b.csv'),entry('c','c.csv')]});
 const p=e.audit.scan().candidates;
 assert.ok(p.length>=2);
 assert.throws(()=>e.audit.plan(e.state,selections(p.slice(0,2))),/1対1/);
 assert.equal(e.writes,0);
});
test('tombstoned source and changed candidate signatures stop application before save',()=>{
 const e=make({purchaseEvents:[entry('a','a.csv'),entry('b','b.csv')]});
 const p=e.audit.scan().candidates[0];
 const choice=selections([p]);
 e.state.purchaseEvents[1].original_amount=600;
 assert.throws(()=>e.audit.apply(choice,true),/照合対象/);
 assert.equal(e.writes,0);
});


test('reviewed separate decision expires if the source transaction is edited',()=>{
 const e=make({purchaseEvents:[entry('a','a.csv'),entry('b','b.csv')]});
 const first=e.audit.scan().candidates[0];
 e.audit.apply([{key:first.key,keepSig:first.keepSig,duplicateSig:first.duplicateSig,
   action:'SEPARATE'}],true);
 assert.equal(e.audit.scan().candidates.length,0);
 e.state.purchaseEvents[1].merchant_raw='KABU&〔プラス〕';
 assert.equal(e.audit.scan().candidates.length,1,'a changed source requires another review');
});
test('a confirmed wrong suppression is restorable with original state',()=>{
 const e=make({purchaseEvents:[entry('a','a.csv'),entry('b','b.csv',{
   reconciliation_status:'CHECKED',count_in_spending:true})]});
 const p=e.audit.scan().candidates[0];
 const old=e.state.purchaseEvents.map(x=>({count:x.count_in_spending,status:x.reconciliation_status}));
 e.audit.apply(selections([p]),true);
 const excluded=e.audit.excluded();
 assert.equal(excluded.length,1);
 assert.equal(e.audit.restore(excluded[0].ref,true).restored,1);
 assert.deepEqual(e.state.purchaseEvents.map(x=>({count:x.count_in_spending,status:x.reconciliation_status})),old);
 assert.equal(e.audit.excluded().length,0);
 assert.equal(e.writes,2);
 assert.equal(e.backups,2);
});
test('two separately reported manual entries are warning candidates, not auto-excluded',()=>{
 const e=make({cashExpenses:[
  {id:'m1',date:'2026-10-11',description:'手書き経費',amount:1000,payment_method:'CASH'},
  {id:'m2',date:'2026-10-11',description:'手書き経費',amount:1000,payment_method:'CASH'}]});
 const q=e.audit.scan();
 assert.equal(q.review,1);
 assert.equal(e.writes,0);
});

test('duplicate UI is import-triggered, not mounted on startup or page change',()=>{assert.doesNotMatch(source,/DOMContentLoaded|pageshow|householdShareCloudSyncedV160/);assert.match(source,/function notifyAfterImport/);assert.match(source,/if\(!results.candidates.length&&!results.oversized&&!warning\)/);assert.match(source,/aria-modal/);assert.equal(typeof make().audit.openRecovery,'function')});

test('import completion opens one popup only for relevant candidates, and close removes it',()=>{
 const nodes=new Map(),tasks=[],state={purchaseEvents:[entry('old','old.csv')],cashExpenses:[]};
 let writes=0;
 function el(id=''){return {id,style:{},innerHTML:'',textContent:'',setAttribute(){},addEventListener(){},focus(){},querySelectorAll(){return[]},remove(){nodes.clear()}}}
 const doc={activeElement:null,getElementById:id=>nodes.get(id)||null,createElement:()=>el(),body:{appendChild(node){
  nodes.set(node.id,node);
  for(const match of node.innerHTML.matchAll(/id="([^"]+)"/g))nodes.set(match[1],el(match[1]));
 }}};
 const win={getTreasuryStateRaw:()=>state,replaceTreasuryState:()=>{writes++;return true}};
 vm.runInNewContext(source,{window:win,document:doc,Intl,Number,String,Object,Date,Array,Map,Set,Math,JSON,RegExp,Error,structuredClone,setTimeout:fn=>{tasks.push(fn);return tasks.length},clearTimeout:()=>{}});
 const audit=win.householdCrossSourceAuditV201;
 assert.equal(nodes.size,0,'no audit on startup');
 audit.notifyAfterImport([{kind:'purchase',id:'old'}]);tasks.shift()();
 assert.equal(nodes.size,0,'no warning for clean import');
 state.purchaseEvents.push(entry('new','new.csv'));
 audit.notifyAfterImport([{kind:'purchase',id:'new'}]);tasks.shift()();
 assert.ok(nodes.has('crossSourceAuditV201'));
 assert.match(nodes.get('crossSourcePairsV201').innerHTML,/KABU/);
 assert.equal(writes,0);
 nodes.get('crossSourceCloseV245').onclick();
 assert.equal(nodes.size,0,'popup removed when dismissed');
 assert.equal(state.purchaseEvents.length,2);
 state.purchaseEvents.push(entry('other','other.csv',{original_amount:900}));
 audit.notifyAfterImport([{kind:'purchase',id:'other'}]);tasks.shift()();
 assert.equal(nodes.size,0,'unrelated historic warning not repeated');
});
