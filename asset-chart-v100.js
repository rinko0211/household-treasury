(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;
  if (root.__assetChartV100) return;
  root.__assetChartV100 = true;

  const CARD_ID = 'assetHistoryChartV100';
  const PERIODS = [['3','3か月'],['6','6か月'],['12','1年'],['36','3年'],['60','5年'],['all','全期間']];
  const finite = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const yen = n => new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
  const ordinal = m => Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
  const monthAt = o => String(Math.floor(o/12)).padStart(4,'0')+'-'+String(o%12+1).padStart(2,'0');
  let period='12';

  function stateNow(){
    try { return (root.getTreasuryStateRaw || root.getTreasuryState)?.() || {}; }
    catch { return {}; }
  }

  function buildModel(inputState,range='all'){
    const st=inputState||stateNow();
    const byMonth=new Map();
    // Backfill long-range months from the imported Excel household history.
    // Rakuten snapshots below override Excel for overlapping months.
    const excelRows=Array.isArray(st.wealthArchiveV292)?st.wealthArchiveV292:[];
    excelRows.forEach((row,index)=>{
      const date=String(row?.date||'').slice(0,10);
      const value=finite(row?.investments)?Number(row.investments):null;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||value===null||value<0)return;
      const parsed=new Date(date+'T00:00:00Z');
      if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return;
      const month=date.slice(0,7),old=byMonth.get(month);
      if(!old||date>=old.date)byMonth.set(month,{month,date,total:value,holdings:value,cash:null,
        institution:'旧Excel',source:'excel',sourceFile:'wealthArchiveV292',parserVersion:292,__index:index});
    });
    const raw=Array.isArray(st.assetSnapshots)?st.assetSnapshots:[];
    raw.forEach((snap,index)=>{
      const date=String(snap?.snapshot_date||snap?.date||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
      const parsed=new Date(date+'T00:00:00Z');
      if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return;
      // The imported asset chart is a Rakuten Securities series, not a sum of unlike accounts.
      const institution=String(snap?.institution||'');
      if(institution&&!/rakuten|楽天/.test(institution.toLowerCase()))return;
      const total=finite(snap?.market_value)?Number(snap.market_value):null;
      const holdings=finite(snap?.invested_market_value)?Number(snap.invested_market_value):null;
      const cash=finite(snap?.cash_balance)?Number(snap.cash_balance):null;
      if(total===null&&holdings===null&&cash===null)return;
      const month=date.slice(0,7),old=byMonth.get(month);
      // Use a single actual observation per month, never an average or sum.
      if(!old||old.source==='excel'||date>=old.date)byMonth.set(month,{month,date,total,holdings,cash,institution,source:'rakuten',sourceFile:String(snap?.source_file||''),parserVersion:Number(snap?.parser_version)||0,__index:index});
    });
    const all=[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month));
    const end=all.at(-1)?.month;
    const limit=PERIODS.some(([v])=>v===String(range))&&range!=='all'?Number(range):null;
    const cutoff=end&&limit?ordinal(end)-limit+1:-Infinity;
    const points=all.filter(p=>ordinal(p.month)>=cutoff);
    const latest=points.at(-1)||null,first=points[0]||null;
    return {points,latest,first,totalMonths:all.length,range:String(range),
      sourceCounts:{excel:all.filter(p=>p.source==='excel').length,rakuten:all.filter(p=>p.source==='rakuten').length},
      totalChange:latest&&first&&latest!==first&&finite(latest.total)&&finite(first.total)?latest.total-first.total:null};
  }

  function ensureUi(){
    if(typeof document==='undefined')return null;
    let card=document.getElementById(CARD_ID);
    if(card)return card;
    const wealth=document.getElementById('wealth');
    if(!wealth)return null;
    card=document.createElement('div');
    card.id=CARD_ID;card.className='card';card.style.marginBottom='12px';
    card.innerHTML=`
      <div class="title" style="margin-bottom:3px">投資資産推移（楽天証券＋旧Excel）</div>
      <div class="tiny">楽天証券の月次評価額を優先し、記録のない月は旧Excelの金融資産履歴で補完します。旧Excelの金融資産には、当時のiDeCo記録が含まれる場合があります。</div>
      <div class="controls" style="margin:10px 0;flex-wrap:wrap;gap:5px" id="assetChartPeriodsV100">
      ${PERIODS.map(([v,label])=>`<button type="button" class="btn secondary" data-asset-period="${v}" aria-pressed="false" style="font-size:13px;padding:6px 10px;min-width:0">${label}</button>`).join('')}
      </div>
      <div id="assetChartSummaryV100" class="form" style="margin-top:12px"></div>
      <div id="assetChartLegendV100" class="controls" style="margin:10px 0 4px;flex-wrap:wrap"></div>
      <div id="assetChartPlotV100" style="position:relative;min-height:220px"></div>
      <div id="assetChartCoverageV100" class="tiny" style="margin-top:8px"></div>`;
    wealth.prepend(card);
    card.querySelectorAll('[data-asset-period]').forEach(b=>b.onclick=()=>{period=b.dataset.assetPeriod;renderAssetChart()});
    return card;
  }

  function renderSummary(model){
    const host=document.getElementById('assetChartSummaryV100');
    if(!host)return;
    if(!model.latest){host.innerHTML='';return}
    const latest=model.latest,change=model.totalChange;
    const cell=(label,value,cls='')=>`<div><span class="muted">${label}</span><b class="${cls}" style="display:block;font-size:20px;margin-top:5px">${value}</b></div>`;
    host.innerHTML=[
      cell('最新 資産合計',finite(latest.total)?yen(latest.total):'—'),
      cell('保有商品',finite(latest.holdings)?yen(latest.holdings):'—'),
      cell('預り金',finite(latest.cash)?yen(latest.cash):'—'),
      cell('表示期間の増減',change===null?'—':`${change>=0?'+':''}${yen(change)}`,change===null?'':change>=0?'good':'bad')
    ].join('');
  }

  const SERIES=[
    {key:'total',label:'資産合計',stroke:'#eef4ff',width:3},
    {key:'holdings',label:'保有商品',stroke:'#7dd3fc',width:2},
    {key:'cash',label:'預り金',stroke:'#6ee7b7',width:2}
  ];
  function renderLegend(model){
    const host=document.getElementById('assetChartLegendV100');
    if(!host)return;
    host.innerHTML=SERIES.filter(s=>model.points.some(p=>finite(p[s.key]))).map(s=>`<span class="pill" style="padding:5px 9px"><span style="display:inline-block;width:18px;height:3px;background:${s.stroke};vertical-align:middle;margin-right:6px"></span>${s.label}</span>`).join('');
  }

  function plotSvg(model,width=660){
    if(!model.points.length)return '';
    const W=Math.max(285,Math.min(1400,Math.floor(width||660))),H=W<500?270:310,L=W<500?47:62,R=18,T=23,B=34,pw=W-L-R,ph=H-T-B;
    const series=SERIES.map(s=>({...s,points:model.points.filter(p=>finite(p[s.key])).map(p=>({m:ordinal(p.month),date:p.date,value:p[s.key]}))})).filter(s=>s.points.length);
    const values=series.flatMap(s=>s.points.map(p=>p.value));
    if(!values.length)return '';
    const lo=Math.min(...values),hi=Math.max(...values),span=Math.max(1,hi-lo),pad=Math.max(span*.12,Math.abs(hi)*.03,1000);
    const minV=Math.min(0,lo-pad),maxV=Math.max(minV+1,hi+pad);
    const start=ordinal(model.first.month),end=ordinal(model.latest.month),months=end-start+1;
    const x=m=>L+(months===1?.5:(m-start)/(months-1))*pw;
    const y=v=>T+(maxV-v)/(maxV-minV)*ph;
    const grid=Array.from({length:5},(_,i)=>{const yy=T+ph*i/4,val=maxV-(maxV-minV)*i/4;
      return `<line x1="${L}" y1="${yy}" x2="${W-R}" y2="${yy}" stroke="#2b3b5d"/><text x="${L-7}" y="${yy+4}" fill="#c3cedb" font-size="11" text-anchor="end">${(val/10000).toLocaleString('ja-JP',{maximumFractionDigits:1})}</text>`;}).join('');
    const paths=series.map(s=>{
      // Do not join across an unrecorded month, and retain dots for isolated observations.
      let path='',prev=null;
      for(const p of s.points){path+=(prev&&p.m===prev.m+1?' L':' M')+x(p.m).toFixed(1)+','+y(p.value).toFixed(1);prev=p}
      const dots=s.points.map(p=>`<circle cx="${x(p.m)}" cy="${y(p.value)}" r="${months>60?2.5:3.5}" fill="${s.stroke}"><title>${p.date} ${s.label} ${yen(p.value)}</title></circle>`).join('');
      return `<path data-asset-series="${s.key}" d="${path.trim()}" fill="none" stroke="${s.stroke}" stroke-width="${s.width}" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
    }).join('');
    const maxTicks=Math.max(2,Math.floor(pw/63));
    const step=[1,2,3,6,12,24,36,60,120,240,480].find(n=>Math.ceil(months/n)<=maxTicks)||Math.ceil(months/maxTicks);
    const ticks=[start];
    for(let m=start+step;m<end;m+=step)if(end-m>=step*.65)ticks.push(m);
    if(end!==start&&x(end)-x(ticks.at(-1))>=51)ticks.push(end);
    const axis=ticks.map(m=>`<text x="${Math.min(W-25,Math.max(25,x(m)))}" y="${H-10}" text-anchor="middle" fill="#c3cedb" font-size="12">${monthAt(m).slice(2).replace('-','/')}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="楽天証券と旧Excelの月別投資資産推移（万円）" style="width:100%;height:auto;display:block"><text x="${L}" y="13" fill="#c3cedb" font-size="12">万円</text>${grid}${paths}${axis}</svg>`;
  }

  function renderAssetChart(){
    if(typeof document==='undefined')return buildModel();
    const card=ensureUi();
    if(!card)return;
    const model=buildModel(undefined,period);
    card.querySelectorAll('[data-asset-period]').forEach(b=>{
      const active=b.dataset.assetPeriod===period;b.setAttribute('aria-pressed',String(active));b.classList.toggle('secondary',!active);
    });
    renderSummary(model);renderLegend(model);
    const host=document.getElementById('assetChartPlotV100');
    if(host)host.innerHTML=plotSvg(model,host.clientWidth||660)||'<div class="muted" style="padding:22px 0">資産残高CSVまたは月次履歴JSONを取り込むと表示されます。</div>';
    const coverage=document.getElementById('assetChartCoverageV100');
    if(coverage)coverage.textContent=model.points.length?
      `${model.first.month}〜${model.latest.month} · ${model.points.length}か月分（全${model.totalMonths}か月） · 楽天証券 ${model.sourceCounts.rakuten}か月／旧Excel ${model.sourceCounts.excel}か月 · 最新記録 ${model.latest.date}。未記録月は補間しません。`:
      '楽天証券または旧Excelの資産履歴がありません。';
    return model;
  }
  root.householdAssetChartV100={buildModel,plotSvg,render:renderAssetChart};
  if(typeof module!=='undefined'&&module.exports)module.exports={buildModel,plotSvg,PERIODS};

  if(typeof document!=='undefined'){
    const prev=typeof root.render==='function'?root.render:(typeof render==='function'?render:null);
    if(prev&&!root.__assetChartRenderWrapV100){
      root.__assetChartRenderWrapV100=true;
      root.render=function renderWithAssetChartV100(){
        const out=prev.apply(this,arguments);
        try{if(document.getElementById('wealth')?.classList.contains('active'))renderAssetChart()}catch(e){console.error('asset chart v100',e)}
        return out;
      };
      try{render=root.render}catch{}
    }
    const boot=()=>{try{if(document.getElementById('wealth')?.classList.contains('active'))renderAssetChart()}catch(e){console.error('asset chart v100',e)}};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});
    else setTimeout(boot,0);
    root.addEventListener?.('treasury:pagechange',e=>{if(e?.detail?.page==='wealth')boot()});
    root.addEventListener?.('pageshow',boot);
    root.addEventListener?.('resize',boot);
  }
})();
