'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
let active='expenses',baseCalls=0,heavyCalls=0;
const events={};
const document={getElementById:id=>['dashboard','cashflow'].includes(id)?{classList:{contains:c=>c==='active'&&active===id}}:null,querySelector:()=>null,addEventListener(){}};
const window={addEventListener:(n,fn)=>(events[n]??=[]).push(fn),getTreasuryState:()=>{heavyCalls++;return {cashTransactions:[]}}};
const context=vm.createContext({window,document,localStorage:{getItem:()=>null},Intl,Date,console,setInterval:()=>0,
render:()=>baseCalls++,forecast:()=>{heavyCalls++;return {rows:[]}},today:()=> '2026-01-01',state:{settings:{cash:0}}});
for(const p of ['bank-chart-v20.js','cashflow-chart-v21.js'])vm.runInContext(fs.readFileSync(p,'utf8'),context);
assert.equal(heavyCalls,0,'startup on unrelated tab must not compute charts');
context.render();assert.equal(baseCalls,1);assert.equal(heavyCalls,0);
window.renderBankChart();window.renderCashflowChartV21();assert.equal(heavyCalls,0);
active='dashboard';for(const fn of events['treasury:pagechange'])fn({detail:{page:active}});assert.equal(heavyCalls,1);
active='cashflow';for(const fn of events['treasury:pagechange'])fn({detail:{page:active}});assert.equal(heavyCalls,2);
active='settings';context.render();assert.equal(heavyCalls,2);
const handlers={},deleted=[],copied=[],network=[];
const oldName=fs.readFileSync('sw.js','utf8').match(/const LEGACY_CACHE="([^"]+)"/)[1];
const newName=fs.readFileSync('sw.js','utf8').match(/const CACHE="([^"]+)"/)[1];
const scope='https://example.test/app/';
const oldAsset=scope+'manual-expense-delete-v192.js?v=192';
const response=()=>({ok:true,clone:response});
const oldCache=new Map([[oldAsset,response()]]),current=new Map();
const caches={keys:async()=>[oldName,newName,'household-treasury-v229-old','unrelated-cache'],
delete:async k=>{deleted.push(k);return true},open:async()=>({match:async req=>current.get(req.url),put:async(req,r)=>{copied.push(req.url);current.set(req.url,r)},addAll:async()=>{}}),
match:async(req,opts)=>opts.cacheName===oldName?oldCache.get(req.url):undefined};
const swContext=vm.createContext({self:{registration:{scope},clients:{claim:async()=>{}},addEventListener:(n,fn)=>handlers[n]=fn},caches,URL,location:{origin:'https://example.test'},fetch:async(req)=>{network.push(req.url);return response()},Response:{error:()=>({ok:false})}});
vm.runInContext(fs.readFileSync('sw.js','utf8'),swContext);
(async()=>{
 let p;handlers.activate({waitUntil:x=>p=x});await p;
 assert.deepEqual(deleted,['household-treasury-v229-old']);
 const run=async(url,mode='cors')=>{let result;const pending=[];handlers.fetch({request:{url,method:'GET',mode},respondWith:x=>result=x,waitUntil:x=>pending.push(x)});await result;await Promise.all(pending)};
 await run(oldAsset);assert.equal(network.length,0);assert.deepEqual(copied,[oldAsset]);
 await run(oldAsset);assert.equal(copied.length,1);
 await run(scope+'bank-chart-v20.js?v=232');assert.equal(network.length,1);
 await run(scope+'index.html','navigate');assert.equal(network.length,2);
 console.log('VISIBLE_CHARTS_CACHE_V232_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
