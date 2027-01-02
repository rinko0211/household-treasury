(() => {
  const yenFormatter = new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0});
  const fmtYen = n => yenFormatter.format(Number(n)||0);
  const fmtSigned = n => `${Number(n)>=0?'+':''}${fmtYen(n)}`;
  const fmtShort = n => {
    const v=Math.abs(Number(n)||0),s=Number(n)<0?'-':'';
    if(v>=1000000)return `${s}${(v/1000000).toFixed(v>=10000000?0:1)}百万円`;
    if(v>=10000)return `${s}${(v/10000).toFixed(v>=100000?0:1)}万円`;
    return `${s}${Math.round(v).toLocaleString('ja-JP')}円`;
  };
  const esc21 = s => String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

  const allowanceKey='treasurySinglePostingAllowanceV274';
  const insuranceKey='treasuryInsuranceAmountV274';
  const allowance=()=>Math.max(0,Number(localStorage.getItem(allowanceKey)||0)||0);
  const insurance=()=>Math.max(0,Number(localStorage.getItem(insuranceKey)||300000)||0);
  const allowanceStart='2027-02-01';
  const insuranceDateFallback='2027-01-25';
  function insuranceEvent(model){
    const eligible=e=>Number(e.amount)>0;
    return model.f.rows.find(e=>eligible(e)&&String(e.type||'').toUpperCase()==='INCOME_INSURANCE')
      ||model.f.rows.find(e=>eligible(e)&&/保険金|保険給付|保険支払|歯科保険|親知らず|insurance/i.test(String(e.name||'')));
  }
  function allowanceMonths(date,model){
    const payday=Math.min(28,Math.max(1,Number(model.salaryDay)||18));
    if(!date||date<('2027-02-'+String(payday).padStart(2,'0')))return 0;
    const [y,m,d]=String(date).split('-').map(Number);
    return Math.max(0,(y-2027)*12+(m-2)+1-(d<payday?1:0));
  }
  function scenarioRows(model){
    const event=insuranceEvent(model);
    const insuranceDate=event?.date||insuranceDateFallback;
    const eventIndex=event?model.f.rows.indexOf(event)+1:-1;
    return model.points.map(p=>{
      const applied=event? p.index>=eventIndex : p.index>0&&p.date>=insuranceDate;
      const ins=applied?insurance():0;
      const underlying=p.balance-(event&&applied?Number(event.amount):0);
      const paidMonths=allowanceMonths(p.date,model);
      const allowanceTotal=paidMonths*allowance();
      return {...p,baseline:underlying,solo:underlying+allowanceTotal,
        withInsurance:underlying+allowanceTotal+ins,paidMonths,allowanceTotal,
        insuranceAdded:ins};
    });
  }
  function ensureCashflowChart(){
    const existing=document.getElementById('cashflowForecastChartV21');
    if(existing){
      // Other legacy renderers may move or hide this card. Restore its
      // location/visibility without recreating the graph or its controls.
      const parent=document.querySelector('#cashflow .grid');
      if(parent&&existing.parentElement!==parent)parent.prepend(existing);
      existing.hidden=false;
      existing.style.removeProperty('display');
      return;
    }
    const grid=document.querySelector('#cashflow .grid');
    if(!grid) return;
    const card=document.createElement('div');
    card.id='cashflowForecastChartV21';
    card.className='card full';
    card.innerHTML=`
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
        <div>
          <div class="title" style="margin-bottom:3px">銀行残高予測（3シナリオ）</div>
          <div class="tiny" id="cashflowChartCaptionV21">予定イベントを順に反映した残高予測</div>
        </div>
        <div class="controls"><label for="forecastHorizon">予測期間</label><span id="cashflowChartHorizonControlV273"></span><span class="tag" id="cashflowChartHorizonV21">—</span></div>
      </div>
      <div class="controls" id="cashflowScenarioControlsV274" style="margin-top:10px;gap:10px;flex-wrap:wrap">
        <label>単身赴任手当（月額・円） <input id="cashflowAllowanceV274" type="number" min="0" step="1000" style="width:110px" aria-label="単身赴任手当月額"></label>
        <label>保険金（円） <input id="cashflowInsuranceV274" type="number" min="0" step="10000" style="width:110px" aria-label="保険金額"></label>
        <span class="tiny">手当は2027年2月の給与支給日から毎月累積。保険金は1回だけ加算（既存予定は二重計上しません）。</span>
      </div>
      <div class="tiny" id="cashflowScenarioLegendV274" style="margin-top:6px"><b style="color:#7dd3fc">━━ 現状（保険金・手当なし）</b>　<b style="color:#4ade80">┅┅ 単身赴任手当（毎月累積）</b>　<b style="color:#e879f9">━━ 単身赴任手当＋保険金（1回）</b></div>
      <div class="tiny" id="cashflowChartBonusDates" style="margin-top:8px"></div>
      <div id="cashflowChartPlotV21" style="position:relative;min-height:440px;margin-top:8px"></div>
      <div class="tiny" style="margin-top:8px">横軸は予定イベント順です。同日に複数予定があっても1イベントずつ横へ進みます。点をタップすると日付・内容・増減額・イベント後残高を確認できます。</div>`;
    let horizon=document.getElementById('forecastHorizon');
    if(!horizon){
      horizon=document.createElement('select');
      horizon.id='forecastHorizon';
      horizon.innerHTML='<option value="30">30日</option><option value="60">60日</option><option value="90" selected>90日</option>';
      horizon.addEventListener('change',renderCashflowChart);
    }
    for (const [days, label] of [['180', '180日（約6か月）'], ['365', '1年（365日）']]) {
      let option = [...horizon.options].find(item => item.value === days);
      if (!option) {
        option = document.createElement('option');
        option.value = days;
        horizon.appendChild(option);
      }
      option.textContent = label;
    }
    card.querySelector('#cashflowChartHorizonControlV273').appendChild(horizon);
    grid.insertBefore(card,grid.firstChild);
  }

  function buildModel(){
    const horizon=Number(document.getElementById('forecastHorizon')?.value)||90;
    const f=forecast(horizon);
    const current=Number.isFinite(Number(f.planningStartBalanceV102))?Number(f.planningStartBalanceV102):(Number(state.settings?.cash)||0);
    const points=[{index:0,date:today(),name:current!==Number(state.settings?.cash||0)?'推定現在残高':'現在残高',amount:0,balance:current,type:'CURRENT'}];
    f.rows.forEach((e,i)=>points.push({index:i+1,date:e.date,name:e.name||'',amount:Number(e.amount)||0,balance:Number(e.balance)||0,type:e.type||'',source:e.source||''}));
    return{horizon,f,current,points,reserve:Number(state.settings?.reserve)||0,salaryDay:Number(state.settings?.salaryDay)||18};
  }

  function renderSvg(model){
    const host=document.getElementById('cashflowChartPlotV21');if(!host)return;
    const pts=scenarioRows(model);
    if(!pts.length){host.innerHTML='<div class="muted">予測データがありません。</div>';return}

    const vals=pts.flatMap(p=>[Number(p.baseline),Number(p.solo),Number(p.withInsurance)]);
    vals.push(model.reserve);
    let rawMin=Math.min(...vals),rawMax=Math.max(...vals),span=Math.max(1,rawMax-rawMin);
    const pad=Math.max(span*.10,5000),minV=Math.max(0,rawMin-pad),maxV=rawMax+pad;
    const W=420,H=510,L=86,R=18,T=24,B=54,pw=W-L-R,ph=H-T-B;
    const maxI=Math.max(1,pts.at(-1)?.index||1);
    const x=i=>L+(Number(i)/maxI)*pw;
    const y=v=>T+((maxV-Number(v))/Math.max(1,maxV-minV))*ph;
    const makePath=k=>pts.map((p,i)=>`${i?'L':'M'}${x(p.index).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
    const path=makePath('baseline'),soloPath=makePath('solo'),insuredPath=makePath('withInsurance');
    const grid=[];
    for(let i=0;i<=4;i++){
      const yy=T+ph*i/4,val=maxV-(maxV-minV)*i/4;
      grid.push(`<line x1="${L}" y1="${yy}" x2="${W-R}" y2="${yy}" stroke="#2b3b5d"/><text x="${L-8}" y="${yy+4}" fill="#9fb0cc" font-size="14" text-anchor="end">${fmtShort(val)}</text>`);
    }
    const reserveY=y(model.reserve);
    const circles=pts.length<=35?pts.map(p=>`<circle cx="${x(p.index)}" cy="${y(p.baseline)}" r="3.2" fill="#7dd3fc" opacity=".9"/>`).join(''):'';
    const start=pts[0],end=pts.at(-1);
    host.innerHTML=`
      <svg id="cashflowChartSvgV21" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;touch-action:none;min-height:400px" aria-label="資金繰り予測グラフ">
        ${grid.join('')}
        <line x1="${L}" y1="${reserveY}" x2="${W-R}" y2="${reserveY}" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="7 6" opacity=".9"/>
        <text x="${W-R}" y="${reserveY-6}" fill="#fbbf24" font-size="15" text-anchor="end">安全資金 ${fmtShort(model.reserve)}</text>
        <path d="${path}" fill="none" stroke="#7dd3fc" stroke-width="3.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>
        <path d="${soloPath}" fill="none" stroke="#4ade80" stroke-width="3.5" stroke-dasharray="10 5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        <path d="${insuredPath}" fill="none" stroke="#e879f9" stroke-width="4" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        ${circles}
        <text x="${L}" y="${H-15}" fill="#9fb0cc" font-size="14">現在 · ${start.date}</text>
        <text x="${W-R}" y="${H-15}" fill="#9fb0cc" font-size="14" text-anchor="end">#${end.index} · ${end.date}</text>
        <line id="cashflowCrossV21" x1="0" y1="${T}" x2="0" y2="${H-B}" stroke="#eef4ff" stroke-width="1" opacity="0"/>
        <circle id="cashflowDotV21" cx="0" cy="0" r="4.5" fill="#eef4ff" opacity="0"/>
        <rect x="${L}" y="${T}" width="${pw}" height="${ph}" fill="transparent"/>
      </svg>
      <div id="cashflowTipV21" class="note hidden" style="position:absolute;pointer-events:none;z-index:5;padding:9px 11px;min-width:220px;max-width:310px;box-shadow:0 6px 22px #0008"></div>`;

    const svg=document.getElementById('cashflowChartSvgV21'),tip=document.getElementById('cashflowTipV21'),cross=document.getElementById('cashflowCrossV21'),dot=document.getElementById('cashflowDotV21');
    const onMove=ev=>{
      const rect=svg.getBoundingClientRect(),px=(ev.clientX-rect.left)/rect.width*W,ratio=Math.max(0,Math.min(1,(px-L)/pw));
      const target=Math.round(ratio*maxI),p=pts.reduce((best,v)=>Math.abs(v.index-target)<Math.abs(best.index-target)?v:best,pts[0]);
      const xx=x(p.index),yy=y(p.baseline);
      cross.setAttribute('x1',xx);cross.setAttribute('x2',xx);cross.setAttribute('opacity','1');dot.setAttribute('cx',xx);dot.setAttribute('cy',yy);dot.setAttribute('opacity','1');
      const change=p.index===0?'<span class="muted">開始点</span>':`${p.amount>=0?'<span class="good">':'<span class="bad">'}${fmtSigned(p.amount)}</span>`;
      tip.innerHTML=`<b>${esc21(p.date)} · ${p.index===0?'現在':`イベント #${p.index}`}</b><div style="margin-top:5px">${esc21(p.name)} · ${change}</div>${p.type&&p.index!==0?`<div class="tiny" style="margin-top:3px">${esc21(p.type)}</div>`:''}<div style="display:flex;justify-content:space-between;gap:16px;margin-top:7px"><span>現状</span><b>${fmtYen(p.baseline)}</b></div><div style="margin-top:7px;color:#7dd3fc">━━ 現状：${fmtYen(p.baseline)}</div><div style="color:#4ade80">┅┅ 手当のみ：${fmtYen(p.solo)}（${p.paidMonths}か月分・累計${fmtYen(p.allowanceTotal)}）</div><div style="color:#e879f9">━━ 手当＋保険金：${fmtYen(p.withInsurance)}（保険金累計${fmtYen(p.insuranceAdded)}）</div>`;
      tip.classList.remove('hidden');
      const hr=host.getBoundingClientRect(),screenX=xx/W*hr.width;tip.style.left=`${Math.min(Math.max(4,screenX+8),Math.max(4,hr.width-320))}px`;tip.style.top='8px';
    };
    const hide=()=>{cross.setAttribute('opacity','0');dot.setAttribute('opacity','0');tip.classList.add('hidden')};
    svg.addEventListener('pointermove',onMove);svg.addEventListener('pointerdown',onMove);svg.addEventListener('pointerleave',hide);
  }

  function renderCashflowChart(){
    if(!document.getElementById('cashflow')?.classList.contains('active'))return;
    ensureCashflowChart();
    const model=buildModel();
    const tag=document.getElementById('cashflowChartHorizonV21');if(tag)tag.textContent=model.horizon===365?'1年予測':`${model.horizon}日予測`;
    const cap=document.getElementById('cashflowChartCaptionV21');if(cap)cap.textContent=`現在＋${model.f.rows.length}予定イベント`;
    const bonuses = document.getElementById('cashflowChartBonusDates');
    if (bonuses) {
      const isBonus = window.householdBonusAllocationV58?.isBonusEvent ||
        (r => r.type === 'INCOME_BONUS' && Number(r.amount) > 0);
      const rows = model.f.rows.filter(isBonus);
      bonuses.textContent = rows.length ?
        '賞与予定　' + rows.map(row => `${row.date} ${fmtYen(row.amount)}`).join(' ／ ') :
        'この期間の賞与予定はありません。';
    }
    const a=document.getElementById('cashflowAllowanceV274'),ins=document.getElementById('cashflowInsuranceV274');
    if(a){a.value=allowance();if(!a.dataset.bound){a.dataset.bound='1';a.addEventListener('change',()=>{localStorage.setItem(allowanceKey,String(Math.max(0,Number(a.value)||0)));renderCashflowChart()})}}
    if(ins){ins.value=insurance();if(!ins.dataset.bound){ins.dataset.bound='1';ins.addEventListener('change',()=>{localStorage.setItem(insuranceKey,String(Math.max(0,Number(ins.value)||0)));renderCashflowChart()})}}
    renderSvg(model);
  }

  const previousRender=typeof render==='function'?render:null;
  if(previousRender){
    render=function renderV21(){
      previousRender();
      renderCashflowChart();
    };
  }
  // Recompute after midnight or when returning to a tab left open across days.
  let lastChartDay=new Date().toLocaleDateString('sv-SE');
  const refreshForNewDay=()=>{
    const day=new Date().toLocaleDateString('sv-SE');
    if(day===lastChartDay)return;
    lastChartDay=day;
    try{window.householdCashflowReconciliationV102?.reconcile?.({persist:false,refresh:false});}catch{}
    try{renderCashflowChart();}catch(e){console.error('cashflow daily refresh',e)}
  };
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshForNewDay()});
  window.addEventListener('focus',refreshForNewDay);
  // Visibility/focus and navigation refresh are sufficient; avoid waking the app every minute while idle.

  window.addEventListener('treasury:pagechange',e=>{if(e.detail?.page==='cashflow')renderCashflowChart()});
  // Navigation tabs in index.html do not always emit treasury:pagechange.
  // Explicitly render when the cash-flow tab is opened, including on iOS.
  document.addEventListener('click',e=>{
    if(e.target.closest?.('nav.tabs [data-page="cashflow"]'))
      setTimeout(()=>{try{renderCashflowChart()}catch(err){console.error('cashflow chart navigation',err)}},0);
  });
  window.renderCashflowChartV21=renderCashflowChart;
  try{renderCashflowChart()}catch(e){console.error('cashflow chart v21',e)}
})();