(() => {
  // The source loader is retained in deployments as a fallback for a failed
  // content-addressed loader request. Never change or restore financial state.
  let attempted=false;
  function check(){
    if(window.__householdConsolidatedUiV70||attempted)return;
    if(typeof window.getTreasuryState!=='function')return;
    attempted=true;
    const script=document.createElement('script');
    script.src='./sync-state-sanitizer-v22.js?v=270';
    script.async=false;
    script.setAttribute('data-runtime-loader-recovery','1');
    document.head.appendChild(script);
  }
  if(document.readyState==='complete')check();
  else window.addEventListener('load',check,{once:true});
})();
