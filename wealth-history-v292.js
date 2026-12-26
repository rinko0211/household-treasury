/* Historical household wealth: reference snapshots only, never an account or transaction. */
(function(root){
'use strict';
const FORMAT='treasury-wealth-history-v1', KEY='wealthArchiveV292';
const IDECO_FORMAT='treasury-ideco-history-v1', IDECO_KEY='idecoHistoryV293';
const RAKUTEN_FORMAT='treasury-rakuten-assets-v1';
const labels={net:'純金融資産（負債控除後）',deposits:'預金資産',investments:'金融資産（iDeCo含む）',debt:'負債',ideco:'iDeCo'};
const accountKeys=['postal','suruga','sony','installmentSavings','fixedDeposit','mutualAid','rakutenBank','rakutenFunds','etf','ideco','sbi'];
const validMoney=v=>Number.isSafeInteger(v)&&Math.abs(v)<=100000000000;
const nullable=v=>v===null||validMoney(v);
function validDate(date){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const d=new Date(date+'T00:00:00Z');
 return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===date;
}
function normalizeRow(r){
 if(!r||!validDate(r.date)||!validMoney(r.net)||!validMoney(r.deposits)||!validMoney(r.investments)
   ||!nullable(r.debt)||!nullable(r.ideco)||!nullable(r.reportedDeposits)||typeof r.formulaDerived!=='boolean'
   ||!Number.isInteger(r.sourceRow)||r.sourceRow<2)throw Error('資産履歴の日付・金額・出典が不正です');
 if([r.deposits,r.investments,r.debt,r.ideco,r.reportedDeposits].some(v=>v!==null&&v<0))throw Error('資産・負債の符号が不正です');
 if(r.net!==r.deposits+r.investments-(r.debt??0))throw Error('資産履歴の合計が一致しません: '+r.date);
 if(r.ideco!==null&&r.ideco>r.investments)throw Error('iDeCoが金融資産を超えています');
 if(!r.accounts||accountKeys.some(k=>!nullable(r.accounts[k])))throw Error('口座内訳が不正です');
 const accounts=Object.fromEntries(accountKeys.map(k=>[k,r.accounts[k]]));
 const sum=ks=>ks.reduce((s,k)=>s+(accounts[k]??0),0);
 if(sum(accountKeys.slice(0,7))!==r.deposits||sum(accountKeys.slice(7))!==r.investments||accounts.ideco!==r.ideco)
  throw Error('口座内訳の合計が一致しません: '+r.date);
 return {date:r.date,net:r.net,deposits:r.deposits,investments:r.investments,debt:r.debt,ideco:r.ideco,reportedDeposits:r.reportedDeposits,formulaDerived:r.formulaDerived,sourceRow:r.sourceRow,accounts};
}
function validate(patch){
 if(patch?.format!==FORMAT||!Array.isArray(patch.rows)||!patch.rows.length||patch.rows.length>1200)throw Error('資産履歴JSONの形式が不正です');
 const rows=patch.rows.map(normalizeRow).sort((a,b)=>a.date.localeCompare(b.date));
 const unique=new Set();
 for(const row of rows){if(unique.has(row.date))throw Error('同日の資産履歴が重複しています');unique.add(row.date)}
 return rows;
}
function prepare(st,patch){
 const rows=validate(patch),existing=Array.isArray(st[KEY])?st[KEY]:[];
 const index=new Map(existing.map(r=>[r.date,r]));
 let added=0,duplicates=0;
 for(const row of rows){
  const old=index.get(row.date);
  if(old){if(JSON.stringify(normalizeRow(old))!==JSON.stringify(row))throw Error('既存の旧資産履歴に異なる値があります。全件未反映: '+row.date);duplicates++}
  else{index.set(row.date,row);added++}
 }
 return {rows:[...index.values()].sort((a,b)=>a.date.localeCompare(b.date)),added,duplicates,first:rows[0].date,last:rows.at(-1).date};
}
function mergeBackup(local,incoming){
 // Older backups must not silently erase a historical import; local wins conflicts.
 const byDate=new Map();
 for(const rows of [incoming,local])for(const r of Array.isArray(rows)?rows:[])try{const clean=normalizeRow(r);byDate.set(clean.date,clean)}catch{}
 return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
function validateIdecoPatch(patch){
 if(patch?.format!==IDECO_FORMAT||!Array.isArray(patch.rows)||!patch.rows.length||patch.rows.length>120)throw Error('iDeCo評価額履歴JSONの形式が不正です');
 const rows=patch.rows.map(r=>{
  if(!r||typeof r.month!=='string'||!/^(\d{4})-(0[1-9]|1[0-2])$/.test(r.month)||!validMoney(r.value)||r.value<0)throw Error('iDeCo評価額履歴の月・金額が不正です');
  return {month:r.month,value:r.value,source:String(r.source||'')};
 }).sort((a,b)=>a.month.localeCompare(b.month));
 const unique=new Set();for(const r of rows){if(unique.has(r.month))throw Error('iDeCo評価額履歴が同月重複しています');unique.add(r.month)}
 return rows;
}
function prepareIdeco(st,patch){
 const rows=validateIdecoPatch(patch),existing=Array.isArray(st?.[IDECO_KEY])?st[IDECO_KEY]:[],index=new Map(existing.map(r=>[r.month,r]));
 let added=0,duplicates=0;
 for(const row of rows){const old=index.get(row.month);if(old){if(Number(old.value)!==row.value)throw Error('既存のiDeCo評価額と異なる値があります。全件未反映: '+row.month);duplicates++}else{index.set(row.month,row);added++}}
 return {rows:[...index.values()].sort((a,b)=>a.month.localeCompare(b.month)),added,duplicates,first:rows[0].month,last:rows.at(-1).month};
}
function monthEnd(month){
 const [year,mon]=month.split('-').map(Number);
 return new Date(Date.UTC(year,mon,0)).toISOString().slice(0,10);
}
function validateRakutenPatch(patch){
 if(patch?.format!==RAKUTEN_FORMAT||!Array.isArray(patch.rows)||!patch.rows.length||patch.rows.length>120)throw Error('楽天証券資産履歴JSONの形式が不正です');
 const rows=patch.rows.map(r=>{
  if(!r||typeof r.month!=='string'||!/^(\d{4})-(0[1-9]|1[0-2])$/.test(r.month)||!validMoney(r.total)||!validMoney(r.holdings)||!validMoney(r.cash))throw Error('楽天証券資産履歴の月・金額が不正です');
  if(r.total<0||r.holdings<0||r.cash<0||r.holdings+r.cash<r.total-100)throw Error('楽天証券資産履歴の合計が不一致です: '+r.month);
  return {month:r.month,total:r.total,holdings:r.holdings,cash:r.cash,domesticStocks:validMoney(r.domesticStocks)?r.domesticStocks:null,usStocks:validMoney(r.usStocks)?r.usStocks:null,mutualFunds:validMoney(r.mutualFunds)?r.mutualFunds:null,cashYen:validMoney(r.cashYen)?r.cashYen:null,cashForeignYen:validMoney(r.cashForeignYen)?r.cashForeignYen:null};
 }).sort((a,b)=>a.month.localeCompare(b.month));
 const unique=new Set();for(const r of rows){if(unique.has(r.month))throw Error('楽天証券資産履歴が同月重複しています');unique.add(r.month)}
 return rows;
}
function prepareRakuten(st,patch){
 const rows=validateRakutenPatch(patch),existing=Array.isArray(st?.assetSnapshots)?st.assetSnapshots:[],index=new Map(existing.map(r=>[String(r?.source_file||''),r]));
 let added=0,duplicates=0;
 for(const row of rows){
  const date=monthEnd(row.month),sourceFile='screenshot-rakuten-monthly-'+row.month,old=index.get(sourceFile);
  const snap={snapshot_date:date,snapshot_month:row.month,institution:'Rakuten Securities',asset_type:'ALL_MONTHLY_REFERENCE',market_value:row.total,invested_market_value:row.holdings,cash_balance:row.cash,cash_yen:row.cashYen,cash_foreign_yen_equivalent:row.cashForeignYen,domestic_stocks:row.domesticStocks,us_stocks:row.usStocks,mutual_funds:row.mutualFunds,source_file:sourceFile,source_note:'画像0409の楽天証券資産表（月次）',parser_version:295};
  if(old){if(JSON.stringify({...old,snapshot_date:date,source_file:sourceFile})!==JSON.stringify(snap))throw Error('既存の楽天証券月次履歴と異なる値があります。全件未反映: '+row.month);duplicates++}else{index.set(sourceFile,snap);added++}
 }
 return {rows:[...index.values()],added,duplicates,first:rows[0].month,last:rows.at(-1).month};
}
function model(st){
 const archived=[];
 for(const r of Array.isArray(st?.[KEY])?st[KEY]:[])try{archived.push(normalizeRow(r))}catch{}
 archived.sort((a,b)=>a.date.localeCompare(b.date));
 const idecoByMonth=new Map();
 for(const r of Array.isArray(st?.[IDECO_KEY])?st[IDECO_KEY]:[])if(/^\d{4}-(0[1-9]|1[0-2])$/.test(String(r?.month||''))&&validMoney(r?.value))idecoByMonth.set(r.month,r.value);
 const app=new Map();
 for(const h of Array.isArray(st?.history)?st.history:[]){
  const month=String(h?.month||'');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))continue;
  const vals=['bank','investment','ideco','other','liabilities'].map(k=>h[k]===undefined?0:h[k]);
  if(!vals.every(validMoney))continue;
  const [deposits,invest,recordedIdeco,other,debt]=vals;
  const ideco=idecoByMonth.get(month)??(validMoney(h.ideco)?recordedIdeco:null);
  const investments=invest+(ideco??0)+other;
  app.set(month,{month,net:deposits+investments-debt,deposits,investments,debt,ideco});
 }
 for(const r of archived){
  const ideco=idecoByMonth.get(r.date.slice(0,7));
  if(ideco===undefined)continue;
  const difference=ideco-(r.ideco??0);
  r.ideco=ideco;
  r.investments+=difference;
  r.net+=difference;
 }
 return {archive:archived,app:[...app.values()].sort((a,b)=>a.month.localeCompare(b.month)),ideco:[...idecoByMonth.entries()].map(([month,value])=>({month,value})).sort((a,b)=>a.month.localeCompare(b.month))};
}
const fmt=n=>n===null||n===undefined?'—':new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(n);
const man=n=>n===null||n===undefined?'—':(n/10000).toLocaleString('ja-JP',{maximumFractionDigits:1})+'万円';
const ordinal=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
const colors={deposits:'#65a9ee',investments:'#41bca3',debt:'#e58c91',net:'#ffd166',ideco:'#b5a7f7',archive:'#8296b3',app:'#d8d0fc'};
const views={overview:'資産構成＋純資産',net:'純資産',deposits:'預金',investments:'金融資産',debt:'負債',ideco:'iDeCo'};
let metric='overview',period='all',source='combined',chosenMonth=null,lastState=null;
function timeline(m,selectedSource='combined',range='all'){
 const byMonth=new Map();
 // One observation per calendar month. Preserve both sources in model/detail
 // and let users explicitly inspect either; the app takes precedence in combined.
 if(selectedSource!=='app')for(const r of m.archive){
  const month=r.date.slice(0,7);
  byMonth.set(month,{...r,month,source:'archive'});
 }
 if(selectedSource!=='archive')for(const r of m.app)
  byMonth.set(r.month,{...r,date:r.month,source:'app'});
 const rows=[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month));
 const end=rows.at(-1)?.month,cutoff=range==='all'||!end?-Infinity:ordinal(end)-Number(range)+1;
 return rows.filter(r=>ordinal(r.month)>=cutoff);
}
// The table includes imported iDeCo-only months, without inventing other assets.
function monthlyHistoryRows(st){
 const m=model(st),byMonth=new Map(timeline(m).map(r=>[r.month,r]));
 for(const r of m.ideco)if(!byMonth.has(r.month))
  byMonth.set(r.month,{month:r.month,source:'ideco',deposits:null,investments:null,debt:null,net:null,ideco:r.value});
 return [...byMonth.values()].sort((a,b)=>b.month.localeCompare(a.month));
}
function niceStep(span,maxTicks){
 if(!Number.isFinite(span)||span<=0)return 10000;
 const raw=span/maxTicks,base=10**Math.floor(Math.log10(raw));
 return Math.max(10000,[1,2,2.5,5,10].map(n=>n*base).find(n=>n>=raw)||10*base);
}
function chartGeometry(rows,view,width){
 const W=Math.max(285,Math.min(1400,Math.floor(width||660))),H=W<500?300:350;
 const L=W<500?48:62,R=14,T=25,B=39,pw=W-L-R,ph=H-T-B;
 const data=rows.filter(r=>view==='overview'?validMoney(r.net):validMoney(r[view]));
 if(!data.length)return null;
 const loX=ordinal(rows[0].month),hiX=ordinal(rows.at(-1).month);
 const n=Math.max(1,hiX-loX+1),slot=pw/n;
 const x=m=>L+(ordinal(m)-loX+0.5)*slot;
 const values=data.flatMap(r=>view==='overview'?[r.investments,r.deposits+r.investments,r.net,r.debt===null?0:-r.debt]:[r[view]]);
 const lo=Math.min(0,...values),hi=Math.max(0,...values);
 const step=niceStep(Math.max(1,hi-lo),5);
 let min=Math.floor(lo/step)*step,max=Math.ceil(hi/step)*step;
 if(min===max)max=min+step;
 const y=v=>T+(max-v)/(max-min)*ph;
 const ticks=[];
 for(let v=min;v<=max;v+=step)ticks.push(v);
 const maxLabels=W<500?4:Math.min(9,Math.floor(pw/86));
 const stride=[1,2,3,6,12,24,36,60,120,240].find(k=>Math.ceil(n/k)<=maxLabels)||Math.ceil(n/maxLabels);
 const tickMonths=rows.filter((r,i)=>i===0||((ordinal(r.month)-1)%stride===0&&ordinal(r.month)-loX>=Math.max(1,stride*0.6)&&hiX-ordinal(r.month)>=Math.max(1,stride*0.65))||i===rows.length-1&&ordinal(r.month)-loX>=Math.max(1,stride*.75));
 const yearly=n>=36, yearStride=Math.max(1,Math.ceil(n/Math.max(1,Math.floor(pw/43))/12));
 const ticksX=[];
 if(yearly){
  const firstYear=Number(rows[0].month.slice(0,4)),lastYear=Number(rows.at(-1).month.slice(0,4));
  for(let year=firstYear;year<=lastYear;year+=yearStride){
   const month=year===firstYear?rows[0].month:String(year).padStart(4,'0')+'-01';
   if(!ticksX.length||x(month)-x(ticksX.at(-1).month)>=38)ticksX.push({month,label:String(year)});
  }
 }else for(const r of tickMonths)if(!ticksX.length||x(r.month)-x(ticksX.at(-1).month)>=(W<500?55:64))ticksX.push({month:r.month,label:r.month.slice(2).replace('-','/')});

 return {W,H,L,R,T,B,pw,ph,loX,hiX,slot,x,y,ticks,ticksX,zero:y(0),data};
}
function plotSvg(rows,view,width,selectedMonth){
 const g=chartGeometry(rows,view,width);if(!g)return {svg:'',geometry:null};
 const {W,H,L,R,T,B,pw,ph,x,y,ticks,ticksX,zero,slot}=g;
 const grid=ticks.map(v=>'<line x1="'+L+'" y1="'+y(v)+'" x2="'+(W-R)+'" y2="'+y(v)+'" stroke="'+(v===0?'#91a5bd':'#304156')+'" stroke-width="'+(v===0?1.5:1)+'"/><text x="'+(L-7)+'" y="'+(y(v)+4)+'" fill="#c3cedb" font-size="12" text-anchor="end">'+(v/10000).toLocaleString('ja-JP')+'</text>').join('');
 const axis='<text x="'+L+'" y="13" fill="#c3cedb" font-size="12">万円</text>'+ticksX.map(r=>'<text x="'+Math.min(W-27,Math.max(L+13,x(r.month)))+'" y="'+(H-14)+'" fill="#c3cedb" font-size="12" text-anchor="middle">'+r.label+'</text>').join('');
 const bw=Math.min(22,Math.max(1,slot*.76));
 function rect(r,from,to,fill,key){
  const h=Math.abs(y(from)-y(to));
  return h===0?'':'<rect data-wealth-series="'+key+'" x="'+(x(r.month)-bw/2).toFixed(2)+'" y="'+Math.min(y(from),y(to)).toFixed(2)+'" width="'+bw.toFixed(2)+'" height="'+h.toFixed(2)+'" fill="'+fill+'" rx="0.5"><title>'+r.date+' '+key+' '+fmt(Math.abs(to-from))+'</title></rect>';
 }
 const bars=view==='overview'?rows.map(r=>rect(r,0,r.investments,colors.investments,'金融資産')+rect(r,r.investments,r.investments+r.deposits,colors.deposits,'預金')+(r.debt===null?'':rect(r,0,-r.debt,colors.debt,'負債'))).join(''):'';
 const lineKey=view==='overview'?'net':view,lineColor=colors[lineKey];
 const point=r=>[x(r.month),y(r[lineKey])];
 let segments=[],d='',prev=null;
 function flush(){if(d)segments.push(d);d='';}
 for(const r of rows){
  if(!validMoney(r[lineKey])){flush();prev=null;continue}
  const [xx,yy]=point(r);
  // Missing months remain gaps; a source transition is distinguished by a
  // dotted segment rather than visually treating estimates and app records alike.
  if(!prev||ordinal(r.month)-ordinal(prev.month)!==1){flush();d='M'+xx.toFixed(2)+','+yy.toFixed(2)}
  else if(prev.source!==r.source){
   flush();
   const [px,py]=point(prev);
   segments.push({transition:'M'+px.toFixed(2)+','+py.toFixed(2)+' L'+xx.toFixed(2)+','+yy.toFixed(2)});
   d='M'+xx.toFixed(2)+','+yy.toFixed(2);
  }else d+=' L'+xx.toFixed(2)+','+yy.toFixed(2);
  prev=r;
 }
 flush();
 const lines=segments.map(s=>'<path data-wealth-line="'+lineKey+'" d="'+(typeof s==='string'?s:s.transition)+'" fill="none" stroke="'+lineColor+'" stroke-width="'+(view==='overview'?2.8:2.5)+'" stroke-linecap="round" stroke-linejoin="round"'+(typeof s==='string'?'':' stroke-dasharray="3 4"')+' vector-effect="non-scaling-stroke"/>').join('');
 // A single-record or isolated point must still be visible.
 const knownMonths=new Set(rows.filter(r=>validMoney(r[lineKey])).map(r=>ordinal(r.month)));
 const dots=rows.filter(r=>validMoney(r[lineKey])&&!knownMonths.has(ordinal(r.month)-1)&&!knownMonths.has(ordinal(r.month)+1)).map(r=>'<circle cx="'+x(r.month)+'" cy="'+y(r[lineKey])+'" r="3" fill="'+lineColor+'"/>').join('');
 const sources=rows.map(r=>'<rect x="'+(x(r.month)-bw/2).toFixed(2)+'" y="'+(H-B+4)+'" width="'+bw.toFixed(2)+'" height="3" fill="'+colors[r.source]+'"/>').join('');
 const s=rows.find(r=>r.month===selectedMonth)||rows.at(-1),sx=x(s.month);
 const pick=s&&validMoney(s[lineKey])?'<circle id="wealthPickDotV292" cx="'+sx+'" cy="'+y(s[lineKey])+'" r="4.5" fill="'+lineColor+'" stroke="#111a26" stroke-width="2"/>':'<circle id="wealthPickDotV292" cx="'+sx+'" cy="0" r="4.5" fill="'+lineColor+'" stroke="#111a26" stroke-width="2" visibility="hidden"/>';
 const cursor='<line id="wealthPickLineV292" x1="'+sx+'" x2="'+sx+'" y1="'+T+'" y2="'+(H-B)+'" stroke="#e0e7f1" stroke-opacity=".65" stroke-width="1" stroke-dasharray="3 4" pointer-events="none"/>'+pick;
 return {svg:'<svg id="wealthPlotV292" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+views[view]+'の月別推移。縦軸万円、横軸年月" style="display:block;width:100%;height:auto;cursor:crosshair;overflow:hidden;touch-action:pan-y">'+grid+bars+lines+dots+sources+axis+cursor+'</svg>',geometry:g};
}
function render(st){
 if(typeof document==='undefined')return model(st);
 const host=document.getElementById('householdWealthHistoryV292');if(!host)return;
 if(host.parentNode?.firstElementChild!==host)host.parentNode?.prepend(host);
 lastState=st;
 const m=model(st),rows=timeline(m,source,period);
 const available=rows.filter(r=>metric==='overview'?validMoney(r.net):validMoney(r[metric]));
 const selected=available.find(r=>r.month===chosenMonth)||available.at(-1);
 chosenMonth=selected?.month||null;
 const width=Math.max(285,Math.floor((host.clientWidth||692)-24));
 const chart=plotSvg(rows,metric,width,chosenMonth);
 const select=(id,aria,options,selected)=>'<select id="'+id+'" aria-label="'+aria+'" style="min-width:0;max-width:100%;flex:1 1 108px;font-size:14px;padding:8px">'+options.map(([v,l])=>'<option value="'+v+'"'+(v===selected?' selected':'')+'>'+l+'</option>').join('')+'</select>';
 const legend=(key,label,kind='swatch')=>'<span style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;color:#d9e2ed;font-size:12px"><span style="display:inline-block;width:13px;height:'+(kind==='line'?'3':'9')+'px;background:'+colors[key]+';border-radius:2px"></span>'+label+'</span>';
 const legendHtml=metric==='overview'?[legend('investments','金融資産'),legend('deposits','預金'),legend('net','純資産','line'),legend('debt','負債（下向き）')].join(''):legend(metric,labels[metric],'line');
 const detailRows=m.archive.slice().reverse().map(r=>'<tr><td>'+r.date+(r.formulaDerived?' ※':'')+'</td><td>'+fmt(r.deposits)+'</td><td>'+fmt(r.investments)+'</td><td>'+fmt(r.debt)+'</td><td>'+fmt(r.net)+'</td><td>'+fmt(r.ideco)+'</td><td>'+fmt(r.reportedDeposits)+'</td></tr>').join('');
 host.innerHTML='<div class="title">家計全体の資産推移</div><div class="controls" style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 12px">'+select('wealthMetricV292','資産項目',Object.entries(views),metric)+select('wealthPeriodV292','期間',[['3','3か月'],['6','6か月'],['12','1年'],['36','3年'],['60','5年'],['all','全期間']],period)+select('wealthSourceV292','記録の種類',[['combined','すべての記録'],['archive','旧Excelのみ'],['app','アプリのみ']],source)+'</div>'+
 '<div id="wealthSummaryV292" style="min-height:105px;margin:8px 0 12px"></div>'+
 '<div style="display:flex;flex-wrap:wrap;gap:8px 14px;margin-bottom:6px">'+legendHtml+'</div>'+
 (chart.svg||'<div class="muted" style="padding:24px 0">'+(!m.archive.length&&!m.app.length?'資産履歴JSONは通常の取込画面から追加できます。今月のスナップショットは下の既存機能を使ってください。':'選択した期間・項目に表示できる記録がありません。')+'</div>')+
 (available.length?'<div style="display:flex;align-items:center;gap:8px;margin-top:2px"><button type="button" id="wealthPrevV292" aria-label="前の記録" style="min-width:40px;font-size:17px">‹</button><input type="range" id="wealthMonthV292" aria-label="表示する月" min="0" max="'+(available.length-1)+'" step="1" value="'+available.indexOf(selected)+'" style="flex:1;min-width:0;accent-color:#ffd166"><button type="button" id="wealthNextV292" aria-label="次の記録" style="min-width:40px;font-size:17px">›</button></div>':'')+
 '<div style="display:flex;flex-wrap:wrap;gap:8px 14px;margin:9px 0;color:#c3cedb">'+legend('archive','旧Excel（推計混在）')+legend('app','アプリ月次記録')+'</div>'+
 '<details><summary class="tiny">記録の取り扱い</summary><p class="tiny">旧Excelは当時の記録（試算・繰越含む）で未照合です。預金は口座列の合計。未記入の負債は未確認です。すべての記録では同月に両方ある場合はアプリを優先し、旧Excelは旧Excelのみの表示でも確認できます。欠測月を補間しません。現在資産・支出・予測に加算しません。</p></details>'+
 (detailRows?'<details><summary>旧Excelの記録を確認</summary><div class="table" style="overflow-x:auto"><table><thead><tr><th>日付</th><th>預金</th><th>金融資産</th><th>負債</th><th>純資産</th><th>iDeCo</th><th>原表預金</th></tr></thead><tbody>'+detailRows+'</tbody></table></div><div class="tiny">※口座または負債に計算式あり（推計とは限りません）</div></details>':'');
 const q=id=>host.querySelector('#'+id);
 function setSelected(index){
  const r=available[Math.max(0,Math.min(available.length-1,index))],summary=q('wealthSummaryV292');
  if(!summary)return;
  if(!r){summary.innerHTML='<div class="muted">選択中の記録なし</div>';return}
  chosenMonth=r.month;
  const num=k=>'<span style="font-size:15px;font-weight:650;color:'+colors[k]+';font-variant-numeric:tabular-nums;white-space:nowrap">'+man(r[k])+'</span>';
  const sub=(k,l)=>'<div style="min-width:0"><div style="font-size:11px;color:#afbdcd">'+l+'</div>'+num(k)+'</div>';
  summary.innerHTML='<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap"><span style="font-size:13px;color:#c3cedb">'+r.date+' · '+(r.source==='archive'?'旧Excel':'アプリ月次')+'</span><span style="font-size:12px;color:#aebacb">'+(metric==='overview'?'純金融資産':labels[metric])+'</span></div>'+
   '<div style="font-size:clamp(24px,5vw,35px);font-weight:760;line-height:1.25;color:'+colors[metric==='overview'?'net':metric]+';font-variant-numeric:tabular-nums" title="'+fmt(metric==='overview'?r.net:r[metric])+'">'+fmt(metric==='overview'?r.net:r[metric])+'</div>'+
   '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px">'+sub('deposits','預金')+sub('investments','金融資産（iDeCo含む）')+sub('ideco','うちiDeCo')+sub('debt','負債')+'</div>';
  const idx=available.indexOf(r),slider=q('wealthMonthV292');if(slider)slider.value=String(idx);
  const prev=q('wealthPrevV292'),next=q('wealthNextV292');if(prev)prev.disabled=idx===0;if(next)next.disabled=idx===available.length-1;
  if(chart.geometry){
   const {x,y}=chart.geometry,key=metric==='overview'?'net':metric,xx=x(r.month);
   const line=q('wealthPickLineV292'),dot=q('wealthPickDotV292');
   if(line){line.setAttribute('x1',xx);line.setAttribute('x2',xx)}
   if(dot&&validMoney(r[key])){dot.setAttribute('cx',xx);dot.setAttribute('cy',y(r[key]));dot.removeAttribute('visibility')}
  }
 }
 setSelected(available.indexOf(selected));
 const slider=q('wealthMonthV292');
 if(slider){slider.oninput=()=>setSelected(Number(slider.value));q('wealthPrevV292').onclick=()=>setSelected(Number(slider.value)-1);q('wealthNextV292').onclick=()=>setSelected(Number(slider.value)+1);}
 const svg=q('wealthPlotV292');
 if(svg&&chart.geometry)svg.onclick=e=>{
  const rect=svg.getBoundingClientRect(),px=(e.clientX-rect.left)*chart.geometry.W/rect.width;
  let index=0,best=Infinity;available.forEach((r,i)=>{const d=Math.abs(chart.geometry.x(r.month)-px);if(d<best){best=d;index=i}});setSelected(index);
 };
 q('wealthMetricV292').onchange=e=>{metric=e.target.value;render(st)};
 q('wealthPeriodV292').onchange=e=>{period=e.target.value;render(st)};
 q('wealthSourceV292').onchange=e=>{source=e.target.value;chosenMonth=null;render(st)};
 return m;
}
if(typeof document!=='undefined'&&root.addEventListener)root.addEventListener('resize',()=>{
 const host=document.getElementById('householdWealthHistoryV292');
 if(lastState&&host?.offsetWidth)render(lastState);
});
const api={FORMAT,KEY,IDECO_FORMAT,IDECO_KEY,RAKUTEN_FORMAT,validate,prepare,mergeBackup,validateIdecoPatch,prepareIdeco,validateRakutenPatch,prepareRakuten,model,render,normalizeRow,timeline,monthlyHistoryRows,chartGeometry,plotSvg};
root.householdWealthHistoryV292=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
