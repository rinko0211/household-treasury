const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('semantic-ui-v48.js', 'utf8');
const start = source.indexOf('  function fixedRow(');
const end = source.indexOf('  function renderFixed()', start);
assert(start >= 0 && end > start);
const context = {
  esc: x => String(x ?? ''), yen: x => String(x), categoryPath: () => '',
  SPEND_LABEL: {}, ECON_LABEL: {INCOME:'収入'}, ROUTE_LABEL: {DIRECT:'直接'},
  ROUTES: ['DIRECT','CARD','TRACK_ONLY'], ECON: ['EXPENSE','INCOME'],
  catOptions: () => '', subOptions: () => '', paymentCards: () => []
};
vm.createContext(context);
vm.runInContext(source.slice(start, end) + '\nthis.fixedRow = fixedRow;', context);
const html = context.fixedRow({id:'income',name:'隔月給付',economic_type:'INCOME',
  cadence:'BIMONTHLY',paymentRoute:'CARD',amount:1000,plannedDate:'2026-12-01'}, {});
assert.match(html, /<select data-f-route disabled>/);
assert.match(html, /<select data-f-card disabled>/);
assert.match(html, /<option value="DIRECT" selected>/);
assert.match(html, /<select data-f-spend disabled>/);
assert.match(html, /<select data-f-cat disabled>/);
console.log('PASS income master grays out irrelevant expense and card fields');
const reviewStart = source.indexOf('  function reviewHtml(');
const reviewEnd = source.indexOf('  function renderReview()', reviewStart);
assert(reviewStart >= 0 && reviewEnd > reviewStart);
Object.assign(context, {
  recordName: () => '収入', recordDate: () => '2026-12-01',
  recordSource: () => '銀行', recordAmount: () => 1000
});
vm.runInContext(source.slice(reviewStart, reviewEnd) + '\nthis.reviewHtml = reviewHtml;', context);
const review = context.reviewHtml({kind:'cash',id:'income',o:{economic_type:'INCOME'}});
for (const attr of ['spend','cat','sub'])
  assert.match(review, new RegExp(`<select data-v48-${attr} disabled>`));
console.log('PASS income review grays out expense-only fields');
assert.match(review, /data-v48-review-save>明細を保存/);
assert.match(review, /type="checkbox" data-v48-review-remember/);
assert.equal((review.match(/data-v48-review-save>/g)||[]).length, 1);
assert.doesNotMatch(review, /保存して記憶/);
assert.match(source, /data-v108-tx-save>明細を保存/);
assert.doesNotMatch(source, /data-v108-tx-next>/);
console.log('PASS editors expose one save action and optional rule checkbox');
