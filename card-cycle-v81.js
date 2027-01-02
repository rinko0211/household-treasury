(function(root){
  'use strict';
  const norm=s=>String(s??'').normalize('NFKC').replace(/[\s　()（）［］\[\]・\-_/\.]/g,'').toUpperCase();
  const addMonths=(ym,n)=>{const [y,m]=String(ym).split('-').map(Number),d=new Date(y,m-1+n,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`};
  const lastDay=(y,m)=>new Date(y,m,0).getDate();
  const dateFor=(ym,day)=>{const [y,m]=String(ym).split('-').map(Number);return `${ym}-${String(Math.min(Math.max(1,Number(day)||1),lastDay(y,m))).padStart(2,'0')}`};
  const isoDate=d=>{const x=new Date(d);return Number.isNaN(x.getTime())?'':`${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};

  function canonicalCard(s){
    const raw=norm(s),n=raw.replace(/カード|CARD/g,'');if(!n)return'';
    if((n.includes('MUFG')&&n.includes('DC')&&n.includes('JAL'))||n==='MUFGDCJAL')return'AMBIG_MUFG_DC_JAL';
    if(/RAKUTEN|楽天/.test(raw))return'RAKUTEN';
    if(/KABU&|KABUAND|カブアンド/.test(raw))return'KABU&';
    if(/JAL/.test(raw))return'JAL';
    if(n==='D'||/DOCOMO|DCMX/.test(raw))return'D_CARD';
    if(/MUFG|三菱UFJ|ミツビシUFJ/.test(raw))return'MUFG';
    if(n==='DC'||/^DC/.test(n))return'DC';
    if(/JCB|ジェーシービー|シ゛エーシーヒ゛ー/.test(raw))return'JCB';
    return n;
  }
  function sameCard(a,b){const x=canonicalCard(a),y=canonicalCard(b);return !!x&&!!y&&x===y}
  function closingDayValue(card){
    for(const v of [card?.closingDay,card?.statementClosingDay,card?.cutoffDay]){const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=31)return n}
    return canonicalCard(card?.name)==='JAL'?15:null;
  }
  function settlementDayValue(card){
    for(const v of [card?.settlementDay,card?.paymentDay,card?.dueDay]){const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=31)return n}
    return canonicalCard(card?.name)==='JAL'?10:null;
  }
  function billingMonthForDate(date,closingDay,lagMonths=1){
    const s=String(date||'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return'';const ym=s.slice(0,7),day=Number(s.slice(8,10)),cut=Number(closingDay);
    if(!Number.isInteger(cut)||cut<1||cut>31)return ym;
    const closeYm=day<=cut?ym:addMonths(ym,1);return addMonths(closeYm,Math.max(0,Number(lagMonths)||0));
  }
  function paymentDateForSpend(card,date){const ym=billingMonthForDate(date,closingDayValue(card),1),day=settlementDayValue(card);return ym&&day?dateFor(ym,day):''}

  function projectFullBill(known, postedSpecial, planned, baseline, override) {
    const ordinary = Math.max(0, known - postedSpecial);
    const hasOverride = override != null;
    const useOrdinaryBudget = !hasOverride ||
      (!override.ordinary_projection_disabled && postedSpecial + planned > 0);
    const remainingOrdinary = useOrdinaryBudget ? Math.max(0, baseline - ordinary) : 0;
    const subtotal = known + planned + remainingOrdinary;
    const total = Math.max(subtotal, Number(override?.amount) || 0);
    return {ordinary, remainingOrdinary, adjustment: total - subtotal, total};
  }

  const pure={canonicalCard,sameCard,closingDayValue,settlementDayValue,billingMonthForDate,paymentDateForSpend,addMonths,dateFor,projectFullBill};
  if(typeof module!=='undefined'&&module.exports)module.exports=pure;
  if(!root)return;
  if(root.__cardCycleV81)return;root.__cardCycleV81=true;

  const stateNow=()=> (root.getTreasuryStateRaw||root.getTreasuryState)?.()||{};
  const paymentMode=c=>String(c?.paymentMode||c?.payment_mode||'FULL').toUpperCase()==='REVOLVING'?'REVOLVING':'FULL';
  const routeOf=m=>String(m?.paymentRoute||m?.payment_route||'DIRECT').toUpperCase();
  const baselineOf=c=>root.householdPlanningV79?.baselineOf?.(c)||0;
  const forecastMode=c=>root.householdPlanningV79?.forecastMode?.(c)||'COMPONENTS';
  const estimateKey=(card,ym)=>`ESTIMATE|${norm(card)}|${ym}`;

  function activeCards(st){return (st.masters?.cards||[]).filter(c=>c.active!==false)}
  function familyCandidates(st){return activeCards(st).filter(c=>['JAL','MUFG','DC'].includes(canonicalCard(c.name)))}
  function resolveCardName(st,raw){
    const c=canonicalCard(raw);if(!c)return String(raw||'');
    if(c==='AMBIG_MUFG_DC_JAL'){const a=familyCandidates(st);return a.length===1?a[0].name:String(raw||'')}
    const exact=activeCards(st).filter(x=>canonicalCard(x.name)===c);return exact.length===1?exact[0].name:String(raw||'');
  }
  function cardMatches(st,raw,target){const r=resolveCardName(st,raw);return sameCard(r,target)||String(r)===String(target)}
  function overrideRecord(st,card,ym){return (st.cardCashflowOverrides||[]).find(o=>
    String(o.key||'')===estimateKey(card,ym)||(
      String(o.kind||'').toUpperCase()==='ESTIMATE'&&String(o.billing_month||'')===ym&&cardMatches(st,o.card,card)))||null}
  const inactiveOverride=o=>!!o&&(
    o.include_in_forecast===false||o.exclude_from_current_cashflow===true||
    ['SUPERSEDED','EXPIRED_UNVERIFIED','SUSPENDED_UNVERIFIED'].includes(String(o.reconciliation_status||'').toUpperCase()));
  function manualOverride(st,card,ym){const o=overrideRecord(st,card,ym);return inactiveOverride(o)?null:o}
  function meaningfulActual(st,card,ym){return (st.cardSettlements||[]).find(s=>cardMatches(st,s.card,card)&&String(s.due_date||'').slice(0,7)===ym&&Number.isFinite(Number(s.amount))&&Math.abs(Number(s.amount))>0)||null}
  function purchaseAmount(p){const v=p?.cardStatementV301?.amount??p?.payment_amount;return v!==null&&v!==''&&Number.isFinite(Number(v))?Math.abs(Number(v)):Math.abs(Number(p?.original_amount)||0)}
  function masterDay(m){if(String(m?.cadence||'').toUpperCase()==='ONCE'&&/^\d{4}-\d{2}-\d{2}$/.test(String(m.plannedDate||'')))return Number(m.plannedDate.slice(8,10));for(const v of [m?.dueDay,m?.paymentDay,m?.day]){const n=Number(v);if(Number.isInteger(n)&&n>=1&&n<=31)return n}return 1}
  // An ordinary unposted card-routed fixed cost is NOT an additional card
  // liability. Preserve only explicitly budgeted annual SPECIAL purchases.
  function scheduledSpecial(m,ym){
    if(String(m.economic_type||'').toUpperCase()==='INCOME')return false;
    if(String(m.cadence||'').toUpperCase()==='ONCE')return /^\d{4}-\d{2}-\d{2}$/.test(String(m.plannedDate||''));
    if(String(m.cadence||'MONTHLY').toUpperCase()!=='ANNUAL')return false;
    const scope=String(m.expense_scope||m.spending_class||m.ordinary_or_special||'').toUpperCase();
    if(scope!=='SPECIAL')return false;
    const year=Number(String(ym).slice(0,4));
    if(Number(m.lastPaidYear)>=year)return false;
    const oneTime=m.oneTimePlanned===true||m.one_time_planned===true||
      /^(洗濯機|電動自転車)$/.test(String(m.name||''));
    if(oneTime){
      const intended=Number(m.plannedYear)||Number(String(m.createdAt||'').slice(0,4));
      if(intended&&intended!==year)return false;
    }
    return true;
  }
  function masterOccurs(m,ym){
    const cad=String(m?.cadence||'MONTHLY').toUpperCase(),month=Number(String(ym).slice(5,7));
    if(cad==='ONCE')return String(m.plannedDate||'').slice(0,7)===ym;
    if(cad==='MONTHLY')return true;
    if(cad==='SEMI_FIXED')return (m.activeMonths||m.months||[]).map(Number).includes(month);
    if(cad==='ANNUAL'){if(Number(m.lastPaidYear)>=Number(String(ym).slice(0,4)))return false;return Number(m.dueMonth||m.paymentMonth||m.annualMonth||m.month)===month}
    return false;
  }
  const isDonationBudget = m => String(m?.cadence || '').toUpperCase() === 'ANNUAL' &&
    /ふるさと納税|FURUSATO/i.test(String(m?.name || ''));

  function linkedToMaster(p,m){
    if (p?.fixed_expense_master_id) return String(p.fixed_expense_master_id) === String(m?.id || '');
    const a=norm(p?.merchant_raw||p?.merchant_normalized||''),b=norm(m?.name||'');
    if (isDonationBudget(m) && /ふるさと納税|ふるさとチョイス|さとふる|ふるなび|FURUSATO|SATOFULL/.test(a)) return true;
    if(String(m?.cadence||'').toUpperCase()==='ONCE')return !!a&&a===b&&purchaseAmount(p)===Math.abs(Number(m.amount)||0)&&String(p.purchase_date||'')===String(m.plannedDate||'');
    if(a&&b&&(a===b||a.includes(b)||b.includes(a)))return true;
    // Retailer names differ from appliance descriptions. Only match an
    // unlinked posted purchase by close amount, spending category and timing.
    const amt=purchaseAmount(p),target=Math.abs(Number(m?.amount)||0);
    const date=String(p?.purchase_date||''),scheduledYm=String(m?.dueMonth||'').padStart(2,'0');
    const createdYear=Number(String(m?.createdAt||'').slice(0,4));
    const planned=createdYear&&scheduledYm?dateFor(createdYear+'-'+scheduledYm,masterDay(m)):'';
    const days=planned&&date?Math.abs((new Date(date+'T12:00:00')-new Date(planned+'T12:00:00'))/86400000):Infinity;
    return target>=20000&&amt>0&&Math.abs(amt-target)<=Math.max(2000,target*0.1)&&days<=45&&
      String(p.category||'')===String(m.category||'')&&!!p.category;
  }
  function remainingSpecialAmount(entry, purchases) {
    const matches = purchases.filter(p => linkedToMaster(p, entry.master));
    if (!matches.length) return entry.amount;
    // The annual donation budget can be fulfilled by several separate charges.
    // For a single purchase, a linked charge still replaces the entire plan.
    if (!isDonationBudget(entry.master)) return 0;
    const imported = matches.reduce((total, p) => total + purchaseAmount(p), 0);
    return Math.max(0, entry.amount - imported);
  }

  function isPostedSpecial(p, scheduled) {
    const scope = String(p.spending_class || p.expense_scope || p.ordinary_or_special || '').toUpperCase();
    return scheduled.some(entry => linkedToMaster(p, entry.master)) || scope === 'SPECIAL' ||
      ((!scope || scope === 'UNKNOWN' || scope === 'UNCLASSIFIED') &&
        /^\d{4}-(WINTER|SPRING)$/.test(String(p.bonus_period_v241 || '')));
  }

  function rangeFor(days,fromDate){const from=/^\d{4}-\d{2}-\d{2}$/.test(String(fromDate||''))?String(fromDate):isoDate(new Date()),d=new Date(`${from}T12:00:00`);d.setDate(d.getDate()+Math.max(0,Number(days)||0));return{from,to:isoDate(d)}}

  function scheduledForCard(st,card,range){
    const byYm=new Map(),firstYm=addMonths(range.from.slice(0,7),-2),lastYm=range.to.slice(0,7);
    for(const m of st.masters?.fixedExpenses||[]){
      if(m.active===false||m.forecastEnabled===false||routeOf(m)!=='CARD'||!m.paymentCard||!cardMatches(st,m.paymentCard,card.name))continue;
      for(let ym=firstYm;ym<=lastYm;ym=addMonths(ym,1)){
        if(!masterOccurs(m,ym)||!scheduledSpecial(m,ym))continue;const spendDate=dateFor(ym,masterDay(m)),payDate=paymentDateForSpend(card,spendDate);if(!payDate||payDate<range.from||payDate>range.to)continue;
        const payYm=payDate.slice(0,7),arr=byYm.get(payYm)||[];arr.push({master:m,spendDate,payDate,amount:Math.abs(Number(m.amount)||0)});byYm.set(payYm,arr);
      }
    }
    return byYm;
  }
  function countedPurchase(p){
    // Reference-only wife items are excluded from consumption, but the real
    // card liability must remain in the cash-flow forecast until settled.
    const preserveCardClaim=p?.wife_card_claim_preserved_v205===true&&
      p?.reference_only_v200===true&&p?.personal_owner_v193==='wife'&&
      p?.count_in_spending===false;
    return (p?.count_in_spending!==false||preserveCardClaim||p?.cardStatementV301) &&
      !['ABSORBED_DUPLICATE','RECLASSIFIED_CASH_PAYMENT'].includes(String(p?.reconciliation_status||'')) &&
      !p?.is_refinance_adjustment&&!p?.is_refinanced;
  }
  function purchaseMatchesCard(st,p,card){
    // A deliberate master ID beats legacy or ambiguous CSV/PDF card labels.
    if(p.card_master_id)return String(p.card_master_id)===String(card.id);
    return cardMatches(st,p.card,card.name);
  }
  function knownForCard(st,card,ym){return (st.purchaseEvents||[]).filter(p=>countedPurchase(p)&&purchaseMatchesCard(st,p,card)&&String(p.billing_month||'')===ym)}

  function buildPlan(days=180,fromDate){
    // Historical as-of range is used by the balance reconciliation for elapsed payments.
    // Regular future forecasts still start today when fromDate is omitted.
    const st=stateNow(),range=rangeFor(days,fromDate),rows=[],warnings=[];
    for(const card of activeCards(st)){
      if(paymentMode(card)!=='FULL')continue;const settleDay=settlementDayValue(card);if(!settleDay){warnings.push({card:card.name,reason:'引落日未設定'});continue}
      const scheduled=scheduledForCard(st,card,range),months=new Set([...scheduled.keys()]);
      for(const p of st.purchaseEvents||[]){if(countedPurchase(p)&&purchaseMatchesCard(st,p,card)&&/^\d{4}-\d{2}$/.test(String(p.billing_month||'')))months.add(String(p.billing_month))}
      const base=baselineOf(card),useBaseline=base>0;
      for(let ym=range.from.slice(0,7);ym<=range.to.slice(0,7);ym=addMonths(ym,1))if(useBaseline||manualOverride(st,card.name,ym))months.add(ym);
      for(const ym of [...months].sort()){
        if(meaningfulActual(st,card.name,ym))continue;if(inactiveOverride(overrideRecord(st,card.name,ym)))continue;
        const purchases=knownForCard(st,card,ym);
        const dueDates=[...new Set(purchases.map(p=>p.cardStatementV301?.due).filter(Boolean))];
        const defaultDate=dueDates.length===1?dueDates[0]:dateFor(ym,settleDay);
        if(defaultDate<range.from||defaultDate>range.to)continue;
        if(dueDates.length>1)warnings.push({card:card.name,reason:'請求予定日が複数あります',billing_month:ym});
        if(purchases.some(p=>p.cardStatementV301)&&root.householdCardStatementV301?.bankMatch(st,card,defaultDate))continue;
        const known = purchases.reduce((sum, p) => sum + purchaseAmount(p), 0);
        const planned = scheduled.get(ym) || [];
        const sched = planned.map(entry => ({...entry, amount: remainingSpecialAmount(entry, purchases)}))
          .filter(entry => entry.amount > 0);
        const scheduledTotal = sched.reduce((sum, entry) => sum + entry.amount, 0);
        const purchaseComponents = purchases.map(p => ({
          id: String(p.purchase_id || p.id || ''),
          name: p.merchant_raw || 'カード利用',
          amount: purchaseAmount(p),
          special: isPostedSpecial(p, planned)
        }));
        const postedSpecial = purchaseComponents.reduce((sum, p) => sum + (p.special ? p.amount : 0), 0);
        const o = manualOverride(st, card.name, ym);
        const projection = projectFullBill(known, postedSpecial, scheduledTotal, base, o);
        const {ordinary, remainingOrdinary, adjustment, total: amount} = projection;
        if (amount <= 0) continue;
        const closeDay = closingDayValue(card);
        rows.push({
          id: `card-estimate:v81:${norm(card.name)}:${ym}`, date: o?.date || defaultDate,
          name: `${card.name} 見込請求`, amount: -amount, type: 'CARD_ESTIMATE', source: 'card_estimate_v81',
          generated: true, record_kind: 'FORECAST_EVENT', economic_type: 'TRANSFER', estimated: true,
          card: card.name, billing_month: ym,
          known_purchase_total: known, known_ordinary_total: ordinary, posted_special_total: postedSpecial,
          remaining_ordinary_total: remainingOrdinary, override_adjustment_total: adjustment,
          ordinary_projection_disabled: o?.ordinary_projection_disabled === true,
          scheduled_fixed_total: scheduledTotal, planned_special_total: scheduledTotal,
          component_count: purchaseComponents.length + sched.length,
          components: {
            purchases: purchaseComponents,
            scheduled: sched.map(s => ({
              name: s.master.name || '特別費予定', amount: s.amount, spend_date: s.spendDate,
              payment_date: s.payDate, master_id: s.master.id, planned_type: 'SPECIAL'
            }))
          },
          baseline_amount: base, forecast_method: o ? 'MANUAL_OVERRIDE' : useBaseline ? 'BASELINE_CYCLE_V81' : 'COMPONENTS_CYCLE_V81',
          baseline_floor_applied: useBaseline && !o && amount === base,
          card_cashflow_override: !!o, card_cashflow_override_id: o?.id || null,
          closing_day: closeDay, closing_date: closeDay ? dateFor(addMonths(ym, -1), closeDay) : '',
          settlement_day: settleDay
        });
      }
    }
    rows.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.name).localeCompare(String(b.name),'ja'));return{rows,warnings};
  }

  // Informational purchase dates remain visible even though the actual cash
  // debit occurs only on the card settlement day.
  function plannedSpecialForHorizon(days=100){
    const st=stateNow(),range=rangeFor(days),out=[],seen=new Set();
    for(const card of activeCards(st)){
      for(const m of st.masters?.fixedExpenses||[]){
        if(m.active===false||m.forecastEnabled===false||routeOf(m)!=='CARD'||!m.paymentCard||
           !cardMatches(st,m.paymentCard,card.name))continue;
        for(let ym=range.from.slice(0,7);ym<=range.to.slice(0,7);ym=addMonths(ym,1)){
          if(!scheduledSpecial(m,ym)||!masterOccurs(m,ym))continue;
          const date=dateFor(ym,masterDay(m)),payDate=paymentDateForSpend(card,date);
          if(date<range.from||date>range.to||!payDate)continue;
          const key=String(m.id)+'|'+ym;if(seen.has(key))continue;seen.add(key);
          const amount = remainingSpecialAmount({master:m, amount:Math.abs(Number(m.amount)||0)},
            knownForCard(st,card,payDate.slice(0,7)));
          if (amount <= 0) continue;
          out.push({id:String(m.id),name:String(m.name||'特別費予定'),amount,
            spend_date:date,payment_date:payDate,card:card.name,billing_month:payDate.slice(0,7),planned_type:'SPECIAL'});
        }
      }
    }
    return out.sort((a,b)=>a.spend_date.localeCompare(b.spend_date)||a.name.localeCompare(b.name,'ja'));
  }
  function baselinePreview(count=6){
    const st=stateNow(),start=isoDate(new Date()).slice(0,7),months=Array.from({length:Math.max(1,count)},(_,i)=>addMonths(start,i)),out=[];
    const plan=buildPlan(Math.max(240,count*34+60)).rows;
    for(const c of activeCards(st).filter(c=>paymentMode(c)==='FULL'&&forecastMode(c)==='BASELINE'&&baselineOf(c)>0)){
      const series=months.map(ym=>{const actual=meaningfulActual(st,c.name,ym),raw=overrideRecord(st,c.name,ym),o=manualOverride(st,c.name,ym),base=baselineOf(c),r=plan.find(x=>x.billing_month===ym&&sameCard(x.card,c.name));return{ym,date:dateFor(ym,settlementDayValue(c)||1),amount:actual?Math.abs(Number(actual.amount)||0):inactiveOverride(raw)?0:r?Math.abs(Number(r.amount)||0):Math.max(knownForCard(st,c,ym).reduce((sum,p)=>sum+purchaseAmount(p),0),o?Math.max(0,Number(o.amount)||0):base),source:actual?'ACTUAL':inactiveOverride(raw)?'SUPPRESSED':o?'OVERRIDE':'BASELINE'}});
      out.push({card:c.name,baseline:baselineOf(c),settlementDay:settlementDayValue(c),closingDay:closingDayValue(c),months:series});
    }return out;
  }

  function migrate(){
    const st=stateNow();st.masters=st.masters||{};st.masters.cards=Array.isArray(st.masters.cards)?st.masters.cards:[];st.masters.fixedExpenses=Array.isArray(st.masters.fixedExpenses)?st.masters.fixedExpenses:[];let changed=false;
    const jal=activeCards(st).filter(c=>canonicalCard(c.name)==='JAL');
    for(const c of jal){if(!closingDayValue({...c,name:''})){c.closingDay=15;c.statementClosingDay=15;changed=true}if(!settlementDayValue({...c,name:''})){c.settlementDay=10;changed=true}}
    for(const m of st.masters.fixedExpenses){
      if(routeOf(m)!=='CARD'||!m.paymentCard)continue;const resolved=resolveCardName(st,m.paymentCard);if(resolved&&resolved!==m.paymentCard&&canonicalCard(m.paymentCard)==='AMBIG_MUFG_DC_JAL'){m.paymentCard=resolved;changed=true}
      if(String(m.cadence||'').toUpperCase()==='ANNUAL'&&/ふるさと納税|FURUSATO/i.test(String(m.name||''))&&canonicalCard(m.paymentCard)==='D_CARD'&&jal.length===1){m.paymentCard=jal[0].name;changed=true}
    }
    if(changed){st.masters.updatedAt=new Date().toISOString();root.treasuryRecoverySnapshot?.('カード締め日・支払カードv81補正直前');root.replaceTreasuryState?.(st);root.setTreasurySaveStatus?.('カード締め日・支払カード補正済み・同期中');root.cloudSyncOnLocalSave?.()}
  }

  const oldIdentity=root.householdCardIdentityV51||{};root.householdCardIdentityV51={...oldIdentity,canonicalCard,sameCard,resolveCardName:(s)=>resolveCardName(stateNow(),s)};
  if(typeof generated==='function'&&!root.__generatedCardCycleV81){root.__generatedCardCycleV81=true;const old=generated;generated=function generatedCardCycleV81(days=90){const base=(old(days)||[]).filter(r=>String(r.type||'')!=='CARD_ESTIMATE'),p=buildPlan(days);return [...base,...p.rows].sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.name||'').localeCompare(String(b.name||''),'ja'))}}
  root.householdCardForecastV49=(days=180)=>buildPlan(days);
  if(root.householdPlanningV80)root.householdPlanningV80.baselinePreview=baselinePreview;
  root.householdCardCycleV81={...pure,resolveCardName:(s)=>resolveCardName(stateNow(),s),buildPlan,plannedSpecialForHorizon,baselinePreview,migrate};
  setTimeout(migrate,0);
})(typeof window!=='undefined'?window:null);
