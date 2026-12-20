(() => {
  const CARD_ID='forecastCardV38';
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const yen=n=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:'JPY',maximumFractionDigits:0}).format(Number(n)||0);
  const stateNow=()=> (window.getTreasuryStateRaw||window.getTreasuryState)?.()||{};
  const isoDate=d=>{const x=new Date(d);return Number.isNaN(x.getTime())?'':`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};
  const todayIso=()=>isoDate(new Date());
  let observer=null,renderTimer=null;

  function addDays(date,days){const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+days);return isoDate(d)}
  function liabilityAmount(x){
    for(const v of [x?.balance,x?.referenceBalance,x?.reference_balance]){
      if(v!==null&&v!==''&&Number.isFinite(Number(v))&&Number(v)>0)return Math.abs(Number(v));
    }
    return 0;
  }
  function liabilityDue(x){
    for(const v of [x?.dueDate,x?.payoffDate,x?.targetDate,x?.targetPayoff]){
      const s=String(v||'').trim();
      if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
      if(/^\d{4}-\d{2}$/.test(s))return `${s}-28`;
    }
    return'';
  }
  function isDebtEvent(e){
    if(String(e?.type||'').toUpperCase()==='CARD_SETTLEMENT')return false;
    const scope=String(e?.expense_scope||e?.future_kind||e?.ordinary_or_special||'').toUpperCase();
    const type=String(e?.type||'').toUpperCase();
    return scope==='DEBT'||type.includes('DEBT')||type.includes('LOAN');
  }
  function coreForecast(days){
    const st=stateNow();let bal=Number(st.settings?.cash)||0,low=bal,lowDate=todayIso(),rows=[];
    const events=typeof generated==='function'?generated(days):[];
    for(const e of events){bal+=Number(e.amount)||0;rows.push({...e,balance:bal});if(bal<low){low=bal;lowDate=e.date}}
    return{rows,low,lowDate,endBalance:bal};
  }
  function shortTermLiabilityMetrics(st,days=180){
    const from=todayIso(),to=addDays(from,days),dated=[],undated=[];
    for(const x of st.masters?.liabilities||[]){
      if(x.active===false)continue;const amount=liabilityAmount(x);if(!amount)continue;const due=liabilityDue(x);
      if(!due){undated.push({name:x.name||'負債',amount});continue}
      if(due>=from&&due<=to)dated.push({name:x.name||'負債',amount,due,reference:x.balance==null&&x.referenceBalance!=null});
    }
    const gross=dated.reduce((a,x)=>a+x.amount,0);
    const scheduled=(typeof generated==='function'?generated(days):[]).filter(e=>isDebtEvent(e)&&Number(e.amount)<0).reduce((a,e)=>a+Math.abs(Number(e.amount)||0),0);
    const additional=Math.max(0,gross-scheduled);
    return{dated,undated,gross,scheduled:Math.min(gross,scheduled),additional};
  }

  if(typeof forecast==='function'){
    forecast=function forecastV38(days=90){
      const st=stateNow(),requested=Math.max(0,Number(days)||90),core=coreForecast(requested),safeCore=requested>=180?core:coreForecast(180);
      const safety=Math.max(0,Number(st.settings?.reserve)||0),reserved=Math.max(0,Number(st.settings?.reservedSpecial)||0),liab=shortTermLiabilityMetrics(st,180);
      const safeToSpend=Math.max(0,safeCore.low-safety-reserved-liab.additional);
      return{...core,safeToSpend,safeHorizonDays:180,safeBaseLow:safeCore.low,safetyFloor:safety,reservedSpecial:reserved,shortTermLiabilities:liab.additional,shortTermLiabilitiesGross:liab.gross,scheduledDebtWithinForecast:liab.scheduled};
    };
  }

  function ensureHorizon(){
    const sel=$('forecastHorizon');if(!sel)return;
    if(![...sel.options].some(o=>o.value==='180')){const o=document.createElement('option');o.value='180';o.textContent='6か月';sel.appendChild(o)}
  }
  function boot(){
    ensureHorizon();
    window.householdShortTermLiabilitiesV38=()=>shortTermLiabilityMetrics(stateNow(),180);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else setTimeout(boot,0);
})();