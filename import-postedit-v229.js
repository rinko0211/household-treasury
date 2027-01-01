/* v229 — Post-import review uses the canonical 支出 editor; no second form. */
(()=>{
'use strict';
if(window.householdImportPostEditV229)return;
const STORAGE_KEY='householdPostImportReviewV229';
const MAX_ITEMS=400;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','"':'&#39;'}[c]));
const yen=n=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
const key=(kind,id)=>kind+'\u0000'+id;
const raw=()=> (window.getTreasuryStateRaw||window.getTreasuryState)?.()||{};
const sourceRows=(st,kind)=>kind==='purchase'?st.purchaseEvents||[]:
  kind==='cash_expense'?st.cashExpenses||[]:st.cashTransactions||[];
const rowId=(kind,row,i)=>String(kind==='purchase'?row.purchase_id||'purchase:'+i:
  kind==='cash_expense'?row.id||'cash-expense:'+i:row.id||'cash:'+i);
function snapshot(st=raw()){
 const entries=new Map();
 for(const kind of ['purchase','cash_expense','cash']){
  sourceRows(st,kind).forEach((row,i)=>{
   const id=rowId(kind,row,i);
   entries.set(key(kind,id),{kind,id});
  });
 }
 return entries;
}
function difference(before,after){
 const added=[];
 for(const [k,item] of after){
  const previous=before.get(k);
  if(!previous)added.push({kind:item.kind,id:item.id});
 }
 return added;
}
let items=[],host=null,current=null,lastConfirmed=0;
function persistReview(){
 try{window.localStorage?.setItem(STORAGE_KEY,JSON.stringify(items.slice(-MAX_ITEMS)))}catch{}
}
function loadReview(){
 try{
  const value=JSON.parse(window.localStorage?.getItem(STORAGE_KEY)||'[]');
  if(Array.isArray(value))items=value.filter(x=>
   x&&['purchase','cash_expense','cash'].includes(x.kind)&&typeof x.id==='string'&&
   x.id.length<=1000&&x.reviewed!==true).slice(-MAX_ITEMS).map(x=>({kind:x.kind,id:x.id,allowExcluded:x.allowExcluded===true,reviewed:false}));
  persistReview();
 }catch{items=[]}
}
function lookup(item,st=raw()){
 if(!item)return null;
 return sourceRows(st,item.kind).find((row,i)=>rowId(item.kind,row,i)===String(item.id))||null;
}
function itemName(item,row){
 return item.kind==='purchase'?row.merchant_raw||row.merchant_normalized||'カード利用':
  item.kind==='cash_expense'?row.description||'支出':row.description_raw||row.description||'銀行明細';
}
function itemDate(item,row){return item.kind==='purchase'?row.purchase_date:row.date}
function itemAmount(item,row){return Math.abs(Number(item.kind==='purchase'?row.original_amount:row.amount)||0)}
function label(item,row){
 if(!row)return '別の支払方法に変更済み／元明細なし';
 const spend=/^\d{4}-(WINTER|SPRING)$/.test(String(row.bonus_period_v241||''))?'ボーナス':row.spending_class==='SPECIAL'?'特別費':'通常費';
 const nature=String(row.expense_bucket_v193||row.cost_nature||'AUTO');
 const n={PERSONAL:'個人費',FIXED:'固定費',VARIABLE:'変動費',REVIEW:'要確認',AUTO:'自動判定'}[nature]||'自動判定';
 const owner=nature==='PERSONAL'?row.personal_owner_v193==='wife'?'（妻）':row.personal_owner_v193==='self'?'（本人）':'（対象未設定）':'';
 return spend+' / '+n+owner;
}
function needsReview(row,item){
 if(!row||row.deleted===true||row.deleted_at||row.absorbed===true||row.manually_deleted_v192||
    row.cardStatementV301?.pending||row.reconciliation_status==='ABSORBED_DUPLICATE')return false;
 return item?.allowExcluded===true||(row.count_in_spending!==false&&row.reference_only_v200!==true);
}
function nextFor(kind,id){
 const index=items.findIndex(x=>x.kind===String(kind)&&x.id===String(id)),st=raw();
 if(index<0)return items.find(x=>!x.reviewed&&needsReview(lookup(x,st),x))||null;
 for(let step=1;step<items.length;step++){
  const next=items[(index+step)%items.length];
  if(!next.reviewed&&needsReview(lookup(next,st),next))return {kind:next.kind,id:next.id};
 }
 return null;
}
function mount(){
 if(host?.isConnected)return host;
 const grid=document.querySelector('#imports .grid');
 if(!grid)return null;
 host=$('postImportReviewV229');
 if(host)return host;
 host=document.createElement('section');
 host.id='postImportReviewV229';
 host.className='card full';
 host.style.cssText='margin-top:4px;overflow-wrap:anywhere';
 host.innerHTML='<div class="title" style="margin-bottom:6px">取込直後の明細を確認・編集</div>'+
  '<p class="tiny" id="postImportReviewStatusV229" role="status" aria-live="polite"></p>'+
  '<p class="tiny">取込済みの明細を支出ページと同じフォームで編集できます。編集を保存すると次の明細に進みます。</p>'+
  '<div id="postImportReviewListV229" style="max-height:260px;overflow:auto;margin-top:9px"></div>'+
  '<div id="postImportInlineEditorV229" style="margin-top:12px"></div>'+
  '<div class="controls" style="margin-top:9px"><button type="button" class="btn secondary" data-postimport-confirm-all>すべて確認済みにする</button><button type="button" class="btn secondary" data-postimport-hide>この一覧を閉じる</button></div>';
 const importCard=$('importResults')?.closest('.card');
 if(importCard?.parentElement===grid)importCard.after(host);else grid.insertBefore(host,grid.firstChild);
 host.addEventListener('click',event=>{
  const btn=event.target.closest?.('[data-postimport-kind]');
  if(btn){open(btn.dataset.postimportKind,btn.dataset.postimportId);return}
  const confirmAll=event.target.closest?.('[data-postimport-confirm-all]');
  if(confirmAll||event.target.closest?.('[data-postimport-hide]')){
   const editor=$('transactionEditorV108');
   if(editor?._editContext?.source==='imports'&&editor.style.display!=='none')
     editor.querySelector('[data-v108-tx-close]')?.click();
   lastConfirmed=confirmAll?items.length:0;
   if(confirmAll){items=[];persistReview()}
   current=null;renderList();
   if(!confirmAll)host.hidden=true;
  }
 });
 host.hidden=!items.length;
 renderList();
 return host;
}
function renderList(){
 if(!mountNoRecursion())return;
 const list=$('postImportReviewListV229'),status=$('postImportReviewStatusV229');
 if(!list||!status)return;
 const st=raw(),index=new Map();
 for(const kind of ['purchase','cash_expense','cash'])sourceRows(st,kind).forEach((row,i)=>index.set(key(kind,rowId(kind,row,i)),row));
 const seen=new Set();
 const pending=items.filter(x=>{const k=key(x.kind,x.id);if(x.reviewed||seen.has(k)||!needsReview(index.get(k),x))return false;seen.add(k);return true});
 if(pending.length!==items.length){items=pending;persistReview()}
 host.hidden=!items.length&&!lastConfirmed;
 status.textContent=items.length?'未確認 '+items.length+'件':lastConfirmed?lastConfirmed+'件を確認済みにしました。':'';
 const doneButton=host.querySelector?.('[data-postimport-confirm-all]');
 if(doneButton)doneButton.hidden=!items.length;
 list.innerHTML=items.map(item=>{
  const id=key(item.kind,item.id),row=index.get(id),selected=current===id;
  return '<button type="button" class="btn secondary" data-postimport-kind="'+esc(item.kind)+
   '" data-postimport-id="'+esc(item.id)+'" style="display:flex;width:100%;gap:8px;align-items:center;'+
   'justify-content:space-between;text-align:left;margin-top:6px;white-space:normal;'+
   (selected?'border-color:var(--accent);':'')+'">'+
   '<span style="min-width:0"><b>'+esc(row?itemName(item,row):'支払方法を変更した明細')+'</b>'+
   '<span class="tiny" style="display:block">'+esc(row?String(itemDate(item,row)||'')+' ・ '+label(item,row):
     '支払方法変更済み')+'</span></span>'+
   '<span style="flex-shrink:0;text-align:right"><b>'+ (row?yen(itemAmount(item,row)):'—')+
   '</b><span class="tiny" style="display:block">'+'編集する'+'</span></span></button>';
 }).join('');
}
function mountNoRecursion(){return host?.isConnected?host:null}
function open(kind,id){
 const item=items.find(x=>x.kind===kind&&x.id===id),node=$('postImportInlineEditorV229');
 if(!item||!lookup(item)||!node)return;
 const fn=window.openSemanticTransactionEditorV108;
 if(typeof fn!=='function'){const status=$('postImportReviewStatusV229');if(status)status.textContent='編集フォームを読み込めません。再読み込みしてください。';return}
 current=key(kind,id);
 renderList();
 fn(kind,id,{inlineHost:node});
}
function receive(records,autoOpen=true){
 if(!Array.isArray(records)||!records.length)return;
 let appended=0,first=null;
 const st=raw();
 for(const ref of records){
  const kind=String(ref?.kind||''),id=String(ref?.id||'');
  if(!['purchase','cash_expense','cash'].includes(kind)||!id||id.length>1000)continue;
  const item={kind,id,allowExcluded:ref.allowExcluded===true,reviewed:false};
  if(!needsReview(lookup(item,st),item))continue;
  if(items.some(x=>x.kind===kind&&x.id===id))continue;
  items.push(item);appended++;if(!first)first={kind,id};
 }
 if(!appended)return;
 lastConfirmed=0;
 if(items.length>MAX_ITEMS)items=items.slice(-MAX_ITEMS);
 persistReview();
 if(!mount())return;host.hidden=false;renderList();
 if(autoOpen&&first){
  open(first.kind,first.id);
  if($('imports')?.classList?.contains('active'))
   host.scrollIntoView?.({block:'start',behavior:'auto'});
 }
}
function install(){
 if(typeof importOne!=='function')return false;
 if(importOne.__postImportReviewV229)return true;
 const previous=importOne;
 importOne=async function(file){
  const before=snapshot();
  const result=await previous(file);
  if(!result?.skipped&&!result?.cancelled){
   const refs=difference(before,snapshot());
   receive([...(result?.editableRecords||[]),...refs]);
   window.householdCrossSourceAuditV201?.notifyAfterImport?.(refs,{pdf:/^MDC_PDF_/i.test(String(file?.name||''))});
  }
  return result;
 };
 importOne.__postImportReviewV229=true;
 return true;
}
window.householdImportPostEditV229={snapshot,difference,nextFor,receive,mount,open,install};
loadReview();
window.addEventListener?.('treasury:expenses-imported',event=>{
 const refs=event?.detail?.records;
 if(refs?.length){receive(refs);window.householdCrossSourceAuditV201?.notifyAfterImport?.(refs)}
 if(event?.detail?.source==='MDC_PDF')window.householdCrossSourceAuditV201?.notifyAfterImport?.([],{pdf:true});
});
window.addEventListener?.('treasury:import-review-saved',event=>{
 const kind=String(event?.detail?.kind||''),id=String(event?.detail?.id||'');
 const item=items.find(x=>x.kind===kind&&x.id===id);
 if(!item)return;
 // Advance to the next still-pending imported record after a successful save.
 const next=nextFor(kind,id);
 items=items.filter(x=>x!==item);
 const wasEditing=current===key(kind,id);
 if(wasEditing)current=null;
 persistReview();
 renderList();
 if(wasEditing&&next&&items.some(x=>x.kind===next.kind&&x.id===next.id)){
  // Defer opening until the canonical editor has finished its save/close cycle.
  window.setTimeout?.(()=>{
   if(items.some(x=>x.kind===next.kind&&x.id===next.id)&&needsReview(lookup(next),next))open(next.kind,next.id);
  },0);
 }
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{if(items.length)mount();install()},{once:true});
else {if(items.length)mount();install()}
if(!install())window.setTimeout?.(install,0);
})();
