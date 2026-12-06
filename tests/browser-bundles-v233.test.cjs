'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {transform,bundle,groups}=require('../scripts/build-browser-bundles-v233.cjs');
const result=transform(),again=transform();
assert.equal(result.before-result.after,25);
assert.equal(result.release,again.release);
assert.deepEqual([...result.assets], [...again.assets]);
for(const group of result.details){
 assert.ok(result.sw.includes(JSON.stringify(group.url)));
 const runtime=group.id==='imports'?result.loader:result.html;
 assert.ok(runtime.includes(group.url));
 for(const name of group.files)assert.ok(!runtime.includes('./'+name+'?v='));
}
assert.match(result.html,/<script type="module" src="\.\/sync-v26\.js\?v=217"><\/script>/);
assert.match(result.html,/<script src="\.\/recovery-safety\.js\?v=127"><\/script>/);
assert.match(result.loader,/mobile-runtime-gate-v72\.js/);
assert.match(result.loader,/semantic-observer-guard-v71\.js/);
assert.match(result.loader,/mdc-pdf-import-v136\.js/);
// Actual bundled finance-model APIs match standalone execution on synthetic data.
const ledger=groups.find(g=>g.id==='ledger');
function run(combined){
 const listeners=[],errors=[];
 const window={addEventListener:(...x)=>listeners.push(x[0])};
 const document={readyState:'loading',addEventListener:(...x)=>listeners.push(x[0]),getElementById:()=>null,querySelector:()=>null};
 const ctx=vm.createContext({window,document,console:{error:(...x)=>errors.push(String(x[0])),warn(){},log(){}},setTimeout:()=>0,clearTimeout(){},Intl,Date,structuredClone,localStorage:{getItem:()=>null,setItem(){}}});
 const source=new Map(ledger.files.map(n=>[n,fs.readFileSync(n,'utf8')]));
 if(combined)vm.runInContext(bundle(ledger,source),ctx);
 else for(const [name,code] of source){try{vm.runInContext(code,ctx,{filename:name})}catch(e){errors.push(name)}}
 const w=window;
 assert.ok(w.treasuryLedgerV145&&w.householdUsageLedgerV157&&w.householdExpenseNatureV152&&w.householdExpenseUnifiedV148);
 const state={cashExpenses:[],cashTransactions:[],purchaseEvents:[],masters:{fixedExpenses:[],cards:[]},settings:{salaryDay:18}};
 const usage=w.householdUsageLedgerV157.calculate(state,'2026-01','calendar');
 return JSON.stringify({keys:Object.keys(w).sort(),listeners,errors,consumption:usage.consumption,period:w.treasuryLedgerV145.period(state,'2026-01','calendar')});
}
assert.equal(run(true),run(false));
// A failing IIFE does not prevent the next one from running.
const fixture={id:'isolation',files:['a.js','b.js']};
const context=vm.createContext({console:{error(){}},trace:[]});
vm.runInContext(bundle(fixture,new Map([['a.js','(()=>{trace.push("first");throw Error("test")})();'],['b.js','(()=>{trace.push("second")})();']])),context);
assert.equal(context.trace.join(','),'first,second');
console.log('BROWSER_BUNDLE_REGRESSION_V233_PASS',result.before,result.after);
