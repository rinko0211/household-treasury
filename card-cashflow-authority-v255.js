(() => {
  if (window.__cardCashflowAuthorityV255) return;
  window.__cardCashflowAuthorityV255 = true;

  const stateNow = () => (window.getTreasuryStateRaw || window.getTreasuryState)?.() || {};
  const norm = s => String(s ?? '').normalize('NFKC').replace(/[\s　()（）［］\[\]・\-_/\.]/g, '').toUpperCase();
  const sameCard = (a,b) => {
    const api = window.householdCardCycleV81;
    try { return api?.sameCard?.(a,b) ?? norm(a) === norm(b); }
    catch { return norm(a) === norm(b); }
  };
  const fullCards = st => (st.masters?.cards || []).filter(c => c.active !== false &&
    String(c.paymentMode || c.payment_mode || 'FULL').toUpperCase() !== 'REVOLVING');
  const isEstimate = r => String(r?.type || '').toUpperCase() === 'CARD_ESTIMATE' ||
    String(r?.source || '').toLowerCase().startsWith('card_estimate');
  const rowCard = r => r.card || String(r.name || '').replace(/\s*(見込請求|月別補正).*$/, '');

  function reconcileRows(input,days=90) {
    const rows=Array.isArray(input)?input:[],api=window.householdCardCycleV81;
    if(typeof api?.buildPlan!=='function')return rows;
    const cards=fullCards(stateNow());
    if(!cards.length)return rows;
    // The cycle plan applies the ordinary card baseline and adds posted/planned
    // special purchases. Later legacy wrappers may have replaced it with a
    // special-only estimate, so rebuild just these FULL card estimates here.
    const base=rows.filter(r=>!isEstimate(r)||!cards.some(c=>sameCard(c.name,rowCard(r))));
    const authoritative=api.buildPlan(days).rows.filter(r=>cards.some(c=>sameCard(c.name,rowCard(r))));
    return [...base,...authoritative].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||
      String(a.name||'').localeCompare(String(b.name||''),'ja'));
  }

  if(typeof generated==='function'){
    const previous=generated;
    generated=function generatedCardCashflowAuthorityV255(days=90){return reconcileRows(previous(days),days);};
  }
  window.householdCardCashflowAuthorityV255={reconcileRows};
})();
