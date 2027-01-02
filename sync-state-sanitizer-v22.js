(() => {
  const originalGet = window.getTreasuryState;
  if (typeof originalGet !== 'function') return;

  // v70 phase 2: data/model compatibility remains, but legacy hidden UI boots are disabled.
  window.__householdConsolidatedUiV70 = true;
  window.__householdRuntimeRelease = 'v126';

  const DERIVED_KEYS = new Set([
    'updatedAt',
    'bankBalanceAsOf',
    'bankInstitutionBalances',
    'bankAccountBalances',
    // Rebuilt locally from canonical bank/events data. Syncing these fields causes
    // timestamp/derived-state churn and false dirty/conflict detection across devices.
    'cashflowReconciliationV102',
    'cashflowRolloverV101',
    'recoveredCanonicalEvidenceV104'
  ]);

  function sanitize(obj) {
    const out = structuredClone(obj || {});
    for (const k of DERIVED_KEYS) delete out[k];
    return out;
  }

  function fingerprint(obj) {
    const s = JSON.stringify(obj);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  const raw = originalGet();
  const comparable = sanitize(raw);
  const rawUpdatedAt = Date.parse(raw?.updatedAt || '');

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith('householdTreasurySyncMeta:')) continue;
      let meta;
      try { meta = JSON.parse(localStorage.getItem(key) || 'null'); } catch { continue; }
      if (!meta || meta.fingerprintVersion === 2) continue;

      const syncedAt = Date.parse(meta.syncedAt || '');
      const noUserSaveAfterLastSync = Number.isFinite(syncedAt) && (!Number.isFinite(rawUpdatedAt) || rawUpdatedAt <= syncedAt + 2000);
      if (!noUserSaveAfterLastSync) continue;

      meta.syncedFingerprint = fingerprint(comparable);
      meta.fingerprintVersion = 2;
      meta.migratedAt = new Date().toISOString();
      localStorage.setItem(key, JSON.stringify(meta));
    }
  } catch {}

  window.getTreasuryState = () => sanitize(originalGet());
  window.getTreasuryStateRaw = () => originalGet();

  function injectClassic(src, marker){
    if (document.querySelector(`script[${marker}]`)) return;
    const script = document.createElement('script');
    script.src = src;
    script.async = false;
    script.setAttribute(marker, '1');
    document.head.appendChild(script);
  }

  injectClassic('./storage-budget-v55.js?v=124', 'data-household-storage-budget-v55');
  injectClassic('./master-manager-v27.js?v=110', 'data-household-master-v27');
  injectClassic('./card-settings-unified-v77.js?v=171', 'data-household-card-settings-unified-v77');
  injectClassic('./import-engine-v28.js?v=249', 'data-household-import-v28');
  injectClassic('./csv-parser-v73.js?v=73', 'data-household-csv-parser-v73');
  injectClassic('./asset-snapshot-v85.js?v=85', 'data-household-asset-snapshot-v85');
  // v100 renders imported assetSnapshots directly on Wealth; no manual monthly snapshot required.
  injectClassic('./asset-chart-v100.js?v=300', 'data-household-asset-chart-v100');
  injectClassic('./date-normalizer-v75.js?v=75', 'data-household-date-normalizer-v75');
  injectClassic('./mobile-import-v73.js?v=244', 'data-household-mobile-import-v73');
  injectClassic('./mufg-import-integrity-v65.js?v=65', 'data-household-mufg-import-v65');
  injectClassic('./phase2-reconcile-ui-v29.js?v=29', 'data-household-reconcile-v29');
  // v34 expense-scope UI/normalizer retired in v65. Semantic v47 is the canonical migration/classification layer.
  injectClassic('./reimbursement-v35.js?v=35', 'data-household-reimbursement-v35');
  injectClassic('./mobile-runtime-gate-v72.js?v=72', 'data-household-mobile-runtime-gate-v72');
  // v36 annual-reserve UI retired in v65. v48/v59 are canonical; v65 preserves the paid action there.
  injectClassic('./future-planner-v37.js?v=37', 'data-household-future-planner-v37');
  injectClassic('./forecast-v38.js?v=273', 'data-household-forecast-v38');
  injectClassic('./dashboard-v39.js?v=290', 'data-household-dashboard-v39');
  // v40 review center retired in v65. Semantic v47/v48 own review rules and review UI.
  injectClassic('./cashflow-integration-v41.js?v=273', 'data-household-cashflow-integration-v41');
  injectClassic('./payment-routing-v42.js?v=42', 'data-household-payment-routing-v42');
  injectClassic('./fixed-master-unified-v43.js?v=171', 'data-household-fixed-master-unified-v43');
  injectClassic('./kabu-card-v44.js?v=199', 'data-household-kabu-card-v44');
  injectClassic('./settings-ux-v45.js?v=180', 'data-household-settings-ux-v45');
  injectClassic('./card-autolink-v46.js?v=46', 'data-household-card-autolink-v46');
  injectClassic('./observer-guard-v50.js?v=50', 'data-household-observer-guard-v50');
  injectClassic('./semantic-model-v47.js?v=301', 'data-household-semantic-model-v47');
  // v107: explicit NORMAL/SPECIAL -> category -> raw-detail drilldown. Does not alter bank/current balances.
  injectClassic('./cash-expense-analytics-v106.js?v=178', 'data-household-cash-expense-analytics-v106');
  injectClassic('./mufg-card-semantics-v75.js?v=75', 'data-household-mufg-card-semantics-v75');
  injectClassic('./semantic-observer-guard-v71.js?v=185', 'data-household-semantic-observer-guard-v71');
  injectClassic('./cash-card-reclass-v178.js?v=193', 'data-household-cash-card-reclass-v178');
  injectClassic('./card-cash-reclass-v179.js?v=193', 'data-household-card-cash-reclass-v179');
  injectClassic('./semantic-ui-v48.js?v=308', 'data-household-semantic-ui-v48');
  injectClassic('./semantic-review-stability-v76.js?v=76', 'data-household-semantic-review-stability-v76');
  injectClassic('./card-identity-v51.js?v=51', 'data-household-card-identity-v51');
  injectClassic('./card-forecast-v49.js?v=226', 'data-household-card-forecast-v49');
  // v52 card settings UI retired in v77. Phase 1 household master is the sole card settings owner.
  injectClassic('./settings-reactive-v53.js?v=308', 'data-household-settings-reactive-v53');
  injectClassic('./settings-list-integrity-v54.js?v=308', 'data-household-settings-list-integrity-v54');
  injectClassic('./rakuten-billing-v56.js?v=110', 'data-household-rakuten-billing-v56');
  injectClassic('./card-import-corrections-v73.js?v=114', 'data-household-card-import-corrections-v73');
  injectClassic('./rakuten-enavi-v74.js?v=74', 'data-household-rakuten-enavi-v74');
  injectClassic('./integrity-hotfix-v57.js?v=57', 'data-household-integrity-hotfix-v57');
  injectClassic('./bonus-allocation-v58.js?v=281', 'data-household-bonus-allocation-v58');
  injectClassic('./bonus-allocation-target-fix-v58.js?v=58', 'data-household-bonus-allocation-target-fix-v58');
  injectClassic('./mobile-cashflow-v59.js?v=116', 'data-household-mobile-cashflow-v59');
  // v60 row renderer retired in v70 phase 1. It competed for the mobile rows host.
  injectClassic('./mobile-host-v70.js?v=273', 'data-household-mobile-host-v70');
  // v62/v63/v64 UI layers are retired. Data compatibility is owned by v65+ model layers.
  injectClassic('./occurrence-card-bridge-v65.js?v=65', 'data-household-occurrence-card-v65');
  injectClassic('./audit-hardening-v65.js?v=65', 'data-household-audit-hardening-v65');
  injectClassic('./revolving-card-v66.js?v=66', 'data-household-revolving-card-v66');
  injectClassic('./bonus-modal-stability-v67.js?v=67', 'data-household-bonus-modal-v67');
  // v68 mobile owner retired in v70 phase 2. v70 remains the single mobile interaction owner; v78 only changes its row presentation.
  injectClassic('./mobile-interaction-v70.js?v=309', 'data-household-mobile-interaction-v70');
  injectClassic('./card-cashflow-edit-v75.js?v=309', 'data-household-card-cashflow-edit-v75');
  if (window.matchMedia?.('(min-width:821px)').matches) injectClassic('./desktop-interaction-v69.js?v=309', 'data-household-desktop-interaction-v69');
  injectClassic('./tab-router-v71.js?v=71', 'data-household-tab-router-v71');
  // v161: old v130 expense renderer retired; v148 unified hub is the sole expense screen.
  // v79/v80 provide card baseline and component models; v94 is the final baseline-floor authority.
  injectClassic('./planning-model-v79.js?v=246', 'data-household-planning-model-v79');
  injectClassic('./planning-ui-v79.js?v=273', 'data-household-planning-ui-v79');
  injectClassic('./planning-model-v80.js?v=225', 'data-household-planning-model-v80');
  injectClassic('./planning-ui-v80.js?v=308', 'data-household-planning-ui-v80');
  // v81 is the card-cycle authority and restores bank balances to the planning dashboard.
  injectClassic('./card-cycle-v81.js?v=309', 'data-household-card-cycle-v81');
  // v97 preserves unsaved draft card selections in annual/fixed editors.
  injectClassic('./card-cycle-ui-v81.js?v=311', 'data-household-card-cycle-ui-v81');
  injectClassic('./dashboard-bank-v81.js?v=273', 'data-household-dashboard-bank-v81');
  // v86 augments the existing v75 editor; v94 normalizes the final amount policy.
  injectClassic('./card-event-consistency-v86.js?v=309', 'data-household-card-event-consistency-v86');
  // v82 keeps only the import-review cleanup. Its one-off repayment flow UI is retired by the generic v83 account-transfer model.
  // v99: imported transaction-after/snapshot balances are authoritative; manual balances are fallback seeds only.
  injectClassic('./account-transfer-v83.js?v=282', 'data-household-account-transfer-v83');
  // v84 adds direct edit/cancel actions to generated transfer events without adding another row renderer.
  injectClassic('./account-transfer-actions-v84.js?v=84', 'data-household-account-transfer-actions-v84');
  // v87 is the revolving forecast cap: known balance reaches zero => no further monthly revolving payment rows.
  injectClassic('./revolving-payoff-cap-v87.js?v=87', 'data-household-revolving-payoff-cap-v87');
  // v88 autosaves closing/baseline fields before v81/v79 can redraw them and repairs d-card baseline defaults.
  injectClassic('./card-settings-stability-v88.js?v=88', 'data-household-card-settings-stability-v88');
  // v226: standard floor versus posted card purchases PLUS explicitly planned annual special buys; never add unposted ordinary fixed costs.
  injectClassic('./card-baseline-floor-v94.js?v=309', 'data-household-card-baseline-floor-v94');
  // v97: JAL/DC with a known revolving payoff automatically use full-payment forecasting for spends on/after the projected payoff date.
  injectClassic('./revolving-to-full-v97.js?v=225', 'data-household-revolving-to-full-v97');
  // v102: imported balance_after is the actual current balance. Elapsed plans after the last import stay unverified and affect forecast only.
  injectClassic('./cashflow-reconciliation-v102.js?v=273', 'data-household-cashflow-reconciliation-v102');
  // v135: final salary authority after all forecast wrappers; prevents partial salary deposits suppressing payroll.
  injectClassic('./cashflow-salary-canonical-v135.js?v=247', 'data-household-salary-canonical-v135');
  // v139: scope MDC statement purchases by physical card, not generic JAL card name.
  injectClassic('./mdc-card-import-scope-v139.js?v=139', 'data-household-mdc-card-scope-v139');
  injectClassic('./card-cashflow-authority-v256.js?v=256', 'data-household-card-cashflow-authority-v256');
  // v136: parse validated MDC card PDF locally, preview, then route through existing card CSV importer.
  injectClassic('./mdc-pdf-import-v136.js?v=245', 'data-household-mdc-pdf-import-v136');
  // v140: d-card statement CSV has its own validated ingestion and economic categories.
  // Preserve the legacy MUFG/JAL parser for every other card statement.
  // v141: opt-in read-only audit for handoff QA; no canonical state mutation.
  injectClassic('./handoff-audit-readonly-v141.js?v=141', 'data-household-handoff-audit-v141');
  injectClassic('./dcard-csv-import-v140.js?v=141', 'data-household-dcard-csv-v140');
  // v144: final PDF statement delta resolver; must load after all CSV wrappers.
  injectClassic('./mdc-pdf-delta-v144.js?v=301', 'data-household-mdc-pdf-delta-v144');
  injectClassic('./mdc-cross-source-reconcile-v166.js?v=192', 'data-household-mdc-cross-source-v166');
  // v168: final owner of structured receipt CSV, after other CSV/PDF wrappers.
  injectClassic('./structured-expense-import-v168.js?v=192', 'data-household-structured-expense-v168');
  // v201: conservative all-source reconciliation audit, loaded after CSV/PDF wrappers.
  injectClassic('./cross-source-audit-v201.js?v=245', 'data-household-cross-source-audit-v201');
  // v202: read the three receipt / detail / provisional shopping CSVs after existing providers.
  injectClassic('./receipt-bundle-import-v202.js?v=209', 'data-household-receipt-bundle-v202');
  // v213: a standalone, editable generic expense CSV import (never a forged card statement).
  injectClassic('./simple-expense-import-v213.js?v=301', 'data-household-simple-expense-v213');
  // v203: independent budget metrics for the expense summary.
  injectClassic('./expense-budget-metrics-v203.js?v=304','data-household-expense-budget-v203');
  // v205: wife-only reference view, direct toggles, and reversible payment evidence.
  injectClassic('./wife-personal-reference-v205.js?v=205','data-household-wife-reference-v205');
  // v229: show newly imported transactions and reuse exactly the same 支出 editor.
  // Keep last so that every provider's importOne wrapper is already installed.
  injectClassic('./import-postedit-v229.js?v=301','data-household-import-postedit-v229');
  // v92/v93 exact d-card overlay retired in v94.
})();
