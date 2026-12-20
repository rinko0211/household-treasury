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
    if(ensureUi())window.householdPlanningUiV79?.renderDashboard79?.();
  }
  function boot(){
    renderDashboard();
    window.addEventListener('treasury:pagechange',e=>{if(e?.detail?.page==='dashboard')renderDashboard()});
    window.renderDashboardV39=renderDashboard;
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else setTimeout(boot,0);
})();
