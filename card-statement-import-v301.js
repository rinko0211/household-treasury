(() => {
  'use strict';
  const format = 'treasury-card-v1';
  const version = 'cardStatementV301';
  const backupKey = 'householdTreasuryCardImportBackupV301';
  const stateNow = () => (window.getTreasuryStateRaw || window.getTreasuryState)();
  const text = s => String(s ?? '').normalize('NFKC').trim();
  const name = s => text(s).replace(/\[[^\]]*\]|[\s・._/()\-]/g, '').toUpperCase();
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
  const dateValid = s => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const distance = (a,b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
  const total = (rows, get) => rows.reduce((sum, row) => sum + get(row), 0);
  const canonical = s => window.householdCardCycleV81?.canonicalCard(s) || name(s);
  const same = (a,b) => Boolean(a && b && (name(a) === name(b) || canonical(a) === canonical(b)));
  const feeMethod = /分割|リボ|ボーナス|据置|後から|INSTALLMENT|REVOLVING/i;
  const storeType = row => /PASMO|パスモ|SUICA|スイカ|PAYPAY|スターバックス|STARBUCKS/i.test(row.merchant);
  const charge = /チャージ|入金|TOP.?UP|CHARGE/i;
  const legacyHeaders = ['請求月','利用日','利用先','金額(円)','支払方法','利用者','備考'];
  const commonHeaders = ['format','card_id','holder','purchase_date','merchant','amount','payment_method',
    'billing_month','due_date','status','line_id','source','transaction_type','bill_total','billing_month_status'];
  const classifications = {
    A:'完全一致', B:'高信頼一致', C:'日付・金額差', D:'新規', E:'要確認', F:'チャージ・資金移動',
    duplicate:'登録済み'
  };

  function read(textValue, fileName) {
    const csv = parseCsv(textValue);
    const normalized = csv.map(row => row.map(text));
    const first = normalized.slice(0, 8).findIndex(row =>
      row.includes('format') && row.includes('card_id') || legacyHeaders.every(h => row.includes(h)));
    if (first < 0) return null;
    const headers = normalized[first];
    const legacy = !headers.includes('format');
    if (new Set(headers).size !== headers.length || (!legacy && !commonHeaders.slice(0, 12).every(h => headers.includes(h))))
      throw Error('カード明細CSVの列が不足、または重複しています。');
    const occurrence = new Map();
    const rows = [];
    const billEvidence = new Map();
    for (let i = first + 1; i < csv.length; i++) {
      const cols = normalized[i];
      if (!cols.some(Boolean)) continue;
      const pick = k => cols[headers.indexOf(k)] || '';
      const original = k => String(csv[i][headers.indexOf(k)] || '').trim();
      if (cols.length !== headers.length || (!legacy && pick('format') !== format))
        throw Error(`${i + 1}行目の形式が不正です。`);
      const card = legacy ? 'dカード' : pick('card_id');
      const holder = pick(legacy ? '利用者' : 'holder');
      const date = pick(legacy ? '利用日' : 'purchase_date').replaceAll('/', '-');
      const merchant = original(legacy ? '利用先' : 'merchant');
      const rawAmount = pick(legacy ? '金額(円)' : 'amount').replace(/[¥,\s]/g, '');
      const amount = /^\d+$/.test(rawAmount) ? Number(rawAmount) : NaN;
      const method = pick(legacy ? '支払方法' : 'payment_method');
      const month = pick(legacy ? '請求月' : 'billing_month');
      const due = pick('due_date');
      const status = legacy ? 'pending' : pick('status');
      const monthStatus = pick('billing_month_status') || 'verified';
      const line = pick('line_id');
      const source = original('source') || fileName;
      const note = original('備考');
      const declared = pick('transaction_type');
      const issuerIdentity = pick('issuer_card_identity');
      const billTotal = pick('bill_total');
      if (!card || !merchant || !Number.isSafeInteger(amount) || amount <= 0 || !dateValid(date) ||
          !monthPattern.test(month) || month < date.slice(0, 7) ||
          (due && (!dateValid(due) || due.slice(0, 7) !== month || due < date)) ||
          !['pending','confirmed'].includes(status) || !['verified','estimated'].includes(monthStatus) ||
          !['','purchase','topup','transfer','topup_review'].includes(declared))
        throw Error(`${i + 1}行目のカード・日付・金額・請求区分を確認してください。返金は明細原本で確認してください。`);
      if (feeMethod.test(method) || /(?:[2-9]|\d{2,})\s*回/.test(method))
        throw Error(`${i + 1}行目の分割・リボ払いはカード会社の既存取込経路で確認してください。`);
      const type = declared || (charge.test(merchant + ' ' + note) && storeType({merchant}) ? 'topup' :
        (/資金移動|支出に含めない/.test(note) ? 'transfer' : 'purchase'));
      const fingerprint = JSON.stringify([date, name(merchant), amount]);
      const key = JSON.stringify([card, fingerprint]);
      const ordinal = (occurrence.get(key) || 0) + 1;
      occurrence.set(key, ordinal);
      if (billTotal) {
        const value = Number(billTotal);
        if (!/^\d+$/.test(billTotal) || !Number.isSafeInteger(value) || value <= 0 || status !== 'confirmed' ||
            monthStatus !== 'verified' || !due)
          throw Error('確定請求額には確定区分、確認済みの請求月、引落日が必要です。');
        const group = JSON.stringify([card, month]);
        const old = billEvidence.get(group);
        if (old && (old.amount !== value || old.due !== due)) throw Error('同じ請求月に異なる確定請求額があります。');
        billEvidence.set(group, {card, month, due, amount:value, source});
      }
      rows.push({card, holder, date, merchant, amount, method, month, due, status, monthStatus,
        line, source, fileName, note, type, fingerprint, ordinal, issuerIdentity});
    }
    if (!rows.length) throw Error('カード明細がありません。');
    return {rows, bills:[...billEvidence.values()]};
  }

  function resolveCard(st, key) {
    const cards = (st.masters?.cards || []).filter(c => c.active !== false);
    const matches = cards.filter(c => String(c.id) === key || name(c.name) === name(key));
    const eligible = matches.length ? matches : cards.filter(c => same(c.name, key));
    if (eligible.length !== 1) throw Error(`カード「${key}」を一意に特定できません。カードマスターIDまたは登録名を指定してください。`);
    return eligible[0];
  }

  function isCard(st, entry, card) {
    if (entry.card_master_id) return String(entry.card_master_id) === String(card.id);
    if (same(entry.card, card.name)) {
      return (st.masters?.cards || []).filter(c => c.active !== false && same(c.name, card.name)).length === 1;
    }
    return /^AMBIG_MUFG_DC_JAL$/.test(canonical(entry.card)) &&
      ['AMBIG_MUFG_DC_JAL','JAL','DC','MUFG'].includes(canonical(card.name)) &&
      (st.masters?.cards || []).filter(c => c.active !== false &&
        ['AMBIG_MUFG_DC_JAL','JAL','DC','MUFG'].includes(canonical(c.name))).length === 1;
  }

  const isNative = p => Boolean(p.pdf_card_identity || p.dcard_csv_import_v140 ||
    /^MDC_PDF_|^enavi\d{6}/i.test(p.source_file || ''));
  const isExcluded = p => ['ABSORBED_DUPLICATE','RECLASSIFIED_CARD_PAYMENT','RECLASSIFIED_CASH_PAYMENT'].includes(p.reconciliation_status) ||
    p.is_refinanced || p.is_refinance_adjustment || p.deleted || p.manually_deleted_v192;
  const merchantKey = s => name(s).replace(/トウホウ(?=シネマ)/g,'TOHO').replace(/ペンギンベーカリー/g,'ペンギン');
  const amountOf = p => Math.abs(Number(p.purchase_total ?? p.original_amount ?? p.amount) || 0);
  const spendOf = p => p && !isExcluded(p) && p.count_in_spending !== false &&
    String(p.economic_type || 'EXPENSE').toUpperCase() === 'EXPENSE' ? amountOf(p) : 0;
  const cardDetails = p => p?.[version];
  const linkedId = (p, kind) => String(kind === 'cash' ? p.id || '' : p.purchase_id || p.id || '');

  function legacyMatches(st, r, card, p) {
    if (cardDetails(p) || isExcluded(p) || !isNative(p) || !isCard(st, p, card)) return false;
    if (r.issuerIdentity && p.pdf_card_identity !== r.issuerIdentity) return false;
    if ((Number(p.installment_count) || 1) > 1 || p.installment_number) return false;
    const fields = [p.mdc_pdf_purchase_date || p.purchase_date,
      name(p.mdc_pdf_merchant_raw || p.merchant_raw || p.merchant_normalized), Number(p.original_amount)];
    const holder = p.dcard_user || p.card_holder;
    return JSON.stringify(fields) === r.fingerprint && p.billing_month === r.month &&
      (!holder || !r.holder || name(holder) === name(r.holder)) &&
      Number(p.mdc_pdf_statement_ordinal || p.occurrence_index || 1) === r.ordinal;
  }

  function candidates(st, r, card, legacyRows) {
    const hits = [];
    for (const {kind,index,row:p,date,label,payment} of legacyRows) {
      if (isExcluded(p) || cardDetails(p) ||
          !['EXPENSE','TRANSFER'].includes(String(p.economic_type || 'EXPENSE').toUpperCase())) continue;
      if (kind === 'purchase' && ((Number(p.installment_count) || 1) > 1 || p.installment_number)) continue;
      const holder = p.card_holder || p.dcard_user;
      if (holder && r.holder && name(holder) !== name(r.holder)) continue;
      const amount = amountOf(p);
      const days = distance(date, r.date);
      if (!amount || !Number.isFinite(days) || days > 4) continue;
      const actual = merchantKey(label), expected = merchantKey(r.merchant);
      const exact = actual === expected;
      const similar = exact || (Math.min(actual.length, expected.length) >= 4 &&
        (actual.includes(expected) || expected.includes(actual)));
      const diff = Math.abs(amount - r.amount);
      const sameDayEqual = days === 0 && diff === 0;
      const topup = p.prepaid_topup === true || charge.test(label);
      if (r.type !== 'purchase' && !topup) continue;
      if (r.type === 'purchase' && topup) continue;
      const provisional = /^(外食|食費|買い物|仮登録|未確認)$/.test(text(label)) ||
        /概算|仮登録|店名未確認/.test(String(p.note || '') + String(p.receipt_original_note_v202 || ''));
      const protectedRow = isNative(p);
      if (protectedRow && !similar) continue;
      if (!sameDayEqual && !(similar && (diff === 0 || diff <= Math.max(150, r.amount * .08))) &&
          !(provisional && days === 0 && diff <= Math.max(150,r.amount * .08))) continue;
      const verifiedCard = isCard(st, p, card);
      const cardPayment = /CARD|CREDIT|QUICPAY|クレジット|カード/i.test(payment);
      // Cash-coded rows and conflicting card names need independent confirmation.
      const auto = !protectedRow && sameDayEqual && similar && kind === 'purchase' &&
        (verifiedCard || (exact && !p.card && cardPayment));
      hits.push({kind,index,id:linkedId(p,kind),label,payment,date,amount,days,diff,exact,similar,auto,protectedRow});
    }
    return hits.sort((a,b) => Number(b.similar)-Number(a.similar) || a.days-b.days || a.diff-b.diff);
  }

  function economicRow(previous, decision, r, card, id, at) {
    const fromCash = decision.target?.kind === 'cash';
    const carry = previous || {};
    const transfer = decision.action === 'transfer' || r.type === 'transfer' ||
      (decision.action === 'merge' && r.type !== 'purchase' && carry.economic_type === 'TRANSFER');
    const pending = decision.action === 'hold';
    const inferred = window.householdSemanticV47?.inferCategory?.(r.merchant);
    const classification = classifyMerchant(r.merchant);
    const scope = classification.ordinary_or_special === 'SPECIAL' ? 'SPECIAL' : 'NORMAL';
    const priorEvidence = cardDetails(carry);
    const audit = priorEvidence ? priorEvidence.audit : previous ? {
      id:decision.target?.id || linkedId(previous, 'purchase'),
      source:previous.source_file || previous.source || '',
      card:previous.card || '', amount:amountOf(previous),
      date:fromCash ? previous.date : previous.purchase_date,
      merchant:fromCash ? previous.description : previous.merchant_raw,
      payment:previous.payment_method || '', resolution:decision.kind
    } : null;
    const keepEconomic = !pending && previous && (!priorEvidence || !priorEvidence.pending);
    return {
      category:classification.category === 'UNKNOWN' ? inferred || 'UNKNOWN' : classification.category,
      subcategory:inferred ? window.householdSemanticV47?.inferSubcategory?.(inferred,r.merchant) || null : null,
      confidence:classification.confidence,
      spending_class:scope, expense_scope:scope, ordinary_or_special:scope,
      ...carry, purchase_id:id, card:card.name, card_master_id:card.id,
      source_file:carry.source_file || r.fileName, record_kind:'CARD_PURCHASE',
      purchase_date:r.date, merchant_raw:keepEconomic ?
        (fromCash ? carry.description || r.merchant : carry.merchant_raw || r.merchant) : r.merchant,
      merchant_normalized:normalizeText(r.merchant), original_amount:r.amount,
      ...(carry.purchase_total != null ? {purchase_total:r.amount} : {}),
      ...(carry.payment_amount != null ? {payment_amount:r.amount} : {}),
      billing_month:r.month, billing_month_source:'STATEMENT', occurrence_index:keepEconomic ? carry.occurrence_index || r.ordinal : r.ordinal,
      payment_method:r.method || (fromCash ? 'CARD' : carry.payment_method || 'CARD'),
      expected_settlement_date:r.due || null, settlement_due_date:r.due || null,
      economic_type:transfer ? 'TRANSFER' : keepEconomic ? carry.economic_type || 'EXPENSE' : 'EXPENSE',
      count_in_spending:pending ? false : keepEconomic ? carry.count_in_spending : true,
      prepaid_topup:r.type !== 'purchase',
      receipt_reconciliation_pending:false, settlement_pending:!r.due,
      expected_settlement_status:r.status === 'confirmed' ? 'CONFIRMED' : 'UNCONFIRMED',
      [version]:{...r, pending, transfer, resolution:decision.kind, audit, importedAt:at}
    };
  }

  function billRecord(st, card, month) {
    const matches = (st.cardSettlements || []).filter(s => isCard(st,s,card) && s.due_date?.slice(0,7) === month);
    return matches.length === 1 ? matches[0] : null;
  }

  function bankMatch(st, card, due) {
    if (!due) return null;
    const aliases = {
      D_CARD:/Dカード|DCARD|DOCOMO|ドコモ|DCMX/,
      RAKUTEN:/楽天|ラクテン|RAKUTEN/,
      JAL:/JAL|NICOS|ニコス|三菱UFJ|MUFG/,
      AMBIG_MUFG_DC_JAL:/JAL|NICOS|ニコス|三菱UFJ|MUFG/,
      DC:/DCカード|DCカ-ド|ディーシー/,
      'KABU&':/KABU&|カブアンド/
    };
    const exact = name(card.name);
    const rows = (st.cashTransactions || []).filter(t => {
      if (!(Number(t.amount) < 0) || !(distance(t.date,due) <= 4)) return false;
      if (t.card_master_id) return String(t.card_master_id) === String(card.id);
      if (t.card) return isCard(st,t,card);
      const detail = name(t.description_raw || t.description);
      const matches = (st.masters?.cards || []).filter(c => c.active !== false &&
        (detail.includes(name(c.name)) || aliases[canonical(c.name)]?.test(detail)));
      return matches.length === 1 && String(matches[0].id) === String(card.id) &&
        (detail.includes(exact) || aliases[canonical(card.name)]?.test(detail));
    });
    return rows.length === 1 ? rows[0] : null;
  }

  function summary(st, card, month) {
    const purchases = (st.purchaseEvents || []).filter(p => !isExcluded(p) && isCard(st,p,card) && p.billing_month === month);
    const imported = purchases.filter(p => cardDetails(p) || isNative(p));
    const amount = p => Number(cardDetails(p)?.amount || p.payment_amount || p.original_amount || 0);
    const usage = total(imported,amount);
    const unresolved = total(imported.filter(p => cardDetails(p)?.pending),amount);
    const confirmed = billRecord(st,card,month);
    const date = confirmed?.due_date || imported.map(p => cardDetails(p)?.due).find(Boolean) ||
      (window.householdCardCycleV81?.settlementDayValue(card) ?
        window.householdCardCycleV81.dateFor(month,window.householdCardCycleV81.settlementDayValue(card)) : '');
    const bank = bankMatch(st,card,date);
    const budget = window.householdPlanningV79?.baselineOf(card) || 0;
    return {month, card:card.name, budget, usage, matched:usage-unresolved, unresolved,
      pending:confirmed ? null : usage, confirmed:confirmed ? Math.abs(Number(confirmed.amount)) : null,
      bank:bank ? Math.abs(Number(bank.amount)) : null, date, budgetRemaining:confirmed ? 0 : Math.max(0,budget-usage),
      difference:confirmed ? Math.abs(Number(confirmed.amount)) - usage : null,
      bankDifference:bank && confirmed ? Math.abs(Number(bank.amount)) - Math.abs(Number(confirmed.amount)) : null,
      last:imported.map(p => cardDetails(p)?.importedAt || '').sort().at(-1) || '',
      rows:imported};
  }

  function plan(st, input, choices = {}, months = {}, at = new Date().toISOString()) {
    const shared = window.householdMdcPdfDeltaV144;
    if (!shared?.legacyRows) throw Error('カード照合機能の読み込み中です。数秒後に再度選択してください。');
    const next = structuredClone(st);
    const legacy = shared.legacyRows(st);
    const purchase = next.purchaseEvents ||= [];
    const consumed = new Set(), tokens = new Set(), groups = new Map();
    const incoming = input.rows.map((row,index) => {
      const card = resolveCard(st,row.card);
      if (String(card.paymentMode || card.payment_mode).toUpperCase() === 'REVOLVING')
        throw Error(`「${card.name}」のリボ払いはカード管理の既存経路を使用してください。`);
      const month = months[index] || row.month;
      if (!monthPattern.test(month) || month < row.date.slice(0,7)) throw Error('確認後の請求月が不正です。');
      const r = {...row,cardMasterId:String(card.id),originalMonth:row.month,month,due:month === row.month ? row.due : ''};
      const identity = JSON.stringify([String(card.id),r.issuerIdentity || '', r.line ? 'id' : 'row', r.line || r.fingerprint, r.line ? 0 : r.ordinal]);
      if (tokens.has(identity)) throw Error('同じカードの明細識別子が重複しています。');
      tokens.add(identity);
      return {card,r,index,identity};
    });
    const proposals = incoming.map(({card,r}) => candidates(st,r,card,legacy));
    const appearances = new Map();
    for (const list of proposals) for (const hit of list) {
      const key = hit.kind + ':' + hit.index;
      appearances.set(key,(appearances.get(key) || 0) + 1);
    }
    const details = [];
    for (const {card,r,index,identity} of incoming) {
      const direct = (st.purchaseEvents || []).map((p,i) => ({p,i})).filter(({p}) => {
        const old = cardDetails(p);
        if (!old || !isCard(st,p,card) || isExcluded(p)) return false;
        if (old.issuerIdentity && r.issuerIdentity && old.issuerIdentity !== r.issuerIdentity) return false;
        if (old.identity === identity) return true;
        return (!old.line || !r.line) && old.fingerprint === r.fingerprint && old.ordinal === r.ordinal;
      });
      const native = (st.purchaseEvents || []).map((p,i) => ({p,i})).filter(({p}) => legacyMatches(st,r,card,p));
      const prior = direct.length ? direct : native;
      if (prior.length > 1 || (prior.length && consumed.has('purchase:' + prior[0].i)))
        throw Error(`同じ明細に複数の登録済み取引があります。${r.date} ${r.merchant} を先に確認してください。`);
      const old = prior[0];
      const oldProof = old && cardDetails(old.p);
      if (oldProof && !months[index] && r.monthStatus === 'estimated' && oldProof.originalMonth === r.originalMonth) {
        r.month=oldProof.month;
        r.due=oldProof.due || r.due;
      }
      groups.set(JSON.stringify([card.id,r.month]),{card,month:r.month});
      if (oldProof && oldProof.fingerprint !== r.fingerprint)
        throw Error(`同じ明細IDで利用日、店名または金額が変わっています。${r.date} ${r.merchant} の原本を確認してください。`);
      if (old && !oldProof?.pending) {
        consumed.add('purchase:' + old.i);
        let updated = false;
        if (oldProof && (oldProof.month !== r.month || (r.due && r.due !== oldProof.due) || (r.status === 'confirmed' && oldProof.status !== 'confirmed'))) {
          if (oldProof.status === 'confirmed' && oldProof.month !== r.month)
            throw Error('確定済みの明細を別請求月へ移す場合は、先にカード管理から確認してください。');
          purchase[old.i] = {...old.p,billing_month:r.month,expected_settlement_date:r.due || null,settlement_due_date:r.due || null,
            [version]:{...oldProof,...r,status:oldProof.status==='confirmed'?'confirmed':r.status,identity:oldProof.identity,importedAt:at}};
          updated = true;
        }
        details.push({r,index,kind:'duplicate',action:'keep',updated,delta:0,
          recordId:updated?linkedId(old.p,'purchase') || 'purchase:'+old.i:'',
          reason:old.p.pdf_card_identity ? '同じJAL/DC PDF明細' : '登録済みカード明細'});
        continue;
      }
      const options = proposals[index];
      const choice = choices[index] || '';
      const single = options.length === 1 ? options[0] : null;
      const singleRef = single && single.kind + ':' + single.index;
      const auto = r.type === 'purchase' && single?.auto && appearances.get(singleRef) === 1;
      const resolution = choice.startsWith('merge:') ? options.find(c => !c.protectedRow && 'merge:' + c.kind + ':' + c.index === choice) : auto && !choice ? single : null;
      if (choice.startsWith('merge:') && !resolution) throw Error('登録済みの照合候補が変わりました。');
      const kind = r.type !== 'purchase' ? 'F' : single?.diff || single?.days ? 'C' :
        auto ? (single.exact ? 'A' : 'B') : options.length ? 'E' : 'D';
      const action = resolution ? 'merge' : choice || (kind === 'D' ? 'separate' : r.type === 'transfer' ? 'transfer' : 'hold');
      if (!['merge','separate','hold','transfer'].includes(action) || (action === 'transfer' && kind !== 'F'))
        throw Error('照合方法が不正です。');
      let previous = null, indexToWrite = old?.i;
      if (resolution) {
        const key = resolution.kind + ':' + resolution.index;
        if (consumed.has(key)) throw Error('同じ既存取引が複数行に選ばれています。');
        consumed.add(key);
        previous = resolution.kind === 'cash' ? st.cashExpenses[resolution.index] : st.purchaseEvents[resolution.index];
        if (resolution.kind === 'purchase') indexToWrite = resolution.index;
      }
      const id = resolution?.kind === 'purchase' ? linkedId(previous,'purchase') || 'statement:' + identity :
        old?.p.purchase_id || 'statement:' + identity;
      const decision = {kind,action,target:resolution};
      const record = economicRow(previous || old?.p,decision,r,card,id,at);
      record[version].identity = identity;
      if (oldProof?.pending && action === 'hold' && oldProof.month === r.month &&
          oldProof.status === r.status && oldProof.due === r.due) {
        details.push({r,index,kind,action,options,delta:0,updated:false,reason:'保留中'});
        continue;
      }
      if (resolution?.kind === 'cash') {
        next.cashExpenses[resolution.index] = {...previous, count_in_spending:false, reconciliation_status:'ABSORBED_DUPLICATE',
          card_statement_purchase_id:id};
      }
      if (indexToWrite === undefined) purchase.push(record);
      else purchase[indexToWrite] = record;
      if (old && old.i !== indexToWrite) purchase[old.i] = {...old.p,count_in_spending:false,
        reconciliation_status:'ABSORBED_DUPLICATE', card_statement_purchase_id:id};
      details.push({r,index,kind,action,options,target:resolution,updated:true,delta:spendOf(record)-spendOf(previous),
        recordId:action!=='hold'&&record.economic_type==='EXPENSE'?id:'',
        reason:resolution ? '既存支出を照合' : action === 'hold' ? '請求へ反映・支出照合は保留' :
          action === 'transfer' ? '資金移動' : kind === 'F' ? 'チャージを支出として集計' : '別取引として登録'});
    }
    let billUpdates = 0;
    for (const bill of input.bills) {
      const card = resolveCard(st,bill.card);
      groups.set(JSON.stringify([card.id,bill.month]),{card,month:bill.month});
      const settlements = next.cardSettlements ||= [];
      const matching = settlements.map((s,i) => ({s,i})).filter(({s}) =>
        isCard(next,s,card) && s.due_date?.slice(0,7) === bill.month);
      if (matching.length > 1) throw Error('同じ請求月に複数の既存請求があります。');
      const old = matching[0];
      if (old && Math.abs(Number(old.s.amount)) === bill.amount && old.s.due_date === bill.due) continue;
      if (old) throw Error('既存の確定請求と金額・引落日が異なります。カード管理を確認してください。');
      settlements.push({settlement_id:`statement:${card.id}:${bill.month}`,card:card.name,card_master_id:card.id,
        due_date:bill.due,amount:bill.amount,source_file:bill.source,confidence:1,card_statement_v301:true});
      billUpdates++;
    }
    const bills = [...groups.values()].map(({card,month}) => ({before:summary(st,card,month),after:summary(next,card,month)}));
    const before = total(st.purchaseEvents || [],spendOf) + total(st.cashExpenses || [],spendOf);
    return {next,details,bills,billUpdates,before,after:before+total(details,x=>x.delta),
      read:details.length,fileTotal:total(details,x=>x.r.amount),
      added:details.filter(x=>x.updated && ['separate','transfer'].includes(x.action)).length,
      duplicates:details.filter(x=>x.kind === 'duplicate').length,
      updated:details.filter(x=>x.updated && (x.action === 'merge' || x.action === 'keep')).length,
      review:details.filter(x=>x.action === 'hold').length,
      charges:details.filter(x=>x.kind === 'F').length,
      changed:billUpdates > 0 || details.some(x=>x.updated)};
  }

  function backupDatabase() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open(backupKey,1);
      request.onupgradeneeded = () => request.result.createObjectStore('backups');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(Error('復旧用バックアップを開けません。'));
    });
  }

  async function saveBackup(current) {
    const db = await backupDatabase();
    try {
      await new Promise((resolve,reject) => {
        const tx = db.transaction('backups','readwrite');
        tx.objectStore('backups').put(current,'latest');
        tx.oncomplete = resolve;
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }

  async function exportBackup() {
    const db = await backupDatabase();
    try {
      const backup = await new Promise((resolve,reject) => {
        const req = db.transaction('backups').objectStore('backups').get('latest');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!backup) throw Error('この端末にカード照合前のバックアップはありません。');
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'household-treasury-before-card-import.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
    } finally { db.close(); }
  }

  const initial = s => ({source:'カード明細',detectedType:format,read:s.read,added:0,duplicates:s.duplicates,review:s.review});
  const difference = (before,after) => yen(before) + ' → ' + yen(after);
  const billAmount = side => side.confirmed ?? side.pending;
  const billText = ({before,after}) => `${after.card} ${after.month}　明細 ${difference(before.usage,after.usage)} ／ 請求 ${difference(billAmount(before),billAmount(after))}（${after.confirmed === null ? '見込' : '確定'}）`;
  const economicText = s => `消費支出 ${difference(s.before,s.after)}（差額 ${yen(s.after-s.before)}）`;

  function noExternalWrite(persisted,live) {
    const saved=localStorage.getItem(KEY);
    if(saved===persisted)return true;
    try{return treasurySemanticComparable(JSON.parse(saved))===treasurySemanticComparable(live);}
    catch{return false;}
  }

  const optionValue = c => 'merge:' + c.kind + ':' + c.index;
  const optionKey = c => JSON.stringify([c.kind,c.id || c.index,c.date,c.amount,c.label,c.payment,c.protectedRow,c.auto]);

  function reviewKey(p) {
    const lines = p.details.map(x => [x.index,x.r.cardMasterId,x.r.month,x.r.due,x.kind,x.action,x.updated,x.delta,
      x.target ? optionKey(x.target) : null,(x.options || []).map(optionKey).sort()]);
    return JSON.stringify([lines,p.billUpdates,p.bills.map(billText)]);
  }

  function refreshReview(st,input,choices,months,reviewed) {
    const current = plan(st,input,{},months);
    const renewed = {...choices};
    for (const [index,choice] of Object.entries(choices)) {
      if (!choice.startsWith('merge:')) continue;
      const old = reviewed.details[index]?.options?.find(c=>optionValue(c)===choice);
      const matches = old ? (current.details[index]?.options || []).filter(c=>optionKey(c)===optionKey(old)) : [];
      renewed[index] = matches.length===1 ? optionValue(matches[0]) : 'hold';
    }
    return {choices:renewed,result:plan(st,input,renewed,months)};
  }

  function assertSyncReady(persisted,live) {
    if (!noExternalWrite(persisted,live))
      throw Error('別のタブで保存された更新がまだ表示されていません。元のタブで照合を続けてください。この画面の選択は保持しています。');
    if (window.householdShareSyncContext?.()?.blocked)
      throw Error('同期競合を解消してから保存してください。この画面の選択は保持しています。');
  }

  async function commit(input, choices, months, reviewed, file) {
    let p;
    for (let attempt = 0; attempt < 3; attempt++) {
      const original = stateNow();
      assertSyncReady(reviewed.persisted,original);
      const refreshed = refreshReview(original,input,choices,months,reviewed.result);
      p = refreshed.result;
      if (!p.changed) return {...initial(p),skipped:true,message:'登録済みです。変更はありません。'};
      if (reviewKey(p) !== reviewKey(reviewed.result))
        return {reviewAgain:{state:original,...refreshed}};
      const persisted = localStorage.getItem(KEY);
      await saveBackup(original);
      const fresh = stateNow();
      assertSyncReady(persisted,fresh);
      if (treasurySemanticComparable(original) === treasurySemanticComparable(fresh)) {
        p = plan(fresh,input,refreshed.choices,months);
        break;
      }
      if (attempt === 2) throw Error('同期が続いています。少し待ってから、もう一度保存してください。');
    }
    p.next.imports ||= [];
    p.next.imports.unshift({at:new Date().toISOString(),file:file.name,type:format,read:p.read,
      added:p.added,updated:p.updated,duplicates:p.duplicates,review:p.review});
    if (!window.replaceTreasuryState(p.next)) throw Error('カード明細を保存できませんでした。');
    window.setTreasurySaveStatus?.('カード明細・請求を端末に保存済み');
    window.cloudSyncOnLocalSave?.();
    const affected = [...new Set(p.details.map(x=>x.r.date.slice(0,7)))];
    const records=p.details.filter(x=>x.recordId).map(x=>({kind:'purchase',id:x.recordId,allowExcluded:true}));
    window.dispatchEvent(new CustomEvent('treasury:expenses-imported',{detail:{source:format,months:affected,records}}));
    return {...initial(p),added:p.added,linkedCount:p.updated,
      message:[economicText(p),...p.bills.map(billText),p.review ? '保留分は請求に反映しました。同じファイルで支出照合を再開できます。' : '']
        .filter(Boolean).join('\n')};
  }

  function showReview(input,file,st) {
    let choices = {};
    const months = {}, groups = new Map();
    for (const [i,r] of input.rows.entries()) if (r.monthStatus === 'estimated') {
      const key = JSON.stringify([r.card,r.month]);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(i);
    }
    let persisted = localStorage.getItem(KEY);
    const dialog = document.createElement('dialog');
    dialog.id = 'cardStatementReviewV301';
    dialog.className = 'card';
    dialog.setAttribute('aria-labelledby','cardStatementReviewHeading');
    dialog.innerHTML = `<h2 id="cardStatementReviewHeading" tabindex="-1" autofocus>カード明細の確認</h2>
      <div data-statement-summary></div><div data-statement-months></div>
      ${groups.size ? '<label class="statement-month-confirm"><input type="checkbox" id="cardStatementMonthConfirmV301"> 推定請求月を確認しました</label>' : ''}
      <p class="tiny">保留した明細は請求見込に反映します。支出分類は保存後にこの画面で編集できます。</p>
      <div data-statement-lines></div>
      <footer class="statement-review-actions">
        <div role="alert"></div>
        <div class="controls"><button type="button" class="btn" data-save>保存</button>
        <button type="button" class="btn secondary" data-cancel>キャンセル</button></div>
      </footer>`;
    const save = dialog.querySelector('[data-save]');
    const cancel = dialog.querySelector('[data-cancel]');
    const feedback = dialog.querySelector('[role="alert"]');
    const monthConfirm = dialog.querySelector('#cardStatementMonthConfirmV301');
    const summaryBox = dialog.querySelector('[data-statement-summary]');
    const monthBox = dialog.querySelector('[data-statement-months]');
    const lines = dialog.querySelector('[data-statement-lines]');
    let result, busy = false, valid = true;
    function paymentLabel(x) {
      return `${x.r.card} ／ ${x.r.month} ／ ${classifications[x.kind]} ／ ${x.reason} ／ 消費差額 ${yen(x.delta)}`;
    }
    function syncControls() {
      save.disabled = !valid || busy || Boolean(monthConfirm && !monthConfirm.checked);
      cancel.disabled = busy;
      for (const item of dialog.querySelectorAll('select,input')) item.disabled = busy;
    }
    function showTotals() {
      summaryBox.innerHTML = `<p>${result.read}件・${yen(result.fileTotal)} ／ 登録済み ${result.duplicates}件 ／ 照合・更新 ${result.updated}件 ／ 新規 ${result.added}件 ／ 保留 ${result.review}件 ／ チャージ等 ${result.charges}件</p>
        <p>${economicText(result)}</p><div>${result.bills.map(b=>`<div>${esc(billText(b))}</div>`).join('')}</div>`;
      for (const node of lines.querySelectorAll('[data-statement-line-status]'))
        node.textContent = paymentLabel(result.details[Number(node.dataset.statementLineStatus)]);
      save.textContent = result.changed?'確認した内容を保存':'閉じる';
      syncControls();
    }
    function renderReview() {
      const top = dialog.scrollTop;
      monthBox.innerHTML = [...groups.values()].map(ids=>`<label class="statement-month-field">${esc(input.rows[ids[0]].card)} 推定請求月
        <input aria-label="推定請求月" type="month" data-month="${ids.join(',')}" value="${esc(months[ids[0]] || result.details[ids[0]].r.month)}"></label>`).join('');
      lines.innerHTML = result.details.map(x => {
        const selected = v => (choices[x.index] || x.action) === v ? ' selected' : '';
        const options = (x.options || []).filter(c=>!c.protectedRow).map(c => {
          const v = optionValue(c);
          return `<option value="${esc(v)}"${selected(v)}>統合 ${esc(c.date)} ${esc(c.label)} ${yen(c.amount)} ${esc(c.payment)}</option>`;
        });
        const action = x.kind !== 'duplicate' ? `<label class="statement-choice">照合方法 <select data-choice="${x.index}">
          ${['A','B'].includes(x.kind) ? `<option value=""${!choices[x.index]?' selected':''}>自動照合</option>` : ''}
          <option value="hold"${selected('hold')}>保留</option>
          ${options.join('')}<option value="separate"${selected('separate')}>${x.kind === 'F' ? 'チャージ等を消費の代わりに計上' : '別取引として登録'}</option>
          ${x.kind === 'F' ? `<option value="transfer"${selected('transfer')}>資金移動・消費に含めない</option>` : ''}</select></label>` : '';
        const comparison = (x.options || []).map(c => `<div class="tiny">既存　${esc(c.date)} ${esc(c.label)} ${yen(c.amount)} ${esc(c.payment)}${c.protectedRow?'（カード原本登録済み）':''}</div>`).join('');
        return `<div class="note statement-review-line"><b>${esc(x.r.date)} ${esc(x.r.merchant)} ${yen(x.r.amount)}</b>
          <div class="tiny" data-statement-line-status="${x.index}"></div>${comparison}${action}</div>`;
      }).join('');
      showTotals();
      dialog.scrollTop = top;
    }
    return new Promise((resolve,reject) => {
      const close = r => {dialog.remove();resolve(r);};
      const dismiss = () => close({...initial(result),skipped:true,cancelled:true,message:'保存をキャンセルしました。'});
      cancel.onclick = dismiss;
      dialog.oncancel = e => {e.preventDefault();if (!busy) dismiss();};
      dialog.onchange = e => {
        const control = e.target;
        if (control === monthConfirm) {syncControls();return;}
        if (control.dataset.choice !== undefined) choices[control.dataset.choice] = control.value;
        else if (control.dataset.month) {
          for (const id of control.dataset.month.split(',')) months[id] = control.value;
          monthConfirm.checked = false;
        } else return;
        try {
          result = plan(st,input,choices,months);
          valid = true;
          feedback.textContent = '';
          showTotals();
        } catch(e) {
          valid = false;
          feedback.textContent = e.message;
          syncControls();
        }
      };
      save.onclick = async () => {
        if (busy || !valid) return;
        busy = true;
        syncControls();
        try {
          const outcome = await commit(input,choices,months,{result,persisted},file);
          if (!outcome.reviewAgain) {close(outcome);return;}
          const renewed = outcome.reviewAgain;
          st = renewed.state;
          choices = renewed.choices;
          if (monthConfirm && [...groups.values()].some(ids=>ids.some(i=>result.details[i].r.month!==renewed.result.details[i].r.month)))
            monthConfirm.checked = false;
          result = renewed.result;
          persisted = localStorage.getItem(KEY);
          renderReview();
          feedback.textContent = '照合候補または請求額が更新されました。差分を確認して、もう一度保存してください。';
        } catch(e) {
          feedback.textContent = e.message;
        } finally {
          busy = false;
          syncControls();
        }
      };
      try {
        result = plan(st,input,choices,months);
        document.body.append(dialog);
        renderReview();
        dialog.showModal();
      } catch(e) {dialog.remove();reject(e);}
    });
  }

  function readNativeRakuten(file,contents,st) {
    const src = detectSource(file,contents);
    if (src.type !== 'rakuten_card') return null;
    const {items,billingMonth,payHeader,settlementTotal} = readRakutenCard(src,file);
    // The legacy provider retains responsibility for complex/adjustment rows.
    if (!monthPattern.test(billingMonth) || !items.length || items.some(p =>
      p.rakuten_credit || p.is_refinanced || p.installment_count > 1 || feeMethod.test(p.payment_method) ||
      !dateValid(p.purchase_date) || !p.original_amount || !p.merchant_raw)) return null;
    const card = resolveCard(st,'Rakuten');
    if (String(card.paymentMode || card.payment_mode).toUpperCase() === 'REVOLVING') return null;
    const due = window.householdCardCycleV81.dateFor(billingMonth,27);
    const complete = Boolean(payHeader && settlementTotal > 0);
    const counts = new Map();
    const rows = items.map(p => {
      const fingerprint = JSON.stringify([p.purchase_date,name(p.merchant_raw),p.original_amount]);
      const ordinal = (counts.get(fingerprint) || 0) + 1;
      counts.set(fingerprint,ordinal);
      return {card:String(card.id),holder:'',date:p.purchase_date,merchant:p.merchant_raw,amount:p.original_amount,
        method:p.payment_method,month:billingMonth,due,status:complete?'confirmed':'pending',monthStatus:'verified',
        line:'',source:file.name,fileName:file.name,note:'',type:charge.test(p.merchant_raw)&&storeType({merchant:p.merchant_raw})?'topup':'purchase',
        fingerprint,ordinal};
    });
    const bills = complete ? [{card:String(card.id),month:billingMonth,due,amount:settlementTotal,source:file.name}] : [];
    return {rows,bills};
  }

  function hasRakutenLine(st,p,ordinal) {
    const fingerprint = JSON.stringify([p.purchase_date,name(p.merchant_raw),p.original_amount]);
    return (st.purchaseEvents || []).some(x => {
      const evidence = cardDetails(x);
      return !isExcluded(x) && same(x.card,'Rakuten') && evidence?.fingerprint === fingerprint &&
        evidence.ordinal === ordinal && evidence.month === p.billing_month;
    });
  }

  async function tryImport(file) {
    if (!/\.csv$/i.test(file.name) && !/csv/i.test(file.type || '')) return null;
    const contents = await file.arrayBuffer();
    const forEncoding = encoding => read(new TextDecoder(encoding,{fatal:true}).decode(contents),file.name);
    let input;
    try { input = forEncoding('utf-8'); }
    catch(e) { if (!(e instanceof TypeError)) throw e; input = forEncoding('shift_jis'); }
    const current = stateNow();
    if (!input && /enavi\d{6}/i.test(file.name)) input = readNativeRakuten(file,contents,current);
    return input ? showReview(input,file,current) : null;
  }

  function billingDetails(st, card) {
    const months = new Set();
    for (const p of st.purchaseEvents || []) if ((cardDetails(p) || isNative(p)) && isCard(st,p,card) &&
      !isExcluded(p) && monthPattern.test(p.billing_month)) months.add(p.billing_month);
    for (const s of st.cardSettlements || []) if (isCard(st,s,card) && dateValid(s.due_date)) months.add(s.due_date.slice(0,7));
    return [...months].sort().reverse().map(month => summary(st,card,month));
  }

  function attachDetails() {
    for (const box of document.querySelectorAll('[data-v77-card]')) {
      if (box.querySelector('[data-statement-details]')) continue;
      const panel = document.createElement('details');
      panel.dataset.statementDetails = 'true';
      panel.innerHTML = '<summary>請求と支出の照合</summary><div></div>';
      panel.addEventListener('toggle', () => {
        if (!panel.open) return;
        const st = stateNow();
        const card = (st.masters?.cards || []).find(c => String(c.id) === box.dataset.v77Card);
        if (!card) return;
        const outcomes = billingDetails(st,card);
        const output = panel.querySelector('div');
        const val = n => n == null ? '—' : yen(n);
        output.innerHTML = outcomes.map(b => `<details><summary>${esc(b.month)}　${val(b.confirmed ?? b.pending)}</summary>
          <div class="tiny">月間予算 ${val(b.budget)} ／ 予算残額 ${val(b.budgetRemaining)} ／ 明細合計 ${val(b.usage)} ／ 照合済 ${val(b.matched)} ／ 保留 ${val(b.unresolved)}</div>
          <div class="tiny">未確定請求 ${val(b.pending)} ／ 確定請求 ${val(b.confirmed)} ／ 銀行引落 ${val(b.bank)} ／ 請求と明細の差 ${val(b.difference)} ／ 引落差 ${val(b.bankDifference)} ／ 最終更新 ${esc(b.last.slice(0,10) || '—')}</div>
          ${b.rows.map(p=>`<div class="row"><span>${esc(p.purchase_date)} ${esc(cardDetails(p)?.merchant || p.merchant_raw)}
          <small>${esc(cardDetails(p)?.pending?'保留':p.economic_type === 'TRANSFER'?'資金移動':p.merchant_raw || '支出照合済み')}</small></span><b>${yen(cardDetails(p)?.amount || p.original_amount)}</b></div>`).join('')}</details>`).join('') ||
          '<p class="tiny">請求明細の登録はありません。</p>';
        const button = document.createElement('button');
        button.className = 'btn secondary';
        button.type = 'button';
        button.textContent = '取込前バックアップを書き出す';
        button.onclick = () => exportBackup().catch(e => alert(e.message));
        output.append(button);
      });
      box.append(panel);
    }
  }
  document.addEventListener('click',e => {
    if (e.target.closest?.('[data-page="settings"],[data-v77-save]')) setTimeout(attachDetails,500);
  });
  window.addEventListener('treasury:pagechange',e => {
    if (e.detail?.page === 'settings') setTimeout(attachDetails,500);
  });
  window.householdCardStatementV301 = {tryImport,read,plan,summary,billingDetails,bankMatch,attachDetails,hasRakutenLine};
})();
