'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const st={settings:{cash:100000,salary:0},masters:{cards:[{id:'c',name:'TEST',active:true,paymentMode:'FULL',monthlyBaselineAmount:1000,forecastMode:'BASELINE',closingDay:15,settlementDay:10}],fixedExpenses:[
{id:'onecard',name:'fixture_card',cadence:'ONCE',plannedDate:'2026-12-16',amount:30000,expense_scope:'SPECIAL',paymentRoute:'CARD',paymentCard:'TEST',forecastEnabled:true},
{id:'onecash',name:'fixture_cash',cadence:'ONCE',plannedDate:'2027-01-05',amount:2000,expense_scope:'SPECIAL',paymentRoute:'DIRECT'},
{id:'income',name:'fixture_income',cadence:'BIMONTHLY',plannedDate:'2027-02-07',amount:3000,economic_type:'INCOME',expense_scope:'INCOME',paymentRoute:'DIRECT'}]},events:[],rules:[],overrides:[],cardSettlements:[],cardCashflowOverrides:[],purchaseEvents:[],history:[],assets:{},cashTransactions:[]};
class FixtureDate extends Date{constructor(...a){super(...(a.length?a:['2026-12-15T08:00:00Z']))}static now(){return Date.parse('2026-12-15T08:00:00Z')}}
const win={getTreasuryStateRaw:()=>st,addEventListener:()=>{},matchMedia:()=>({matches:false})};
const document={readyState:'loading',addEventListener:()=>{},getElementById:()=>null,querySelector:()=>null,createElement:()=>({setAttribute(){},style:{}}),head:{appendChild(){}}};
const ctx={window:win,document,Date:FixtureDate,Intl,Number,String,Math,Array,Set,Map,Object,JSON,Error,Promise,structuredClone,setTimeout:()=>0,clearTimeout:()=>{},console};
vm.createContext(ctx);vm.runInContext('function generated(){return []}',ctx);
for(const name of ['cashflow-integration-v41.js','planning-model-v79.js','planning-model-v80.js','card-cycle-v81.js','card-baseline-floor-v94.js','bonus-allocation-v58.js'])vm.runInContext(fs.readFileSync(name,'utf8'),ctx,{filename:name});
const rows=Array.from(vm.runInContext('generated(400)',ctx));
assert.deepEqual(rows.filter(r=>r.master_id==='onecash').map(r=>[r.date,r.amount]),[['2027-01-05',-2000]]);
assert.equal(rows.filter(r=>r.master_id==='onecard').length,0);
assert.deepEqual(rows.filter(r=>r.master_id==='income').map(r=>[r.date,r.amount]),[2,4,6,8,10,12].map(m=>['2027-'+String(m).padStart(2,'0')+'-07',3000]));
const plan=()=>win.householdCardCycleV81.buildPlan(400).rows;
const feb=()=>plan().find(r=>r.billing_month==='2027-02');
assert.equal(feb().date,'2027-02-10');assert.equal(feb().amount,-31000);
assert.equal(plan().filter(r=>r.scheduled_fixed_total>0).length,1);
st.purchaseEvents.push({purchase_id:'actual',card:'TEST',purchase_date:'2026-12-16',billing_month:'2027-02',original_amount:30000,fixed_expense_master_id:'onecard'});
assert.equal(feb().amount,-31000);assert.equal(feb().scheduled_fixed_total,0);
const annual=win.householdPlanningV79.annualPlan({id:'a',amount:12000,cadence:'ANNUAL',dueMonth:12,lastPaidYear:2026,reserveMode:'AUTO'},new FixtureDate());
assert.equal(annual.targetYear,2027);assert.equal(annual.regular,1000);assert.equal(annual.months.length,12);
const liability=vm.runInNewContext('('+fs.readFileSync('app.js','utf8').split('\n').find(l=>l.startsWith('function treasuryLiabilityTotal'))+')');
assert.equal(liability({masters:{liabilities:[{balance:123},{referenceBalance:456},{active:false,balance:999}]},assets:{liabilities:999}}),579);
assert.equal(liability({assets:{liabilities:500}}),500);
console.log('PLANNING_MASTER_V246_PASS');
