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

test('the chart adds 180 and 365 day forecasts with either control path',()=>{
 const chart=source.slice(source.indexOf('  function ensureCashflowChart('),source.indexOf('  function renderSvg('));
 for(const hasControl of [false,true]){
  const elements=new Map();
  const grid={insertBefore(el){elements.set(el.id,el)}};
  const makeSelect=()=>({value:'90',options:[],appendChild(child){this.options.push(child)},addEventListener(){}});
  if(hasControl){
   const existing=makeSelect();
   existing.options.push({value:'180',textContent:'6か月'});
   existing.value='180';
   elements.set('forecastHorizon',existing);
  }
  const document={
   getElementById:id=>elements.get(id),
   querySelector:()=>grid,
   createElement:tag=> tag==='select'?makeSelect():tag==='option'?{}:{
    querySelector:()=>({appendChild(el){elements.set(el.id,el)}})
   }
  };
  let days;
  const context={document,renderCashflowChart(){},forecast:h=>{days=h;return {rows:[]}},
   state:{settings:{}},today:()=>'2027-01-01'};
  vm.runInNewContext(chart+'\nensureCashflowChart()',context);
  const horizon=elements.get('forecastHorizon');
  assert.equal(horizon.options.filter(x=>x.value==='180').length,1);
  assert.equal(horizon.value,hasControl?'180':'90');
  horizon.value='180';
  assert.equal(vm.runInNewContext(chart+'\nbuildModel().horizon',context),180);
  assert.equal(days,180);
  assert.equal(horizon.options.filter(x=>x.value==='365').length,1);
  assert.equal(horizon.options.find(x=>x.value==='365').textContent,'1年（365日）');
  horizon.value='365';
  assert.equal(vm.runInNewContext(chart+'\nbuildModel().horizon',context),365);
  assert.equal(days,365);
 }
});

test('manual bonus plans, linked events and bank deposits affect the forecast once',()=>{
 const st={
   settings:{salaryDay:18},events:[],
   bonusPlans:[
     {id:'summer',date:'2027-06-30',name:'夏賞与',expected_amount:430000},
     {id:'winter-auto',source_event_id:'winter',date:'2027-12-10',name:'冬賞与',expected_amount:470000,autoCreated:true}
   ],
   cashTransactions:[]
 };
 const summer={id:'summer-event',date:'2027-06-30',name:'夏賞与',amount:430000,type:'INCOME_BONUS'};
 const winter={id:'winter',date:'2027-12-10',name:'冬賞与',amount:470000,type:'INCOME_BONUS'};
 const context={
   document:{readyState:'loading',addEventListener(){}},
   getTreasuryStateRaw:()=>st,structuredClone,console
 };
 context.window=context;
 vm.createContext(context);
 vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../bonus-allocation-v58.js'),'utf8'),context);
 const api=context.householdBonusAllocationV58;
 const year=rows=>Array.from(api.forecastBonusRows(st,rows,'2027-01-01','2027-12-31'));
 assert.deepEqual(year([winter]).map(x=>x.amount),[430000,470000]);
 assert.deepEqual(year([summer,winter]).map(x=>x.id),['summer-event','winter']);
 assert.deepEqual(Array.from(api.forecastBonusRows(st,[],'2027-01-01','2027-06-29')),[]);
 st.cashTransactions.push({id:'regular',date:'2027-12-18',amount:300000,cashflow_type:'INCOME_SALARY',description:'給与'});
 api.syncActualBonusPlans(st);
 assert.deepEqual(year([winter]).map(x=>x.amount),[430000,470000]);
 st.cashTransactions.push({id:'deposit',date:'2027-12-09',amount:465000,cashflow_type:'INCOME_BONUS',description:'賞与'});
 assert.deepEqual(year([winter]).map(x=>x.amount),[430000]);
});
