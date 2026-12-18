const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('index.html','utf8');
const loader = fs.readFileSync('sync-v26.js','utf8');
const sanitizer = fs.readFileSync('sync-state-sanitizer-v22.js','utf8');
const sw = fs.readFileSync('sw.js','utf8');
for(const path of ['vendor/supabase-js-2.105.0.umd.js?v=258','sync-v26.js?v=258','sync-v24.js?v=258','semantic-ui-v48.js?v=252',
  'sync-state-sanitizer-v22.js?v=256','app.js?v=253']){
  const owner = path.startsWith('sync-v24')?loader:path.startsWith('semantic-ui')?sanitizer:html;
  assert(owner.includes(path), `Loader does not request ${path}`);
  assert(sw.includes(path), `Service worker does not cache ${path}`);
}
assert(html.indexOf('vendor/supabase-js-2.105.0.umd.js?v=258')<html.indexOf('sync-v26.js?v=258') && html.indexOf('sync-v26.js?v=258')<html.indexOf('app.js?v=253'),
  'Start module fetching while HTML is parsed');
assert.equal((html.match(/sync-v26.js\?v=258/g)||[]).length,1);
console.log('PASS startup sync and cache asset versions agree');
