const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

test('final cashflow keeps ordinary card baseline plus planned special expense',()=>{
  const state={masters:{cards:[{name:'Test Card',paymentMode:'FULL',monthlyBaselineAmount:250000}]}};
  const settlement={date:'2027-01-10',name:'Test Cardカード支払',amount:-12500,type:'CARD_SETTLEMENT',card:'Test Card'};
  const specialOnly={date:'2027-02-10',name:'Test Card 見込請求',amount:-480000,type:'CARD_ESTIMATE',card:'Test Card',billing_month:'2027-02',source:'card_estimate_legacy'};
  const plan={date:'2027-02-10',name:'Test Card 見込請求',amount:-730000,type:'CARD_ESTIMATE',card:'Test Card',billing_month:'2027-02',baseline_amount:250000,planned_special_total:480000};
  const window={getTreasuryStateRaw:()=>state,householdCardCycleV81:{sameCard:(a,b)=>a===b,buildPlan:()=>({rows:[plan]})}};
  const context={window,generated:()=>[settlement,specialOnly]};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../card-cashflow-authority-v256.js'),'utf8'),context);
  const rows=context.generated(180);
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.type==='CARD_ESTIMATE').amount,-730000);
  assert.equal(rows.find(r=>r.type==='CARD_SETTLEMENT').amount,-12500);
});
