(() => {
  if (window.__planningUiV80) return;
  window.__planningUiV80 = true;

  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const yen=n=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
  const stateNow=()=> (window.getTreasuryStateRaw||window.getTreasuryState)?.()||{};
  let timer=null;

  function patchDashboard(){
    const root=$('dashboardPlanningV79');if(!root)return;for(const t of root.querySelectorAll('.title'))if(t.textContent.includes('年払い・ボーナス使途'))t.childNodes[0].textContent='年間特別費・ボーナス使途';
    root.querySelectorAll('th').forEach(th=>{if(th.textContent.trim()==='年払い積立')th.textContent='年間特別費積立'});
  }
  function renderBaselinePreview(){
    const box=$('cardBaselineV79');if(!box)return;let host=$('cardBaselinePreviewV80');if(!host){host=document.createElement('div');host.id='cardBaselinePreviewV80';host.style.marginTop='8px';box.appendChild(host)}
    const cards=window.householdPlanningV80?.baselinePreview?.(6)||[];host.innerHTML=cards.length?`<details><summary class="tiny" style="cursor:pointer">標準額の6か月反映を確認</summary>${cards.map(c=>`<div class="card" style="padding:8px;margin-top:7px"><b>${esc(c.card)}</b><div class="tiny">${c.settlementDay?`引落 ${c.settlementDay}日`:'引落日未設定'}</div><div class="controls" style="margin-top:6px;flex-wrap:wrap">${c.months.map(m=>`<span class="tag">${Number(m.ym.slice(5,7))}月 ${yen(m.amount)}${m.source==='ACTUAL'?' 確定':m.source==='OVERRIDE'?' 補正':' 標準'}</span>`).join('')}</div></div>`).join('')}</details>`:'';
  }
  function boundaryNotice(){
    const card=$('mobileCashflowV60');if(!card)return;let host=$('baselineBoundaryV80');if(!host){host=document.createElement('div');host.id='baselineBoundaryV80';host.className='tiny';host.style.marginTop='8px';card.appendChild(host)}
    const days=Number(card.querySelector('[data-v60-h].active')?.dataset.v60H)||30,range=window.householdPlanningV80?.coveredMonths?.(days),preview=window.householdPlanningV80?.baselinePreview?.(2)||[];if(!range){host.textContent='';return}
    const next=[];for(const c of preview){for(const m of c.months){if(!m.date||m.date<=range.to)continue;if(String(m.date).slice(0,7)===String(range.to).slice(0,7))next.push(`${c.card} ${m.date} ${yen(m.amount)}`);break}}
    host.innerHTML=next.length?`※表示期間は ${esc(range.to)} まで。同じ月でも期間外の標準請求: ${next.map(esc).join(' / ')}`:'';
  }
  function render(){if($('settings')?.classList.contains('active')){window.householdPlanningUiV79?.enhanceAnnualBoxes?.();renderBaselinePreview()}if($('dashboard')?.classList.contains('active'))patchDashboard();if($('cashflow')?.classList.contains('active'))boundaryNotice()}
  function schedule(ms=140){clearTimeout(timer);timer=setTimeout(render,ms)}

  document.addEventListener('click',e=>{if(e.target.closest?.('[data-page="settings"],[data-page="dashboard"],[data-page="cashflow"],[data-v60-h]'))schedule(160)},false);
  window.addEventListener('treasury:pagechange',()=>schedule(180));window.addEventListener('pageshow',()=>schedule(220));
  const prevReplace=window.replaceTreasuryState;if(typeof prevReplace==='function'&&!window.__planningUiReplaceV80){window.__planningUiReplaceV80=true;window.replaceTreasuryState=function(n){const r=prevReplace(n);schedule(220);return r}}
  setTimeout(()=>schedule(260),0);window.householdPlanningUiV80={render,patchDashboard,renderBaselinePreview,boundaryNotice};
})();
