(() => {
  const CARD_ID='dashboardPhase8V39';
  const $=id=>document.getElementById(id);

  function ensureUi(){
    if($(CARD_ID))return true;const grid=document.querySelector('#dashboard .grid');if(!grid)return false;
    const card=document.createElement('div');card.id=CARD_ID;card.className='card full';
    card.innerHTML='<div class="title">家計ダッシュボード</div><div class="grid" style="margin-top:12px"></div>';
    grid.prepend(card);
    return true;
  }
  function renderDashboard(){
    if(!$('dashboard')?.classList?.contains('active'))return;
    if(!ensureUi())return;
    window.householdPlanningUiV79?.renderDashboard79?.();
    // Phase 8 is limited to the two requested panels. Keep DOM nodes and
    // handlers intact; only hide legacy panels injected by other modules.
    const phaseGrid=$(CARD_ID)?.querySelector('.grid');
    const planning=$('dashboardPlanningV79');
    if(phaseGrid&&planning){
      for(const node of [...phaseGrid.children]){
        if(node===planning)continue;
        node.hidden=true;
        node.style.setProperty('display','none','important');
      }
      for(const node of [...planning.children]){
        const keep=!!(node.querySelector('#dashAnnualV79')||node.querySelector('#dashFlowV79'));
        node.hidden=!keep;
        if(!keep)node.style.setProperty('display','none','important');
      }
    }
  }
  function boot(){
    renderDashboard();
    window.addEventListener('treasury:pagechange',e=>{if(e?.detail?.page==='dashboard')renderDashboard()});
    window.renderDashboardV39=renderDashboard;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else setTimeout(boot,0);
})();
