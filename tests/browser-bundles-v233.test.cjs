'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {transform,bundle,groups}=require('../scripts/build-browser-bundles-v233.cjs');
const result=transform(),again=transform();
assert.equal(result.before-result.after,43);
assert.equal(result.after,result.before-43);
assert.equal(result.release,again.release);
assert.deepEqual([...result.assets], [...again.assets]);
for(const group of result.details){
 assert.ok(result.sw.includes(JSON.stringify(group.url)));
 const runtime=['startup','ledger'].includes(group.id)?result.html:result.loader;
 assert.ok(runtime.includes(group.url));
 for(const name of group.files)assert.ok(!runtime.includes('./'+name+'?v='));
}
assert.match(result.html,/<script type="module" src="\.\/sync-v26\.js\?v=\d+"><\/script>/);
assert.match(result.html,/<script defer src="\.\/recovery-safety\.js\?v=\d+"><\/script>/);
assert.match(result.loader,/mobile-runtime-gate-v72\.js/);
assert.match(result.loader,/semantic-observer-guard-v71\.js/);
assert.match(result.loader,/mdc-pdf-import-v136\.js/);
// The visible build uses the same release declaration as the updater.
const buildBadgeScript = [...result.html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .find(match => match[1].includes('treasuryReleaseProofV288'))?.[1];
assert.ok(buildBadgeScript, 'visible build badge is present after bundling');
const releaseBuild = result.html.match(/name="treasury-build" content="(\d+)"/)?.[1];
assert.ok(releaseBuild, 'release build is present after bundling');
for (const build of [releaseBuild, String(Number(releaseBuild) + 1)]) {
  const badge = {style:{}};
  let element;
  const document = {
    readyState:'complete',
    querySelector(selector) {
      assert.equal(selector,'meta[name="treasury-build"]');
      return {content:build};
    },
    getElementById(id) { return id === 'treasuryReleaseProofV288' ? element : null; },
    createElement() { return badge; },
    body:{appendChild(node) { element=node; }},
    addEventListener() {}
  };
  vm.runInNewContext(buildBadgeScript,{document,window:{addEventListener(){}}});
  assert.ok(badge.textContent.startsWith('BUILD '+build+' |'));
}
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

// Exercise the actual generated worker across a content-hashed release update.
(async()=>{
 const handlers={},deleted=[],hits=[],network=[];
 const old='household-treasury-v233-bundles-previous',older='household-treasury-v232-old',obsolete='household-treasury-v231-old';
 const scope='https://example.test/app/',url=scope+result.details.find(x=>x.id==='ledger').url.slice(2);
 const response=()=>({ok:true,clone:response});
 const store=new Map();
 const caches={keys:async()=>[obsolete,older,old,result.release,'unrelated-cache'],delete:async k=>{deleted.push(k)},open:async()=>({match:async req=>store.get(req.url),put:async(req,res)=>store.set(req.url,res)}),match:async(req,{cacheName})=>{hits.push(cacheName);return cacheName===old&&req.url===url?response():undefined}};
 const worker=vm.createContext({self:{registration:{scope},clients:{claim:async()=>{}},addEventListener:(n,fn)=>handlers[n]=fn},caches,URL,location:{origin:'https://example.test'},fetch:async req=>{network.push(req.url);return response()},Response:{error:()=>({ok:false})}});
 vm.runInContext(result.sw,worker);
 let activation;handlers.activate({waitUntil:p=>activation=p});await activation;
 assert.deepEqual(deleted,[obsolete]);
 async function request(u,mode='cors'){let response;const pending=[];handlers.fetch({request:{url:u,method:'GET',mode},respondWith:p=>response=p,waitUntil:p=>pending.push(p)});await response;await Promise.all(pending)}
 await request(url);assert.equal(network.length,0);assert.deepEqual(hits,[old]);
 await request(scope+'not-in-release.js?v=233');assert.equal(network.length,1);assert.equal(hits.length,1);
 await request(scope+'index.html','navigate');assert.equal(network.length,2);
 console.log('BUNDLE_CACHE_UPGRADE_V234_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});

// The explicit update link also works while a previous worker serves its
// cached shell for the usual root URL. Keep user storage out of this flow.
(async()=>{
 const refresh=fs.readFileSync('refresh.html','utf8');
 const link=refresh.match(/id="latest" href="([^"]+)"/)?.[1];
 assert.match(link,/^\.\/%69ndex\.html\?fresh=\d+$/);
 const build=link.split('=').at(-1);
 assert.ok(result.html.includes('name="treasury-build" content="'+build+'"'));
 const script=refresh.match(/<script>([\s\S]*?)<\/script>/)[1];
 const target=new URL(link,'https://example.test/app/').href;
 for(const downloadable of [true,false]){
   let destination=null,registered=false,updated=false;
   const status={textContent:''};
   const state={ledger:'existing records'};
   const ctx={
     document:{getElementById:id=>id==='latest'?{href:target}:status},
     location:{replace:path=>{destination=path}},
     navigator:{serviceWorker:{register:async(path,options)=>{
       assert.equal(path,'./sw.js');
       assert.equal(options.updateViaCache,'none');
       registered=true;
       return {update:async()=>{updated=true}};
     }}},
     fetch:async(url,options)=>{
       assert.equal(url,target);
       assert.equal(options.cache,'no-store');
       return {ok:downloadable,text:async()=>result.html};
     },
     DOMParser:class{parseFromString(html){return {querySelector:s=>s.includes('content="'+build+'"')&&html.includes('name="treasury-build" content="'+build+'"')}}},
     localStorage:new Proxy(state,{get(){throw Error('Update cannot access stored records')}}),
     caches:new Proxy({},{get(){throw Error('Update cannot clear service-worker caches')}}),
     setTimeout:()=>0
   };
   await vm.runInNewContext(script,ctx);
   assert.equal(destination,downloadable?target:null);
   assert.equal(registered,downloadable);
   assert.equal(updated,downloadable);
   assert.equal(state.ledger,'existing records');
 }
 console.log('INSTALLED_APP_UPDATE_PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
