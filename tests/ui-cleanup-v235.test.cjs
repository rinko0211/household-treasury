'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const html=read('index.html'),css=read('ui-modern-v169.css'),hub=read('expense-unified-v148.js'),sw=read('sw.js');
assert.match(html,/<link rel="stylesheet" href="\.\/ui-modern-v169\.css\?v=\d+">/,'Base layout stylesheet must load');
assert.match(html,/<style>\.page:not\(\.active\)\{display:none\}/,'Critical first-paint CSS must be inlined');
assert.match(css,/\.page\{display:none\}\s*\.page\.active\{display:block\}/);
for(const [page,label] of Object.entries({dashboard:'ホーム',cashflow:'資金繰り',expenses:'支出',wealth:'資産',transactions:'明細',imports:'取込',settings:'設定'})){
 assert.match(html,new RegExp('data-page="'+page+'">'+label+'</button>'));
 assert.ok(html.includes('id="'+page+'"'));
}
assert.match(css,/nav\.tabs\{display:flex;flex-wrap:wrap;overflow:visible/);
assert.match(css,/#dashboard \.grid>\.kpi\{grid-column:span 6/);
assert.match(css,/hub-overview/);
assert.ok(hub.indexOf('class="hub-overview"')<hub.indexOf('収入（ボーナス除く）'));
assert.match(hub,/reviewOpen\?reviewRowsHtml\(visibleFlags,st\):''/);
assert.match(hub,/rows\.innerHTML=reviewRowsHtml\(reviewFlags,reviewState\|\|stateNow\(\)\)/);
assert.match(hub,/bindDrilldown\(rows\)/);
for(const asset of ['ui-modern-v169.css','expense-unified-v148.js']){
 const ref=html.match(new RegExp(asset.replace(/\./g,'\\.')+'\\?v=\\d+'));
 assert.ok(ref&&sw.includes(ref[0]),'HTML and worker must agree on '+asset);
}
new vm.Script(hub);
console.log('UI_CLEANUP_V235_PASS');

assert.match(hub,/if\(recoveryOpen\)\{[\s\S]*?const previousPdf=/);
assert.match(hub,/id="hubRecoveryToolsV244"/);
