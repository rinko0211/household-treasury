// v119 stable sync loader: keep only the PostgREST cache-buster cleanup.
// All compatibility/safety logic now lives directly in sync-v24.js.
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  try {
    const raw = typeof input === 'string' ? input : input?.url;
    if (raw) {
      const u = new URL(raw, location.href);
      if (u.hostname === 'vqgofvnqmformckkkyur.supabase.co' && u.pathname === '/rest/v1/household_sync_state') {
        u.searchParams.delete('_');
        if (typeof input === 'string') input = u.toString();
        else input = new Request(u.toString(), input);
      }
    }
  } catch {}
  return nativeFetch(input, init);
};

// Load the local SDK without blocking HTML parsing or navigation.
if(!window.supabase?.createClient){
 await new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='./vendor/supabase-js-2.105.0.umd.js?v=258';
   script.onload=resolve;script.onerror=()=>reject(new Error('同期ライブラリの読み込み失敗'));
   document.head.appendChild(script);
 });
}
await import('./sync-v24.js?v=258');
