// supersedes household-treasury-v115-actual-income-authority
// supersedes household-treasury-v114-unified-transactions
// supersedes household-treasury-v113-ui-consolidation
// supersedes household-treasury-v112-ui-consolidation
// supersedes household-treasury-v111-ui-consolidation
// supersedes household-treasury-v110-ui-consolidation
// supersedes household-treasury-v109-household-categories
// supersedes household-treasury-v108-transaction-reclassify
// supersedes household-treasury-v107-expense-drilldown
// supersedes household-treasury-v106-cash-expense-analytics
// supersedes household-treasury-v105-current-balance-authority
// supersedes household-treasury-v104-event-history-reconcile
// supersedes household-treasury-v103-load-reconcile
// supersedes household-treasury-v102-bank-reconciliation
// supersedes household-treasury-v101-cashflow-rollover
// regression-compat: household-treasury-v101-cashflow-rollover
// supersedes household-treasury-v100-asset-history-chart
// regression-compat: household-treasury-v100-asset-history-chart
// regression-compat: household-treasury-v99-imported-balance-authority
// regression-compat: household-treasury-v99-imported-balance-authority
// regression-compat: household-treasury-v98-actual-revolving-payoff
// regression-compat: household-treasury-v97-revolving-to-full
// regression-compat: household-treasury-v96-rakuten-card-cycle
// regression-compat: household-treasury-v95-card-master-baseline
// regression-compat: household-treasury-v94-card-baseline-floor
// regression-compat: household-treasury-v93-final-cashflow-card-authority
// regression-compat: household-treasury-v92-card-forecast-authority
// regression-compat: household-treasury-v91-core-authority
// regression-compat: household-treasury-v90-card-forecast-detail
// regression-compat: household-treasury-v89-mobile-90-day-default
// regression-compat: household-treasury-v88-card-settings-stability
// regression-compat: household-treasury-v87-revolving-payoff-cap
// regression-compat: household-treasury-v86-card-consistency
// regression-compat: household-treasury-v85-asset-snapshot
// regression-compat: household-treasury-v84-transfer-actions
// regression-compat: household-treasury-v83-account-transfer
// regression-compat: household-treasury-v82-liquidity-flow
// regression-compat: household-treasury-v81-card-cycle-bank-dashboard
// regression-compat: household-treasury-v80-annual-baseline
// regression-compat: household-treasury-v79-planning-stability
// regression-compat: household-treasury-v77-card-settings
const CACHE="household-treasury-v274-offline-shell";
const LEGACY_CACHE="household-treasury-v262-fast-shell";
const CORE=["./runtime-readiness-v270.js?v=273","./index.html","./manifest.webmanifest","./app.js?v=273","./semantic-model-v47.js?v=246","./cash-expense-analytics-v106.js?v=178","./cash-card-reclass-v178.js?v=193","./card-cash-reclass-v179.js?v=193","./semantic-ui-v48.js?v=273","./payment-reclass-patch-v159.js?v=161","./repair-import-unified-v161.js?v=161","./cross-source-audit-v201.js?v=245","./receipt-bundle-import-v202.js?v=209","./simple-expense-import-v213.js?v=230","./import-postedit-v229.js?v=273","./wife-personal-reference-v205.js?v=205","./expense-budget-metrics-v203.js?v=204","./private-ledger-repair-v199.js?v=201","./family-share-owner-v160.js?v=222","./family/index.html","./family/kokeshi-home-v172.png","./family/family.css?v=224","./family/family.js?v=224","./import-history-hotfix.js?v=273","./event-yucho-v13.js?v=14","./adhoc-events-v15.js?v=16","./bank-chart-v20.js?v=232","./cashflow-chart-v21.js?v=273","./recovery-safety.js?v=127","./sync-state-sanitizer-v22.js?v=273","./storage-budget-v55.js?v=124","./master-manager-v27.js?v=110","./card-settings-unified-v77.js?v=171","./import-engine-v28.js?v=249","./csv-parser-v73.js?v=73","./asset-snapshot-v85.js?v=85","./asset-chart-v100.js?v=100","./date-normalizer-v75.js?v=75","./mobile-import-v73.js?v=244","./mufg-import-integrity-v65.js?v=65","./phase2-reconcile-ui-v29.js?v=29","./reimbursement-v35.js?v=35","./mobile-runtime-gate-v72.js?v=72","./future-planner-v37.js?v=37","./forecast-v38.js?v=273","./dashboard-v39.js?v=273","./cashflow-integration-v41.js?v=273","./payment-routing-v42.js?v=42","./fixed-master-unified-v43.js?v=171","./kabu-card-v44.js?v=199","./settings-ux-v45.js?v=180","./card-autolink-v46.js?v=46","./observer-guard-v50.js?v=50","./mufg-card-semantics-v75.js?v=75","./semantic-observer-guard-v71.js?v=185","./semantic-review-stability-v76.js?v=76","./card-identity-v51.js?v=51","./card-forecast-v49.js?v=226","./settings-reactive-v53.js?v=53","./settings-list-integrity-v54.js?v=54","./rakuten-billing-v56.js?v=110","./card-import-corrections-v73.js?v=114","./rakuten-enavi-v74.js?v=74","./integrity-hotfix-v57.js?v=57","./bonus-allocation-v58.js?v=273","./bonus-allocation-target-fix-v58.js?v=58","./mobile-cashflow-v59.js?v=116","./mobile-host-v70.js?v=273","./occurrence-card-bridge-v65.js?v=65","./audit-hardening-v65.js?v=65","./revolving-card-v66.js?v=66","./bonus-modal-stability-v67.js?v=67","./mobile-interaction-v70.js?v=273","./card-cashflow-edit-v75.js?v=91","./desktop-interaction-v69.js?v=273","./tab-router-v71.js?v=71","./planning-model-v79.js?v=246","./planning-ui-v79.js?v=273","./planning-model-v80.js?v=225","./planning-ui-v80.js?v=246","./card-cycle-v81.js?v=268","./card-cashflow-authority-v256.js?v=256","./card-cycle-ui-v81.js?v=97","./dashboard-bank-v81.js?v=273","./card-event-consistency-v86.js?v=255","./account-transfer-v83.js?v=273","./account-transfer-actions-v84.js?v=84","./revolving-payoff-cap-v87.js?v=87","./card-settings-stability-v88.js?v=88","./card-baseline-floor-v94.js?v=269","./revolving-to-full-v97.js?v=225","./cashflow-reconciliation-v102.js?v=273","./cashflow-salary-canonical-v135.js?v=247","./treasury-ledger-v145.js?v=239","./expense-nature-rules-v152.js?v=159","./purchase-usage-ledger-v157.js?v=251","./personal-ledger-v186.js?v=248","./manual-expense-delete-v192.js?v=192","./expense-unified-v148.js?v=274","./verified-correction-patch-v149.js?v=161","./cycle-audit-reconciliation-v153.js?v=161","./expense-unified-v148.css?v=254","./mdc-card-import-scope-v139.js?v=139","./dcard-csv-import-v140.js?v=141","./mdc-pdf-delta-v144.js?v=273","./mdc-cross-source-reconcile-v166.js?v=192","./structured-expense-import-v168.js?v=192","./ui-modern-v169.css?v=273","./handoff-audit-readonly-v141.js?v=141","./mdc-pdf-import-v136.js?v=245","./vendor/pdfjs/pdf.min.mjs?v=137","./vendor/pdfjs/pdf.worker.min.mjs?v=137","./vendor/pdfjs/cmaps/Adobe-Japan1-UCS2.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-0.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-1.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-2.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-3.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-4.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-5.bcmap","./vendor/pdfjs/cmaps/Adobe-Japan1-6.bcmap","./vendor/pdfjs/cmaps/UniJIS-UCS2-H.bcmap","./vendor/pdfjs/cmaps/UniJIS-UTF16-H.bcmap","./vendor/pdfjs/cmaps/90ms-RKSJ-H.bcmap","./revolving-actual-payoff-v98.js?v=255","./card-master-baseline-v95.js?v=95","./card-cycle-defaults-v96.js?v=255","./vendor/supabase-js-2.105.0.umd.js?v=258","./sync-v26.js?v=261","./sync-v24.js?v=258","./icons/icon.svg"];
// Under slow connections, avoid competing with encrypted synchronization by fetching
// 100+ bundled JS/CSS/PDF assets during PWA installation. The remaining files are
// cached when actually requested through the normal fetch handler.
const PRECACHE=CORE.filter(path=>
  path==="./index.html"||path==="./manifest.webmanifest"||path==="./icons/icon.svg"||
  path.startsWith("./app.js?")||path.startsWith("./sync-v24.js?")||
  path.startsWith("./sync-v26.js?")||path.startsWith("./vendor/supabase-js-2.105.0.umd.js?")||path.startsWith("./ui-modern-v169.css?")||
  path.startsWith("./expense-unified-v148.css?")
);
self.addEventListener("install",e=>{
  const files=PRECACHE.map(path=>path==="./index.html"
    ?new Request(new URL(path,self.registration.scope),{cache:"reload"})
    :path);
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(files)).then(()=>self.skipWaiting()));
});
// Keep only the immediately preceding release as a source of unchanged,
// exact-version immutable assets. Never use old HTML or unversioned files.
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("household-treasury-v")&&k!==CACHE&&k!==LEGACY_CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Immutable versioned JS/CSS: cache first. Navigation: network first.
self.addEventListener("fetch",e=>{
  const req=e.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin!==location.origin)return;
  const remember=(cache,resp)=>{
    if(resp&&resp.ok){const copy=resp.clone();e.waitUntil(cache.put(req,copy).catch(()=>{}))}
    return resp;
  };
  if(req.mode==="navigate"){
    e.respondWith(caches.open(CACHE).then(async cache=>{
      const scope=new URL(self.registration.scope);
      const shell=url.pathname===scope.pathname||url.pathname===scope.pathname+"index.html";
      if(shell){
        // An installed shortcut can be controlled by yesterday's worker.
        // Revalidate the live HTML before using this worker's offline shell.
        try {
          const response=await fetch(req,{cache:url.searchParams.has("release")?"no-store":"no-cache"});
          if(response.ok)return response;
        } catch {}
        return await cache.match("./index.html")||Response.error();
      }
      return fetch(req,{cache:"no-cache"}).then(resp=>remember(cache,resp))
        .catch(async()=>await cache.match(req)||Response.error());
    }));
    return;
  }
  const immutable=url.searchParams.has("v")&&/\.(?:js|mjs|css)$/.test(url.pathname);
  if(immutable){
    e.respondWith(caches.open(CACHE).then(cache=>
      cache.match(req).then(async hit=>{
        if(hit)return hit;
        // Exact URL (including version) and current release allowlist only.
        // Changed modules have a new version and cannot be served from v230.
        const allowed=CORE.some(path=>new URL(path,self.registration.scope).href===url.href);
        if(allowed){
          try{
            const old=await caches.match(req,{cacheName:LEGACY_CACHE});
            if(old&&old.ok)return remember(cache,old);
          }catch{}
        }
        return fetch(req).then(resp=>remember(cache,resp));
      })
    ));
    return;
  }
  e.respondWith(caches.open(CACHE).then(cache=>
    fetch(req).then(resp=>remember(cache,resp)).catch(async()=>await cache.match(req)||Response.error())
  ));
});
