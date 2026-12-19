'use strict';
// Deployment-only consolidation. Keep the individual source files for reviews,
// regression tests, rollback, and direct source-mode development.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').slice(0,20);
const groups=[
 {id:'startup',kind:'html',files:['import-history-hotfix.js','event-yucho-v13.js','adhoc-events-v15.js','bank-chart-v20.js','cashflow-chart-v21.js']},
 {id:'ledger',kind:'html',files:['treasury-ledger-v145.js','expense-nature-rules-v152.js','purchase-usage-ledger-v157.js','personal-ledger-v186.js','manual-expense-delete-v192.js','expense-unified-v148.js','verified-correction-patch-v149.js','cycle-audit-reconciliation-v153.js','payment-reclass-patch-v159.js','repair-import-unified-v161.js','private-ledger-repair-v199.js','family-share-owner-v160.js']},
 {id:'imports',kind:'loader',files:['handoff-audit-readonly-v141.js','dcard-csv-import-v140.js','mdc-pdf-delta-v144.js','mdc-cross-source-reconcile-v166.js','structured-expense-import-v168.js','cross-source-audit-v201.js','receipt-bundle-import-v202.js','simple-expense-import-v213.js','expense-budget-metrics-v203.js','wife-personal-reference-v205.js','import-postedit-v229.js']},
 {"id":"master","kind":"loader","files":["storage-budget-v55.js","master-manager-v27.js","card-settings-unified-v77.js","import-engine-v28.js"]},
 {"id":"assets","kind":"loader","files":["asset-snapshot-v85.js","asset-chart-v100.js","date-normalizer-v75.js","mobile-import-v73.js","mufg-import-integrity-v65.js","phase2-reconcile-ui-v29.js","reimbursement-v35.js"]},
 {"id":"planning","kind":"loader","files":["planning-model-v79.js","planning-ui-v79.js","planning-model-v80.js","planning-ui-v80.js"]},
 {"id":"transfers","kind":"loader","files":["account-transfer-v83.js","account-transfer-actions-v84.js","revolving-payoff-cap-v87.js","card-settings-stability-v88.js"]},
 {"id":"reconcile","kind":"loader","files":["revolving-to-full-v97.js","cashflow-reconciliation-v102.js","cashflow-salary-canonical-v135.js","mdc-card-import-scope-v139.js"]}
];
const loaderName='sync-state-sanitizer-v22.js';
const quoteRe=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
function bundle(group,sources){
 // These reviewed modules are independent top-level IIFEs. Preserve their
 // inner scope, strict mode, order, and separate runtime-error isolation.
 // Do NOT include app.js, ESM, PDF engine, stack-sensitive observer guards,
 // or recovery diagnostics in these groups.
 return '/* Household Treasury: '+group.id+'; generated, do not edit. */\n'+group.files.map(name=>{
   const src=sources.get(name);
   const start=src.replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*/,'');
   assert.match(start,/^\(\s*(?:function\s*\(|\(\s*\)\s*=>)/,name+' must remain a self-contained IIFE');
   assert.match(src.trim(),/\}\)\(\);$/,name+' must end in the IIFE');
   assert.doesNotMatch(src,/\b(?:currentScript|document\.scripts|sourceURL)\b|\.stack\b|\bimport\s*\(/,name+' uses script identity or module loading; review before bundling');
   new vm.Script(src,{filename:name});
   return '/* '+name+' */\ntry {\n'+src+'\n;\n} catch (__treasuryBundleError) {\n  console.error('+JSON.stringify(name)+', __treasuryBundleError);\n  if (typeof globalThis.reportError === "function") globalThis.reportError(__treasuryBundleError);\n}\n';
 }).join('\n');
}
function transform(){
 let html=read('index.html'),loader=read(loaderName),sw=read('sw.js');
 const originalHtml=html,originalLoader=loader,originalSw=sw;
 const scripts=new Map(fs.readdirSync(root).filter(n=>n.endsWith('.js')).map(n=>[n,read(n)]));
 const assets=new Map(),details=[];
 for(const g of groups){
   const source=g.kind==='html'?html:loader;
   const matches=g.files.map(name=>{
     const pattern=g.kind==='html'
       ? '<script(?: defer)? src="\\./'+quoteRe(name)+'\\?v=\\d+"></script>'
       : "injectClassic\\('\\./"+quoteRe(name)+"\\?v=\\d+',\\s*'([^']+)'\\);";
     const found=[...source.matchAll(new RegExp(pattern,'g'))];
     assert.equal(found.length,1,'Expected exactly one source reference: '+name);
     return found[0];
   });
   for(let i=1;i<matches.length;i++){
     const prev=matches[i-1],cur=matches[i];
     assert.ok(cur.index>prev.index,'Module order changed: '+g.id);
     const gap=source.slice(prev.index+prev[0].length,cur.index);
     assert.match(gap,/^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*$/,'Non-contiguous scripts: '+g.id);
   }
   // Reject references to bundled script tags/markers from other runtime
   // code. This avoids silently disabling guards or feature readiness checks.
   for(let i=0;i<g.files.length;i++){
     const name=g.files[i],marker=matches[i][1];
     for(const [owner,src] of scripts){
       if(owner===loaderName||owner==='sw.js'||owner===name)continue;
       assert.ok(!src.includes(marker||'\u0000'),'External script marker dependency: '+owner+' -> '+name);
       // Quoted file-name references (including stack guards) must remain standalone.
       const fileRef=new RegExp("['\"\x60][^'\"\x60\\n]*"+quoteRe(name)+"[^'\"\x60\\n]*['\"\x60]");
       assert.ok(!fileRef.test(src),'External script-name dependency: '+owner+' -> '+name);
     }
   }
   const code=bundle(g,scripts),name='treasury-'+g.id+'-'+hash(code)+'.js',url='./'+name+'?v=233';
   new vm.Script(code,{filename:name});
   assets.set(name,code);
   const first=matches[0],last=matches.at(-1);
   const replacement=g.kind==='html'?'<script defer src="'+url+'"></script>':"injectClassic('"+url+"', 'data-household-bundle-"+g.id+"');";
   const output=source.slice(0,first.index)+replacement+source.slice(last.index+last[0].length);
   if(g.kind==='html')html=output;else loader=output;
   details.push({id:g.id,files:g.files,original:g.files.length,requests:1,bytes:Buffer.byteLength(code),url});
 }
 // The transformed loader has its own content-addressed URL; the original
 // versioned loader is kept for old clients and source-mode checks.
 const loaderAsset='treasury-loader-'+hash(loader)+'.js';
 const loaderUrl='./'+loaderAsset+'?v=233';
 assets.set(loaderAsset,loader);
 assert.match(html,/<script(?: defer)? src="\.\/sync-state-sanitizer-v22\.js\?v=\d+"><\/script>/);
 html=html.replace(/<script(?: defer)? src="\.\/sync-state-sanitizer-v22\.js\?v=\d+"><\/script>/,'<script defer src="'+loaderUrl+'"></script>');
 const newUrls=[...details.map(x=>x.url),loaderUrl];
 // Keep original CORE entries so older tabs and existing caches remain usable.
 assert.match(sw,/const CORE=\[/);
 sw=sw.replace('const CORE=[','const CORE=['+newUrls.map(x=>JSON.stringify(x)).join(',')+',');
 const baseline=originalSw.match(/const CACHE="([^"]+)";/)[1];
 const release=baseline.match(/^household-treasury-v\d+/)[0]+'-bundles-'+hash(html+loader+originalSw);
 sw=sw.replace(/const CACHE="[^"]+";/,'const CACHE="'+release+'";')
      .replace(/const LEGACY_CACHE="[^"]+";/,'const LEGACY_CACHE="'+baseline+'";');
 // Published bundle releases have hash-based names. Find the actual previous
 // cache instead of assuming that the checked-in source SW was deployed.
 // Limit retention to the newest two prior app caches; never touch other apps.
 const oldActivate='self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("household-treasury-v")&&k!==CACHE&&k!==LEGACY_CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));';
 assert.ok(sw.includes(oldActivate),'Review changed activation contract');
 sw=sw.replace(oldActivate,`const priorCaches=async()=>(await caches.keys()).filter(k=>k.startsWith("household-treasury-v")&&k!==CACHE).reverse().slice(0,2);
self.addEventListener("activate",e=>e.waitUntil((async()=>{
 const keep=new Set([CACHE,...await priorCaches()]);
 for(const k of await caches.keys())if(k.startsWith("household-treasury-v")&&!keep.has(k))await caches.delete(k);
 await self.clients.claim();
})()));`);
 const oldLookup='const old=await caches.match(req,{cacheName:LEGACY_CACHE});\n            if(old&&old.ok)return remember(cache,old);';
 assert.ok(sw.includes(oldLookup),'Review changed immutable lookup contract');
 sw=sw.replace(oldLookup,`for(const cacheName of await priorCaches()){
              const old=await caches.match(req,{cacheName});
              if(old&&old.ok)return remember(cache,old);
            }`);
 new vm.Script(sw,{filename:'sw.js'});
 for(const src of [html,loader])for(const match of src.matchAll(/\.\/[a-zA-Z0-9.-]+\.js\?v=\d+/g)){
   assert.ok(sw.includes(JSON.stringify(match[0])),'Missing published cache reference: '+match[0]);
   const name=match[0].slice(2).split('?')[0];
   assert.ok(assets.has(name)||fs.existsSync(path.join(root,name)),'Missing runtime asset '+name);
 }
 const count=(h,l)=>new Set([...h.matchAll(/<script[^>]+src="(\.\/[^"]+\.js\?v=\d+)"/g),...l.matchAll(/injectClassic\('(\.\/[^']+\.js\?v=\d+)'/g)].map(x=>x[1])).size;
 const before=count(originalHtml,originalLoader),after=count(html,loader);
 assert.equal(before-after,groups.reduce((n,g)=>n+g.files.length-1,0));
 return {html,loader,sw,assets,details,before,after,release};
}
function write(result){
 for(const [name,code] of result.assets)fs.writeFileSync(path.join(root,name),code);
 fs.writeFileSync(path.join(root,'index.html'),result.html);
 fs.writeFileSync(path.join(root,'sw.js'),result.sw);
}
if(require.main===module){
 const result=transform();
 console.log('BROWSER_BUNDLES_V233_PASS',JSON.stringify({before:result.before,after:result.after,release:result.release,groups:result.details.map(({id,original,requests,bytes})=>({id,original,requests,bytes}))}));
 if(process.argv.includes('--write'))write(result);
}
module.exports={transform,bundle,groups};
