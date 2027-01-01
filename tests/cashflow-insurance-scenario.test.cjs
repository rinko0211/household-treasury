const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../cashflow-chart-v21.js'),'utf8');
const code=source.slice(source.indexOf('  function insuranceEvent('),source.indexOf('  function ensureCashflowChart('));
function run(rows,amount=300000){
 const points=[{index:0,date:'2027-01-01',balance:1000000}];
 rows.forEach((r,i)=>points.push({index:i+1,date:r.date,balance:points[i].balance+r.amount}));
 return vm.runInNewContext(code+'\nscenarioRows(model)',{model:{f:{rows},points,salaryDay:18},insurance:()=>amount,allowance:()=>0,insuranceDateFallback:'2027-01-25'});
}
test('typed English insurance, same-day preceding event, changed scenario amount',()=>{
 const rows=[{date:'2027-01-25',amount:-10000},{date:'2027-01-25',amount:300000,type:'INCOME_INSURANCE',name:'Wisdom tooth insurance estimated'},{date:'2027-02-10',amount:-400000}];
 const p=run(rows,200000);
 assert.equal(p[1].baseline,990000);assert.equal(p[1].withInsurance,990000);
 assert.equal(p[3].baseline,590000);assert.equal(p[3].withInsurance,790000);
});
test('legacy Japanese and no registered event',()=>{
 const p=run([{date:'2027-01-25',amount:300000,name:'保険金'}]);assert.equal(p[1].baseline,1000000);assert.equal(p[1].withInsurance,1300000);
 const q=run([{date:'2027-02-10',amount:-100000}]);assert.equal(q[1].baseline,900000);assert.equal(q[1].withInsurance,1200000);
});
