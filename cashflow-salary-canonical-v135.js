(() => {
  if (window.__cashflowSalaryCanonicalV135) return;
  window.__cashflowSalaryCanonicalV135 = true;

  const stateNow = () => (window.getTreasuryStateRaw || window.getTreasuryState)?.() || {};
  const iso = d => {
    const x = new Date(d);
    return Number.isNaN(x.getTime()) ? '' : x.getFullYear() + '-' +
      String(x.getMonth()+1).padStart(2,'0') + '-' + String(x.getDate()).padStart(2,'0');
  };
  const addDays = (date,n) => {
    const d = new Date(date+'T12:00:00');
    d.setDate(d.getDate()+n);
    return iso(d);
  };
  const dateFor = (ym,day) => {
    const [y,m] = ym.split('-').map(Number);
    return ym+'-'+String(Math.min(Math.max(1,day),new Date(y,m,0).getDate())).padStart(2,'0');
  };
  const previousBankingDay = date => {
    const d=new Date(date+'T12:00:00'),w=d.getDay();
    if(w===0)d.setDate(d.getDate()-2);
    else if(w===6)d.setDate(d.getDate()-1);
    return iso(d);
  };
  const distance = (a,b) => {
    const x = new Date(a+'T12:00:00'),y = new Date(b+'T12:00:00');
    return Math.abs(Math.round((x-y)/86400000));
  };
  const salaryLike = e => Number(e?.amount)>0 &&
    (String(e?.type||'').toUpperCase().includes('SALARY') ||
     String(e?.source||'').toLowerCase().includes('salary') ||
     /給与|俸給/i.test(String(e?.name||'')));
  const isRegular = (e,planned,expected) =>
    salaryLike(e) && Number(e.amount)>=expected*0.5 && distance(String(e.date||''),planned)<=7;
  const isBankSalary = t => {
    const k = String(t?.cashflow_type||t?.category||'').toUpperCase();
    const n = String(t?.description_raw||t?.description||'').normalize('NFKC');
    return k==='INCOME_SALARY' || /給与|俸給|SALARY/i.test(n);
  };
  function actualPaid(st,ym,planned,expected) {
    if(!(expected>0))return false;
    const main = (st.cashTransactions||[]).filter(t=>
      (t.account==='main'||(!t.account&&/楽天銀行|Rakuten Bank/i.test(String(t.source||'')))) &&
      t.balance_after!==null && t.balance_after!=='' && Number.isFinite(Number(t.balance_after)));
    const latestMain = main.reduce((v,t)=>String(t.date||'')>v?String(t.date):v,'');
    const asOf = [String(st.settings?.cashAsOf||''),latestMain].sort().at(-1).slice(0,10);
    if(!asOf)return false;
    return main.some(t=>
      String(t.date||'').slice(0,7)===ym &&
      String(t.date||'')<=asOf && isBankSalary(t) &&
      Number(t.amount)>=expected*0.5 &&
      distance(String(t.date||''),planned)<=7);
  }
  function salaryForMonth(st,ym){const list=Array.isArray(st.settings?.salaryScheduleV247)?st.settings.salaryScheduleV247:[];const hit=list.filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x?.from||'')&&x.from<=ym&&Number.isSafeInteger(x.amount)&&x.amount>0).sort((a,b)=>b.from.localeCompare(a.from))[0];return hit?.amount??Math.max(0,Number(st.settings?.salary)||0)}
  function normalize(input,st=stateNow(),from=iso(new Date()),days=90) {
    const rows=Array.isArray(input)?[...input]:[];
    const day=Math.min(31,Math.max(1,Number(st.settings?.salaryDay)||18));
    const to=addDays(from,Math.max(0,Number(days)||0));
    const begin=new Date(from.slice(0,7)+'-01T12:00:00'),end=new Date(to.slice(0,7)+'-01T12:00:00');
    for(let d=begin;d<=end;d.setMonth(d.getMonth()+1)){
      const ym=iso(d).slice(0,7),expected=salaryForMonth(st,ym),nominal=dateFor(ym,day),planned=previousBankingDay(nominal);if(!expected)continue;
      const candidates=rows.map((row,index)=>({row,index})).filter(({row})=>
        String(row.date||'').slice(0,7)===ym && 
        (isRegular(row,planned,expected)||isRegular(row,nominal,expected)||(row.generated&&salaryLike(row)&&distance(String(row.date||''),nominal)<=7)));
      // Friday payday for Sunday 2026-10-18 is 2026-10-16. A prediction on
      // the 18th must not re-add pay after the bank's payday has passed.
      const verified=actualPaid(st,ym,planned,expected);
      const stale=planned<from || verified;
      if(stale) {
        for(let i=candidates.length-1;i>=0;i--)rows.splice(candidates[i].index,1);
        continue;
      }
      if(planned>to)continue;
      if(!candidates.length) {
        rows.push({id:'salary:canonical:'+ym,date:planned,name:'給与',
          amount:expected,type:'SALARY',future_kind:'INCOME',economic_type:'INCOME',
          generated:true,source:'salary_canonical_v135'});
        continue;
      }
      // Normalize stale nominal-day estimates to the banking-day date.
      for(const candidate of candidates)if(candidate.row.generated&&candidate.row.source!=='rule')rows[candidate.index]={...candidate.row,date:planned,amount:expected};
      if(candidates.length>1) {
        const priority=e=>e.source==='rule'?4:!e.generated?3:e.source==='settings_salary'?2:1;
        candidates.sort((a,b)=>priority(b.row)-priority(a.row)||a.index-b.index);
        const keep=candidates[0].index;
        for(const {index} of candidates.filter(x=>x.index!==keep).sort((a,b)=>b.index-a.index))
          rows.splice(index,1);
      }
    }
    return rows.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||
      String(a.name||'').localeCompare(String(b.name||''),'ja'));
  }
  if(typeof generated==='function'&&!window.__generatedSalaryCanonicalV135){
    window.__generatedSalaryCanonicalV135=true;
    const previousGenerated=generated;
    generated=function generatedSalaryCanonicalV135(days=90){
      return normalize(previousGenerated(days),stateNow(),iso(new Date()),days);
    };
  }
  window.householdSalaryCanonicalV135={normalize,actualPaid,isRegular,previousBankingDay,salaryForMonth};
  function salaryScheduleUI(){
    const page=document.getElementById('settings');if(!page?.classList.contains('active'))return;
    let panel=document.getElementById('salaryScheduleV247');
    if(!panel){const anchor=document.getElementById('saveSettings')?.closest('.card');if(!anchor)return;
      panel=document.createElement('div');panel.id='salaryScheduleV247';panel.className='card full';
      panel.innerHTML='<div class="title">給与の変更予定</div><div class="tiny">適用開始年月から次の変更まで、指定した手取り額を資金繰りに使用します。銀行入金実績は変更しません。</div><div data-salary-list></div><div class="form" style="margin-top:8px"><div class="field"><label>適用開始年月</label><input type="month" data-salary-from></div><div class="field"><label>手取り月額（円）</label><input type="number" min="1" step="1" data-salary-amount></div></div><button type="button" class="btn" data-salary-save>保存</button>';
      anchor.after(panel);
      panel.addEventListener('click',e=>{const add=e.target.closest?.('[data-salary-save]'),del=e.target.closest?.('[data-salary-delete]');if(!add&&!del)return;
        const st=structuredClone(stateNow());st.settings=st.settings||{};let list=Array.isArray(st.settings.salaryScheduleV247)?st.settings.salaryScheduleV247:[];
        if(add){const from=panel.querySelector('[data-salary-from]').value,amount=Number(panel.querySelector('[data-salary-amount]').value);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)||!Number.isSafeInteger(amount)||amount<=0)return alert('年月・手取り額を確認してください。');list=list.filter(x=>x.from!==from);list.push({from,amount});}
        else {if(!confirm('この給与変更予定を削除しますか？'))return;list=list.filter(x=>x.from!==del.dataset.salaryDelete);}
        st.settings.salaryScheduleV247=list.sort((a,b)=>a.from.localeCompare(b.from));
        window.treasuryRecoverySnapshot?.('給与変更予定の更新直前');if(window.replaceTreasuryState?.(st)===false)return alert('保存できませんでした。');window.cloudSyncOnLocalSave?.();salaryScheduleUI();
      });
    }
    const host=panel.querySelector('[data-salary-list]'),list=(stateNow().settings?.salaryScheduleV247||[]).filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x.from||'')&&Number.isSafeInteger(x.amount)&&x.amount>0);
    const signature=JSON.stringify(list);if(host.dataset.signature===signature)return;host.dataset.signature=signature;host.replaceChildren();
    for(const x of list){const row=document.createElement('div');row.className='row';const label=document.createElement('span');label.textContent=x.from+'〜 '+x.amount.toLocaleString('ja-JP')+'円';const button=document.createElement('button');button.className='btn secondary';button.type='button';button.dataset.salaryDelete=x.from;button.textContent='削除';row.append(label,button);host.appendChild(row);}
  }
  window.addEventListener('treasury:pagechange',e=>{if(e.detail?.page==='settings')salaryScheduleUI()});
})();
