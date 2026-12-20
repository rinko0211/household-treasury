'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('cashflow-salary-canonical-v135.js','utf8');
const win={addEventListener(){}};
vm.runInNewContext(source,{window:win,Date,Number,String,Math,Array});
const sc=win.householdSalaryCanonicalV135;
const st={settings:{salary:575612,salaryDay:18,salaryScheduleV247:[{from:'2027-02',amount:620000},{from:'2027-01',amount:580000}]},cashTransactions:[]};
assert.equal(sc.salaryForMonth(st,'2026-12'),575612);
assert.equal(sc.salaryForMonth(st,'2027-01'),580000);
assert.equal(sc.salaryForMonth(st,'2027-04'),620000);
const rows=sc.normalize([{date:'2027-01-18',name:'給与',amount:575612,generated:true,type:'SALARY',source:'settings_salary'}],st,'2026-12-18',100);
assert.deepEqual(Array.from(rows,r=>[r.date,r.amount]),[['2026-12-18',575612],['2027-01-18',580000],['2027-02-18',620000],['2027-03-18',620000]]);
st.settings.cashAsOf='2027-01-18';
st.cashTransactions.push({date:'2027-01-18',amount:581000,cashflow_type:'INCOME_SALARY',account:'main',balance_after:1000000});
assert.ok(!sc.normalize([],st,'2027-01-18',60).some(x=>x.date==='2027-01-18'));
const h=fs.readFileSync('expense-unified-v148.js','utf8');
const monthly=vm.runInNewContext(h.slice(h.indexOf('function monthlySurplus'),h.indexOf('function usageBuckets'))+h.slice(h.indexOf('function scopedBuckets'),h.indexOf('function bonusBuckets'))+';monthlySurplus',{n:Number});
const totals=monthly(850000,[{id:'fixed',amount:200000,items:[{amount:200000}]},{id:'variable',amount:150000,items:[{amount:150000}]},{id:'ideco',amount:12000,items:[{amount:12000}]},{id:'investment',amount:138000,items:[{amount:138000}]}]);
assert.deepEqual(JSON.parse(JSON.stringify(totals)),{expense:350000,ordinary:350000,special:0,investment:150000,nominal:350000,real:500000});
const ordinaryIncome=vm.runInNewContext(h.slice(h.indexOf('function ordinaryIncomeSummary'),h.indexOf('function render(){'))+';ordinaryIncomeSummary',{n:Number});
const decemberState={settings:{salary:510000}};
const usage={income:1504000,bonusIncome:600000,byKind:{income:[
 {incomeKind:'salary',amount:830000},
 {incomeKind:'income',label:'遡及支給',amount:70000},
 {incomeKind:'income',label:'その他の入金',amount:4000},
 {incomeKind:'bonus',label:'賞与',amount:600000}
]}};
assert.equal(ordinaryIncome(decemberState,'2026-12',usage).income,514000);
assert.equal(ordinaryIncome(decemberState,'2027-01',usage).income,904000);
assert.equal(ordinaryIncome(decemberState,'2026-12',{income:0,bonusIncome:0,byKind:{income:[]}}).income,510000);
decemberState.settings.expenseSalaryBasisByMonth={'2026-12':520000};
assert.equal(ordinaryIncome(decemberState,'2026-12',usage).income,524000);
assert.equal(usage.income,1504000);
console.log('SALARY_SURPLUS_V247_PASS');
