(() => {
  const CARD_ID='dashboardPhase8V39';
  const $=id=>document.getElementById(id);

  function ensureUi(){
    if($(CARD_ID))return true;
    const grid=document.querySelector('#dashboard .grid');
    if(!grid)return false;
    const card=document.createElement('div');
    card.id=CARD_ID;
    card.className='card full';
    card.innerHTML='<div class="title">家計ダッシュボード</div><div class="grid" style="margin-top:12px"></div>';
    grid.prepend(card);
    return true;
  }
  // Remove obsolete presentation cards only; never touch the forecast model
  // or the dedicated three-scenario bank chart on the cashflow page.
  function pruneLegacyPanels(){
    const dashboard=$('dashboard');
    const cashflow=$('cashflow');
    const oldTitles=/実質余裕フロー|資金繰りサマリー/;
    const oldTags=/\bv105\b/i;
    for(const root of [dashboard,cashflow]){
      if(!root)return;
      for(const card of root.querySelectorAll('.card')){
        if(card.id==='cashflowForecastChartV21'||card.id==='dashboardPhase8V39')continue;
        const title=card.querySelector(':scope > .title, :scope > div > .title');
        const label=title?.textContent?.trim()||'';
        if(oldTitles.test(label)||oldTags.test(label)||
           (/Phase\s*7/i.test(label)&&/資金繰り予測/.test(label))||
           (root===dashboard&&/^銀行残高(?:\s|$)/.test(label))){
          card.remove();
        }
      }
    }
  }
  function renderDashboard(){
    if(!$('dashboard')?.classList?.contains('active')||!ensureUi())return;
    window.householdPlanningUiV79?.renderDashboard79?.();
    pruneLegacyPanels();
    const grid=$(CARD_ID)?.querySelector('.grid');
    if(!grid)return;
    // Retain exactly the two planning panels and the independently managed
    // bonus-usage card. Remove retired cards instead of hiding them.
    for(const node of [...grid.children]){
      if(node.id==='dashboardPlanningV79'){
        node.hidden=false;
        node.style.removeProperty('display');
      }else node.remove();
    }
    // The full bonus reservation editor is a separate home card. Do not keep\n    // an empty legacy bonus-summary tile inside the Phase 8 grid.\n    const planning=$('dashboardPlanningV79');
    if(planning){
      for(const node of [...planning.children]){
        if(!node.querySelector('#dashAnnualV79')&&!node.querySelector('#dashFlowV79'))
          node.remove();
      }
    }
  }
  function boot(){
    renderDashboard();
    window.addEventListener('treasury:pagechange',e=>{if(e?.detail?.page==='dashboard')renderDashboard()});
    window.renderDashboardV39=renderDashboard;
    document.addEventListener('click',e=>{if(e.target.closest?.('[data-page="dashboard"],[data-page="cashflow"]'))setTimeout(pruneLegacyPanels,180)});
    window.addEventListener('pageshow',()=>setTimeout(pruneLegacyPanels,200));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
  else setTimeout(boot,0);
})();
