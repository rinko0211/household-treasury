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
  function renderDashboard(){
    if(!$('dashboard')?.classList?.contains('active')||!ensureUi())return;
    window.householdPlanningUiV79?.renderDashboard79?.();
    const grid=$(CARD_ID)?.querySelector('.grid');
    if(!grid)return;
    // Retain exactly the two planning panels and the independently managed
    // bonus-usage card. Remove retired cards instead of hiding them.
    for(const node of [...grid.children]){
      if(node.id==='dashboardPlanningV79'||node.id==='bonusDashboardV58'){
        node.hidden=false;
        node.style.removeProperty('display');
      }else node.remove();
    }
    const planning=$('dashboardPlanningV79');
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
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
  else setTimeout(boot,0);
})();
