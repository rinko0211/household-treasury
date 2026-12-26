/* Historical household wealth: reference snapshots only, never an account or transaction. */
(function(root){
'use strict';
const FORMAT='treasury-wealth-history-v1', KEY='wealthArchiveV292';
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
function model(st){
 const archived=[];
 for(const r of Array.isArray(st?.[KEY])?st[KEY]:[])try{archived.push(normalizeRow(r))}catch{}
 archived.sort((a,b)=>a.date.localeCompare(b.date));
 const app=new Map();
 for(const h of Array.isArray(st?.history)?st.history:[]){
  const month=String(h?.month||'');if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))continue;
  const vals=['bank','investment','ideco','other','liabilities'].map(k=>h[k]===undefined?0:h[k]);
  if(!vals.every(validMoney))continue;
  const [deposits,invest,ideco,other,debt]=vals,investments=invest+ideco+other;
  app.set(month,{month,net:deposits+investments-debt,deposits,investments,debt,ideco});
 }
 return {archive:archived,app:[...app.values()].sort((a,b)=>a.month.localeCompare(b.month))};
}
const fmt=n=>n===null||n===undefined?'—':new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(n);
const ordinal=m=>Number(m.slice(0,4))*12+Number(m.slice(5,7));
let metric='net',period='all';
function render(st){
 if(typeof document==='undefined')return model(st);
 const host=document.getElementById('householdWealthHistoryV292');if(!host)return;\n if(host.parentNode?.firstElementChild!==host)host.parentNode?.prepend(host);
 const m=model(st);
 // The app month and dated legacy record remain separate even when overlapping.
 const series=[{label:'旧Excel（推計混在）',color:'#60a5fa',dash:'6 4',points:m.archive.map(r=>({month:r.date.slice(0,7),date:r.date,v:r[metric]}))},
 {label:'アプリ月次記録',color:'#6ee7b7',dash:'',points:m.app.map(r=>({month:r.month,date:r.month,v:r[metric]}))}];
 const all=series.flatMap(s=>s.points),lastMonth=all.map(p=>p.month).sort().at(-1);
 const cutoff=period==='all'||!lastMonth?-Infinity:ordinal(lastMonth)-Number(period)+1;
 const shown=series.map(s=>({...s,points:s.points.filter(p=>ordinal(p.month)>=cutoff)}));
 const valid=shown.flatMap(s=>s.points.filter(p=>validMoney(p.v)));
 const makeSelect=(id,options,selected)=>'<select id="'+id+'" aria-label="'+(id==='wealthMetricV292'?'資産項目':'期間')+'">'+options.map(([v,l])=>'<option value="'+v+'"'+(v===selected?' selected':'')+'>'+l+'</option>').join('')+'</select>';
 let plot='<div class="muted" style="padding:24px 0">資産履歴JSONは通常の取込画面から追加できます。今月のスナップショットは下の既存機能を使ってください。</div>';
 if(valid.length){
  const W=720,H=280,L=58,R=18,T=18,B=40,pw=W-L-R,ph=H-T-B;
  const xs=valid.map(p=>ordinal(p.month)),loX=Math.min(...xs),hiX=Math.max(...xs);
  const values=valid.map(p=>p.v),lo=Math.min(0,...values),hi=Math.max(1,...values);
  const range=hi-lo,step=Math.max(1,10**Math.floor(Math.log10(range||1))/2),min=Math.floor(lo/step)*step,max=Math.ceil(hi/step)*step;
  const x=month=>L+(hiX===loX?pw/2:(ordinal(month)-loX)/(hiX-loX)*pw),y=v=>T+(max-v)/(max-min||1)*ph;
  const grid=Array.from({length:5},(_,i)=>{const v=max-(max-min)*i/4,yy=y(v);return '<line x1="'+L+'" y1="'+yy+'" x2="'+(W-R)+'" y2="'+yy+'" stroke="#34465b"/><text x="'+(L-5)+'" y="'+(yy+4)+'" fill="#aab7c8" font-size="12" text-anchor="end">'+(v/10000).toLocaleString('ja-JP',{maximumFractionDigits:0})+'万</text>'}).join('');
  const paths=shown.map(s=>{
   let prev=null,d='';
   for(const p of s.points){
    if(!validMoney(p.v)){prev=null;continue}
    d+=(prev&&ordinal(p.month)-ordinal(prev.month)<=1?'L':'M')+x(p.month).toFixed(1)+','+y(p.v).toFixed(1)+' ';prev=p;
   }
   return '<path d="'+d+'" fill="none" stroke="'+s.color+'" stroke-width="2.5" stroke-dasharray="'+s.dash+'" vector-effect="non-scaling-stroke"/>'+s.points.filter(p=>validMoney(p.v)).map(p=>'<circle cx="'+x(p.month)+'" cy="'+y(p.v)+'" r="3" fill="'+s.color+'"><title>'+p.date+' '+fmt(p.v)+'</title></circle>').join('');
  }).join('');
  const axis=hiX===loX?[valid[0].month]:[...new Set([valid.map(p=>p.month).sort()[0],...valid.map(p=>p.month).filter(v=>v.endsWith('-01')).sort(),valid.map(p=>p.month).sort().at(-1)])].filter((v,i,a)=>i===0||i===a.length-1||ordinal(v)-loX>2&&hiX-ordinal(v)>2);
  const ticks=axis.filter((v,i)=>axis.length<=7||i%Math.ceil(axis.length/6)===0||i===axis.length-1).map(v=>'<text x="'+x(v)+'" y="'+(H-12)+'" text-anchor="middle" fill="#aab7c8" font-size="12">'+v+'</text>').join('');
  plot='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+labels[metric]+'の時系列、旧Excelとアプリの記録" style="display:block;width:100%;height:auto">'+grid+paths+ticks+'</svg>';
 }
 const newest=m.archive.at(-1),native=m.app.at(-1);
 const detailRows=m.archive.slice().reverse().map(r=>'<tr><td>'+r.date+(r.formulaDerived?' ※':'')+'</td><td>'+fmt(r.deposits)+'</td><td>'+fmt(r.investments)+'</td><td>'+fmt(r.debt)+'</td><td>'+fmt(r.net)+'</td><td>'+fmt(r.ideco)+'</td><td>'+fmt(r.reportedDeposits)+'</td></tr>').join('');
 host.innerHTML='<div class="title">家計全体の資産推移</div><div class="controls" style="margin:10px 0;flex-wrap:wrap">'+makeSelect('wealthMetricV292',Object.entries(labels),metric)+makeSelect('wealthPeriodV292',[['all','全期間'],['60','5年'],['36','3年'],['12','1年']],period)+'</div>'+
 '<div class="tiny" style="display:flex;gap:12px;flex-wrap:wrap"><span style="color:#60a5fa">┄ 旧Excel（推計混在）</span><span style="color:#6ee7b7">━ アプリ月次記録</span></div>'+plot+
 '<div class="tiny">'+(newest?'旧Excel '+m.archive.length+'件 / 最新 '+newest.date+' '+fmt(newest.net):'旧Excel未取込')+(native?' · アプリ最新 '+native.month+' '+fmt(native.net):'')+'</div>'+
 '<p class="tiny">旧Excelは当時の記録（試算・繰越含む）で未照合です。預金は口座列の合計で、原表の預金集計と異なる場合があります。未記入の負債は未確認です。現在資産、支出、予測に加算しません。欠けた期間の補間はしません。</p>'+
 (detailRows?'<details><summary>旧Excelの記録を確認</summary><div class="table" style="overflow-x:auto"><table><thead><tr><th>日付</th><th>預金</th><th>金融資産</th><th>負債</th><th>純資産</th><th>iDeCo</th><th>原表預金</th></tr></thead><tbody>'+detailRows+'</tbody></table></div><div class="tiny">※口座または負債に計算式あり（推計とは限りません）</div></details>':'');
 host.querySelector('#wealthMetricV292').onchange=e=>{metric=e.target.value;render(st)};
 host.querySelector('#wealthPeriodV292').onchange=e=>{period=e.target.value;render(st)};
 return m;
}
const api={FORMAT,KEY,validate,prepare,mergeBackup,model,render,normalizeRow};
root.householdWealthHistoryV292=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
