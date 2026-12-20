(() => {
  if (window.__dashboardBankV81) return;
  window.__dashboardBankV81 = true;

  const $ = id => document.getElementById(id);
  const stateNow = () => (window.getTreasuryStateRaw || window.getTreasuryState)?.() || {};
  const yen = n => new Intl.NumberFormat('ja-JP', {style:'currency', currency:'JPY', maximumFractionDigits:0}).format(Number(n) || 0);
  const norm = s => String(s ?? '').normalize('NFKC').replace(/[\s　]+/g, '').toUpperCase();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  let timer = null;

  function keyOf(source) {
    const s = norm(source);
    if (!s) return null;
    if (s.includes('SECURITIES') || s.includes('証券')) return null;
    if (s.includes('RAKUTENBANK') || s.includes('楽天銀行')) return 'rakuten';
    if (s.includes('YUCHO') || s.includes('ゆうちょ') || s.includes('郵貯')) return 'yucho';
    if (s.includes('BANK') || s.includes('銀行')) return 'other';
    return null;
  }

  const labels = {rakuten:'楽天銀行', yucho:'ゆうちょ', other:'その他銀行'};

  function balances() {
    const st = stateNow();
    const latest = {};
    (st.cashTransactions || []).forEach((t, i) => {
      const key = keyOf(t.source);
      if (!key || t.balance_after === null || t.balance_after === '' || !Number.isFinite(Number(t.balance_after)) || !t.date) return;
      const cand = {key, label:labels[key], value:Number(t.balance_after), date:String(t.date), source:String(t.source || ''), index:i};
      const cur = latest[key];
      if (!cur || cand.date > cur.date || (cand.date === cur.date && cand.index > cur.index)) latest[key] = cand;
    });
    const rows = ['rakuten','yucho','other'].map(key => latest[key]).filter(Boolean);
    return {rows, sum:rows.reduce((a, x) => a + x.value, 0), cash:Number(st.settings?.cash) || 0};
  }

  // Balance calculation remains available to other pages.
  window.householdDashboardBankV81={balances,render:()=>{}};
})();
