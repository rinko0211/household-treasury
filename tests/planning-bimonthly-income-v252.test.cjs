'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('app.js','utf8');
const start=src.indexOf('function preparePlanningPatchV242('),end=src.indexOf('function parsePlanningJsonV243',start);
assert(start>=0&&end>start);
const ctx={structuredClone,Date};vm.createContext(ctx);
vm.runInContext(src.slice(start,end)+'\nthis.prepare=preparePlanningPatchV242;',ctx);
const patch={format:'treasury-planning-patch-v1',incomeMasters:[{id:'patch:synthetic-benefit',
  name:'隔月給付サンプル',amount:24680,cadence:'BIMONTHLY',plannedDate:'2027-02-03'}]};
const original={settings:{cash:1},cashTransactions:[{id:'existing'}],masters:{fixedExpenses:[]},events:[]};
const first=ctx.prepare(original,patch);
assert.equal(first.changed.length,1);
assert.equal(original.masters.fixedExpenses.length,0,'input state must remain untouched');
const m=first.next.masters.fixedExpenses[0];
assert.equal(m.economic_type,'INCOME');assert.equal(m.paymentRoute,'DIRECT');
assert.equal(m.plannedDate,'2027-02-03');assert.equal(m.amount,24680);
assert.deepEqual(first.next.cashTransactions,original.cashTransactions);
const again=ctx.prepare(first.next,patch);
assert.equal(again.changed.length,0);assert.equal(again.next.masters.fixedExpenses.length,1);
for(const invalid of ['2027-02-30','2027-01-00','bad'])
  assert.throws(()=>ctx.prepare(original,{...patch,incomeMasters:[{...patch.incomeMasters[0],plannedDate:invalid}]}));
console.log('PASS partial import adds one valid bimonthly income master without touching ledger');
