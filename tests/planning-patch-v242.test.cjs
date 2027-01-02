const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');const s=fs.readFileSync('app.js','utf8');const ctx={structuredClone,Date,Number,JSON,Error};vm.createContext(ctx);vm.runInContext(s.split('// PLANNING_PATCH_V242_BEGIN')[1].split('// PLANNING_PATCH_V242_END')[0],ctx);const st={settings:{salary:100000,cash:200000},rules:[{id:'salary',amount:100000}],masters:{fixedExpenses:[{id:'a',name:' appliance',amount:10000,bonusAllocations:[{month:12,amount:10000}]},{id:'b',name:'changed',amount:30000}]},events:[],cashTransactions:[{date:'2026-12-01',amount:123}],purchaseEvents:[{purchase_id:'original'}],cardBillingLines:[{id:'original'}]};const patch={format:'treasury-planning-patch-v1',salary:{before:100000,after:120000},masters:[{id:'a',name:' appliance',before:10000,after:15000},{id:'b',name:'changed',before:20000,after:25000}],events:[{id:'patch:example',date:'2026-12-18',amount:50000,type:'INCOME_OTHER',name:'adjustment',confirmed:true}]};const a=ctx.preparePlanningPatchV242(st,patch);assert.equal(a.next.settings.salary,120000);assert.equal(a.next.settings.cash,200000);assert.equal(a.next.rules[0].amount,120000);assert.equal(a.next.masters.fixedExpenses[0].bonusAllocations[0].amount,15000);assert.equal(a.next.masters.fixedExpenses[1].amount,30000);assert.equal(a.next.events.length,1);assert.equal(st.events.length,0);assert.equal(JSON.stringify(a.next.purchaseEvents),JSON.stringify(st.purchaseEvents));assert.equal(JSON.stringify(a.next.cardBillingLines),JSON.stringify(st.cardBillingLines));assert.equal(ctx.preparePlanningPatchV242(a.next,patch).changed.length,0);const paid=structuredClone(st);paid.cashTransactions.push({date:'2026-12-18',amount:50000});assert.equal(ctx.preparePlanningPatchV242(paid,patch).next.events.length,0);assert.throws(()=>ctx.preparePlanningPatchV242(st,{...patch,salary:{before:100000,after:-1}}));console.log('PLANNING_PATCH_V242_PASS');
const bonusPatch={format:'treasury-planning-patch-v1',events:[
 {id:'patch:summer-bonus-test',date:'2027-06-30',amount:430000,type:'INCOME_BONUS',name:'夏賞与'},
 {id:'patch:winter-bonus-test',date:'2027-12-10',amount:470000,type:'INCOME_BONUS',name:'冬賞与'}
]};
const bonusResult=ctx.preparePlanningPatchV242(st,bonusPatch);
assert.equal(bonusResult.next.events.length,2);
assert.ok(bonusResult.next.events.every(e=>e.type==='INCOME_BONUS'&&e.estimated&&e.recurring==='NONE'));
assert.equal(ctx.preparePlanningPatchV242(bonusResult.next,bonusPatch).changed.length,0);
const existingBonus=structuredClone(st);
existingBonus.bonusPlans=[{date:'2027-06-28',expected_amount:399000}];
existingBonus.cashTransactions.push({date:'2027-12-09',amount:488000,cashflow_type:'INCOME_BONUS'});
assert.equal(ctx.preparePlanningPatchV242(existingBonus,bonusPatch).changed.length,0);
const compatibleBonusPatch={...bonusPatch,events:bonusPatch.events.map(e=>({...e,type:'INCOME_OTHER',income_kind:'INCOME_BONUS'}))};
assert.deepEqual(ctx.preparePlanningPatchV242(st,compatibleBonusPatch).next.events,bonusResult.next.events);
assert.equal(ctx.preparePlanningPatchV242(existingBonus,compatibleBonusPatch).changed.length,0);
assert.equal(ctx.preparePlanningPatchV242(bonusResult.next,compatibleBonusPatch).changed.length,0);
assert.throws(()=>ctx.preparePlanningPatchV242(st,{...bonusPatch,events:[null]}),/予定 1 件目/);

assert.throws(()=>ctx.preparePlanningPatchV242(st,{...bonusPatch,events:[{...bonusPatch.events[0],amount:-430000}]}));
assert.equal(ctx.parsePlanningJsonV243('\uFEFF {"format":"treasury-planning-patch-v1"} ').format,'treasury-planning-patch-v1');
assert.throws(()=>ctx.parsePlanningJsonV243('bad JSON'));
assert.doesNotMatch(s,/planningPatchApplyV243|ensurePlanningPatchUiV243/);

assert.match(s,/const r=await importCommonFileV244\(file\)/);
assert.match(fs.readFileSync('index.html','utf8'),/accept="\.csv,\.tsv,\.txt,\.json,application\/json"/);
(async()=>{
 let imports=0,saves=0,confirmations=0;
 ctx.state=structuredClone(st);
 ctx.importDisplayName=f=>f.name;
 ctx.importOne=async f=>{imports++;return {source:'CSV'}};
 ctx.confirm=()=>{confirmations++;return true};
 ctx.window={replaceTreasuryState:n=>{ctx.state=n;saves++;return true}};
 const file={name:'update.json',text:async()=>JSON.stringify(patch)};
 const a=await ctx.importCommonFileV244(file);
 assert.equal(a.added,3);assert.equal(saves,1);assert.equal(confirmations,1);assert.equal(ctx.state.settings.cash,st.settings.cash);
 assert.equal((await ctx.importCommonFileV244(file)).skipped,true);
 assert.equal(saves,1);
 await assert.rejects(()=>ctx.importCommonFileV244({name:'backup.json',text:async()=>JSON.stringify(st)}),/バックアップ/);
 assert.equal(saves,1);
 await ctx.importCommonFileV244({name:'test.csv'});assert.equal(imports,1);
 console.log('COMMON_IMPORT_V244_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});

require("./wealth-history-v292.test.cjs");
