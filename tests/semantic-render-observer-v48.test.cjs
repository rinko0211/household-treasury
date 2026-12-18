const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('semantic-ui-v48.js', 'utf8');
const start = source.indexOf('  function renderAll(){');
const end = source.indexOf("  if(document.readyState==='loading')", start);
assert(start >= 0 && end > start);
const methods = ['prepareTransactionsPage','ensureReview','ensureFixedMaster','ensureCardSettings',
  'renderTransactions','renderReview','renderFixed','renderCardSettings','renderCashflowTable',
  'renderDashboardSemantic','patchCardDetails'];
let active = false, rendered = 0, observer, nextTimer = 0;
const visible = new Set(['transactions']);
const timers = new Map();
const context = {
  document: {querySelector: () => ({}), addEventListener: () => {}},
  $: id => ({classList: {contains: () => visible.has(id)}}),
  window: {addEventListener: () => {}},
  MutationObserver: class {
    constructor(callback) { this.callback = callback; observer = this; }
    observe() { active = true; }
    disconnect() { active = false; }
  },
  setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
  clearTimeout(id) { timers.delete(id); }
};
for (const name of methods) context[name] = () => {
  if (name === 'renderTransactions') {
    rendered++;
    if (active) observer.callback();
  }
};
vm.createContext(context);
vm.runInContext('let observer=null,timer=null;\n' + source.slice(start, end) + '\nboot();', context);
assert.equal(rendered, 1);
assert.equal(timers.size, 0, 'Initial render should not schedule a second render');
observer.callback(); // A real external DOM update.
assert.equal(timers.size, 1);
const callback = [...timers.values()][0]; timers.clear(); callback();
assert.equal(rendered, 2);
assert.equal(timers.size, 0, 'The observer must ignore mutations made by renderAll');
assert.equal(active, true, 'Observation resumes for later external updates');
visible.clear(); visible.add('settings');
context.window.renderSemanticUiV48();
assert.equal(rendered, 2, 'Hidden transaction rows should not be rebuilt on Settings');
assert.equal(timers.size, 0);
console.log('PASS semantic UI observer does not redraw itself');
