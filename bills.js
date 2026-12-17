/* 🧾 Bills = a calendar first (owner 2026-12-05, picked Option 2 of 2 mock-ups, from Rocket-Money screenshots):
   the month fills the page with every bill on its due day by NAME ("Verizon", "Albiware", like a file-cabinet label, no logos),
   its amount (blank "—" until the real bill is entered), ✓ green when paid, red when late, a small "auto" tag for autopay.
   A monthly bill also shows faded on the coming months (expected). Each day's money collected in the ServPlus CRM
   (stats.js stData, through office-link) shows as a green "+$10.2k in". Under it a black bar = the month by category +
   collected. Boxes under that (all movable / resizable by layout.js): Late + due this week (Mark paid), Coming up,
   Paid recently, Where it went (ring by category). A click on a bill = its FILE (blFile, a window over the calendar):
   amount, due, category, repeats, how it's paid, website (new tab), the scanned bill, the owner's answer, payment history
   (every paid bill of the same vendor). Categories: db.settings.billCats, editable in Settings → 🧾 Bill categories. */

const BILL_CATS_DEFAULT = [
  { key: 'rent', label: 'Rent & Utilities', color: '#0ea5e9' },
  { key: 'soft', label: 'Software & Subscriptions', color: '#6366f1' },
  { key: 'truck', label: 'Trucks & Fuel', color: '#14b8a6' },
  { key: 'ins', label: 'Insurance & Licenses', color: '#a855f7' },
  { key: 'loan', label: 'Loans & Credit Cards', color: '#ef4444' },
  { key: 'phone', label: 'Phones & Internet', color: '#f59e0b' },
  { key: 'job', label: 'Job cost / Supplies', color: '#22c55e' },
  { key: 'other', label: 'Other', color: '#94a3b8' }
];
const BILL_COLORS = ['#0ea5e9', '#6366f1', '#14b8a6', '#a855f7', '#ef4444', '#f59e0b', '#22c55e', '#94a3b8', '#ec4899', '#84cc16', '#0f766e', '#7c3aed'];
const BILL_PAY = [['', '—'], ['auto', 'Autopay'], ['card', 'Card'], ['check', 'Check'], ['ach', 'ACH / bank transfer'], ['online', 'Paid online'], ['other', 'Other']];
const BILL_NONE = { key: '', label: 'Not sorted yet', color: '#cbd5e1' };

function billCats() { db.settings.billCats ||= BILL_CATS_DEFAULT.map(c => ({ ...c })); return db.settings.billCats; }
function billCat(b) { return billCats().find(c => c.key === b.cat) || BILL_NONE; }
const billAmt = b => (b.amount === '' || b.amount == null ? null : Number(b.amount));
const billAmtTxt = b => (billAmt(b) == null ? '—' : money(billAmt(b)));
const billShort = n => (n >= 1000 ? '$' + (n / 1000).toFixed(n % 1000 >= 50 ? 1 : 0).replace(/\.0$/, '') + 'k' : money(n));
const billPayLabel = b => (BILL_PAY.find(p => p[0] === b.payHow)?.[1] || '') + (b.payCard ? ' · ' + b.payCard : '');
function billRel(s) { const d = daysUntil(s); return d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : d > 0 ? `in ${d} days` : `${-d} days ago`; }

let blMonth = today().slice(0, 7);   // the month the calendar shows

// The month's bills: the real ones plus monthly bills expected on later months
function billsInMonth(ym) {
  const out = db.bills.filter(b => b.due && b.due.slice(0, 7) === ym).map(b => ({ b, d: b.due }));
  db.bills.filter(b => b.repeat === 'monthly' && !b.paidAt && b.due && b.due.slice(0, 7) < ym).forEach(b => {
    let d = billNextDue(b), n = 0;   // a monthly bill moved "just this month" goes back to its usual day
    while (d.slice(0, 7) < ym && n++ < 24) d = nextMonth(d);
    if (d.slice(0, 7) === ym) out.push({ b, d, ghost: true });
  });
  return out.sort((x, y) => x.d.localeCompare(y.d) || x.b.vendor.localeCompare(y.b.vendor));
}
// The next month's due date: from the usual day when this month's bill was moved on the calendar (b.usual)
function billNextDue(b) { return nextMonth(b.usual || b.due); }
const billGhostAmt = x => (x.ghost && x.b.varies ? null : billAmt(x.b));

// Money collected that day in the ServPlus CRM (null while the numbers aren't loaded)
function billInFor(day) {
  if (typeof stData === 'undefined' || !stData?.jobs) return null;
  const f = dayOf(day), t = dayOf(addDays(day, 1));
  return stNums(null, f, t).collected;
}
function billStatsLoad() {
  if (typeof stLoad !== 'function' || !window.officeCloud?.invoke) return;
  if ((!stData && !stErr) || Date.now() - (stLoadedAt || 0) > 120000) { stLoadedAt = Date.now(); setTimeout(stLoad, 0); }
}

function billChip(x) {
  const b = x.b, a = billGhostAmt(x), late = !b.paidAt && !x.ghost && daysUntil(x.d) < 0;
  const cls = x.ghost ? 'ghost' : b.paidAt ? 'paid' : late ? 'late' : '';
  return `<div class="bl-chip ${cls}" data-bl-open="${b.id}" style="--c:${billCat(b).color}" title="${esc(b.vendor)}${b.what ? ' · ' + esc(b.what) : ''}${x.ghost ? ' · expected' : ''}">
    <span class="bl-n">${b.paidAt && !x.ghost ? '✓ ' : ''}${esc(b.vendor)}${b.payHow === 'auto' ? '<i class="bl-auto">auto</i>' : ''}</span><span class="bl-a ${a == null ? 'none' : ''}">${a == null ? '—' : billShort(a)}</span></div>`;
}

function billCalHtml() {
  const [y, m] = blMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1), start = new Date(first); start.setDate(1 - first.getDay());
  const items = billsInMonth(blMonth), t = today();
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const day = ymd(d);
    if (i >= 35 && d.getMonth() !== m - 1) break;
    const out = d.getMonth() !== m - 1, here = items.filter(x => x.d === day);
    const inn = out ? null : billInFor(day);
    cells.push(`<div class="bl-cell ${out ? 'out' : ''} ${day === t ? 'today' : ''}" data-bl-day="${day}"><div class="bl-dh"><span class="bl-d">${d.getDate()}</span><button class="bl-add" data-bl-add="${day}" title="Add a bill due ${fmtDay(day)}">+</button></div>
      ${out ? '' : here.slice(0, 4).map(billChip).join('')}${!out && here.length > 4 ? `<button class="bl-more" data-bl-day-open="${day}">+${here.length - 4} more</button>` : ''}
      ${inn ? `<div class="bl-in" title="Collected in the ServPlus CRM that day">+${billShort(inn)} in</div>` : ''}</div>`);
  }
  // The black bar: the month by category, then collected
  const tot = {}; items.forEach(x => { const a = billGhostAmt(x); if (a) tot[x.b.cat || ''] = (tot[x.b.cat || ''] || 0) + a; });
  const cnt = {}; items.forEach(x => { cnt[x.b.cat || ''] = (cnt[x.b.cat || ''] || 0) + 1; });
  const cats = [...billCats(), BILL_NONE].filter(c => cnt[c.key]);
  let coll = null;
  if (typeof stData !== 'undefined' && stData?.jobs) { const w = stWeek(); coll = stNums(null, w.start, w.end).collected; }
  const bar = cats.map(c => `<div><span><i style="background:${c.color}"></i>${cnt[c.key]} ${esc(c.label)}</span><b>${money(tot[c.key] || 0)}</b></div>`).join('')
    + `<div class="bl-tot-all"><span>All bills</span><b>${money(Object.values(tot).reduce((a, b) => a + b, 0))}</b></div>`
    + `<div class="bl-tot-in"><span>Collected this week (since Thu 1 PM)</span><b>${coll != null ? money(coll) : window.officeCloud?.invoke && !stErr ? '…' : '—'}</b></div>`;
  return `<div class="card bl-cal-card" data-lay="Bills calendar" data-lay-def="12">
    <div class="bl-calhead"><button class="btn sm" data-bl-mon="-1" title="Month before">‹</button><h2>${first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2>
      <button class="btn sm" data-bl-mon="1" title="Next month">›</button>
      <span class="bl-key"><i class="k-paid"></i>Paid <i class="k-late"></i>Late <i class="k-ghost"></i>Expected (monthly)</span></div>
    <div class="bl-cal">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div class="bl-dn">${d}</div>`).join('')}${cells.join('')}</div>
    <div class="bl-totbar">${bar}</div></div>`;
}

function billRowHtml(b, sub, btn) {
  return `<div class="bl-row" data-bl-open="${b.id}" style="--c:${billCat(b).color}">
    <div class="bl-row-m"><span class="bl-tag">${esc(b.vendor)}</span><div class="bl-row-s">${sub}</div></div><b class="${billAmt(b) == null ? 'muted' : ''}">${billAmtTxt(b)}</b>${btn ? `<button class="btn sm ok" data-action="billPay" data-id="${b.id}">Mark paid</button>` : ''}</div>`;
}

function billBoxesHtml() {
  const open = db.bills.filter(b => !b.paidAt && b.due).sort((a, b) => a.due.localeCompare(b.due));
  const soon = open.filter(b => daysUntil(b.due) <= 7);
  const late = soon.filter(b => daysUntil(b.due) < 0);
  const lateBox = soon.map(b => { const d = daysUntil(b.due);
    return billRowHtml(b, d < 0 ? `<span class="red">${-d} day${d === -1 ? '' : 's'} late · due ${fmtDay(b.due)}</span>` : `<span class="amb">${d === 0 ? 'Due today' : 'Due ' + billRel(b.due)}</span>${b.payHow === 'auto' ? ' · autopay' : ''}`, true); }).join('')
    || '<div class="empty">✓ Nothing late or due this week.</div>';
  const up = open.filter(b => daysUntil(b.due) > 7).slice(0, 10).map(b => billRowHtml(b, `${billRel(b.due)} · ${fmtDay(b.due)}${b.payHow === 'auto' ? ' · autopay' : ''}`)).join('')
    || '<div class="empty">Nothing else coming up.</div>';
  const since = Date.now() - 14 * 86400000;
  const paid = db.bills.filter(b => b.paidAt && b.paidAt >= since).sort((a, b) => b.paidAt - a.paidAt).slice(0, 10)
    .map(b => billRowHtml(b, `<span class="ok-t">✓ Paid</span> ${billRel(ymd(b.paidAt))}${b.paidHow ? ' · ' + esc(b.paidHow) : ''}`)).join('')
    || '<div class="empty">Nothing paid in the last 2 weeks.</div>';
  // Where it went: this calendar month by category
  const items = billsInMonth(blMonth), tot = {};
  items.forEach(x => { const a = billGhostAmt(x); if (a) tot[x.b.cat || ''] = (tot[x.b.cat || ''] || 0) + a; });
  if (typeof rnMonthItems === 'function') rnMonthItems(blMonth).forEach(x => { const k = rnBillCat().key, a = rnCostNum(x); if (a) tot[k] = (tot[k] || 0) + a; });
  const T = Object.values(tot).reduce((a, b) => a + b, 0);
  const cats = [...billCats(), BILL_NONE].filter(c => tot[c.key]).sort((a, b) => tot[b.key] - tot[a.key]);
  let acc = 0; const C = 2 * Math.PI * 48;
  const segs = cats.map(c => { const len = tot[c.key] / T * C; const s = `<circle r="48" cx="64" cy="64" fill="none" stroke="${c.color}" stroke-width="15" stroke-dasharray="${Math.max(0, len - (cats.length > 1 ? 2 : 0))} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 64 64)"/>`; acc += len; return s; }).join('');
  const mon = dayOf(blMonth + '-01').toLocaleDateString('en-US', { month: 'long' });
  const ring = T ? `<div class="bl-ring"><svg viewBox="0 0 128 128" width="128" height="128">${segs}<text x="64" y="58" text-anchor="middle" font-size="10" fill="#64748b">${mon}</text><text x="64" y="76" text-anchor="middle" font-size="15" font-weight="800" fill="#17212b">${billShort(T)}</text></svg>
      <div class="bl-leg">${cats.map(c => `<div><i style="background:${c.color}"></i><span>${esc(c.label)}</span><b>${money(tot[c.key])}</b><em>${Math.round(tot[c.key] / T * 100)}%</em></div>`).join('')}</div></div>`
    : `<div class="empty">No amounts in ${mon} yet.</div>`;
  return `<div class="card" data-lay="Late + due this week" data-lay-def="3">${cardHead('⚠️', 'Late + due this week', late.length ? `<span class="pill red">${late.length} late</span>` : '')}${lateBox}</div>
    <div class="card" data-lay="Coming up" data-lay-def="3">${cardHead('📅', 'Coming up')}${up}</div>
    <div class="card" data-lay="Paid recently" data-lay-def="3">${cardHead('✅', 'Paid recently')}${paid}</div>
    <div class="card" data-lay="Where it went" data-lay-def="3">${cardHead('🍩', 'Where it went')}${ring}</div>`;
}

views.bills = {
  html() {
    billStatsLoad();
    const late30 = db.bills.filter(b => !b.paidAt && b.due && daysUntil(b.due) <= -23);
    return `<div class="page-head"><h1>🧾 Bills</h1><button class="btn" data-action="billCatsWin">⚙ Categories</button><button class="btn pri" data-action="billNew">+ Add bill</button></div>
      ${late30.length ? `<div class="alert red">⚠️ ${late30.map(b => esc(b.vendor)).join(', ')} ${late30.length > 1 ? 'are' : 'is'} close to 30 days overdue.</div>` : ''}
      ${billCalHtml()}${billBoxesHtml()}`;
  },
  after() {
    const main = document.getElementById('main');
    main.querySelectorAll('[data-bl-mon]').forEach(btn => btn.onclick = () => {
      const n = +btn.dataset.blMon;
      if (!n) blMonth = today().slice(0, 7);
      else { const d = dayOf(blMonth + '-01'); d.setMonth(d.getMonth() + n); blMonth = ymd(d).slice(0, 7); }
      render();
    });
  }
};

// Bill chips / rows / "+N more" open their file anywhere (calendar, boxes, day window)
document.addEventListener('click', e => {
  if (e.target.closest('button[data-action], a')) return;
  const add = e.target.closest('[data-bl-add]');
  if (add) { e.stopPropagation(); return billNew({ due: add.dataset.blAdd }); }
  const more = e.target.closest('[data-bl-day-open]');
  if (more) { e.stopPropagation(); return billDayOpen(more.dataset.blDayOpen); }
  const t = e.target.closest('[data-bl-open]');
  if (t) { e.stopPropagation(); billOpen(t.dataset.blOpen); }
}, true);

function billDayOpen(day) {
  eqWin('🧾 Bills · ' + dayOf(day).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), () => {
    const items = billsInMonth(day.slice(0, 7)).filter(x => x.d === day);
    const inn = billInFor(day);
    return items.map(x => billRowHtml(x.b, x.ghost ? 'Expected (monthly) · ' + esc(billCat(x.b).label) : (x.b.paidAt ? '<span class="ok-t">✓ Paid</span> · ' : '') + esc(billCat(x.b).label), !x.b.paidAt && !x.ghost)).join('')
      + (typeof rnMonthItems === 'function' ? rnMonthItems(day.slice(0, 7)).filter(x => x.d === day).map(rnBillRow).join('') : '')
      + (inn ? `<div class="bl-in" style="margin-top:10px">+${money(inn)} collected that day</div>` : '');
  }, 'bl-day-win');
}

// ---------- The bill file ----------
const blWins = new Set();
function billRedrawWins() { blWins.forEach(w => w.bg.isConnected ? w.redraw() : blWins.delete(w)); }
function billHistory(b) {
  const k = norm(b.vendor);
  return db.bills.filter(x => x.paidAt && norm(x.vendor) === k).sort((a, c) => c.paidAt - a.paidAt);
}
function billFileHtml(b) {
  const st = billState(b), c = billCat(b);
  const card = (i, title, btn, body) => `<div class="eqf-card"><div class="eqf-h"><span>${i} ${title}</span>${btn || ''}</div>${body}</div>`;
  const facts = [['💲', 'Amount', billAmt(b) == null ? 'Not entered yet' : money(billAmt(b))], ['📅', 'Due', b.due ? fmtDay(b.due, true) : '—'],
    ['🔁', 'Repeats', b.repeat === 'monthly' ? 'Every month' + (b.varies ? ' · amount changes' : '') : 'No'], ['💳', 'How it’s paid', esc(billPayLabel(b)) || '—']];
  const site = b.website ? `<a class="btn sm" href="${esc(ctWebHref(b.website))}" target="_blank" rel="noopener">↗ ${esc(b.website.replace(/^https?:\/\//i, '').replace(/\/$/, ''))}</a>` : '<span class="muted">No website saved</span>';
  const aps = typeof apsForBill === 'function' ? apsForBill(b) : [];
  const hist = billHistory(b);
  const left = `<div class="eqf-card eqf-top">
      <div class="eqf-head"><div class="eqf-pic eqf-ico" style="background:${c.color}22">🧾</div>
        <div class="eqf-id"><div class="eqf-name">${esc(b.vendor)}</div><div class="eqf-kind"><i class="bl-dot" style="background:${c.color}"></i>${esc(c.label)}${b.what ? ' · ' + esc(b.what) : ''}</div></div>
        <div class="eqf-status ${b.paidAt ? 'ok' : st.cls === 'red' ? 'bad' : 'wait'}"><b>${b.paidAt ? '✓ Paid' : esc(st.label)}</b><span>${b.paidAt ? fmtWhen(b.paidAt) + (b.paidHow ? ' · ' + esc(b.paidHow) : '') : b.due ? billRel(b.due) : ''}</span></div></div>
      <div class="eqf-facts">${facts.map(([i, l, v]) => `<div><span>${i} ${l}</span><b>${v}</b></div>`).join('')}</div>
      <div class="bl-site">🌐 ${site}</div>
      ${b.note ? `<div class="ap-detail" style="margin-top:8px">${esc(b.note)}</div>` : ''}
      <div class="eqf-acts">${b.paidAt ? '' : `<button class="btn ok" data-action="billPay" data-id="${b.id}">✓ Mark paid</button>`}<button class="btn" data-bl-edit="${b.id}">✏️ Edit</button><button class="btn red" data-bl-del="${b.id}">🗑 Delete</button></div></div>
    ${aps.length && typeof ownerBoxHtml === 'function' ? ownerBoxHtml(aps) : ''}`;
  const right = card('📄', 'The bill', '', docPreviewHtml(b) || '<div class="eqf-empty">No scan of this bill. Scan it with 📄 Scan anything and it shows here.</div>')
    + card('🕘', 'Payment history', '', hist.map(h => `<div class="bl-hist ${h === b ? 'this' : ''}"><div><b>${fmtWhen(h.paidAt)}</b><span>Due ${fmtDay(h.due, true)}${h.paidHow ? ' · ' + esc(h.paidHow) : ''}${h.paidBy ? ' · by ' + esc(h.paidBy) : ''}${h.paidNote ? ' · ' + esc(h.paidNote) : ''}</span></div><b>${billAmtTxt(h)}</b></div>`).join('') || '<div class="eqf-empty">Not paid yet.</div>');
  return `<div class="bl-file">${typeof ctFileTop === 'function' ? ctFileTop(b.vendor) : ''}<div class="bl-file-cols"><div>${left}</div><div>${right}</div></div></div>`;
}
async function billOpen(id) {
  const b = byId(db.bills, id); if (!b) return;
  const w = eqWin('🧾 ' + b.vendor, () => { const x = byId(db.bills, id); return x ? billFileHtml(x) : '<div class="empty">This bill was deleted.</div>'; }, 'bl-file-win');
  blWins.add(w);
  w.bg.addEventListener('click', async e => {
    const ed = e.target.closest('[data-bl-edit]'), del = e.target.closest('[data-bl-del]');
    if (ed) { await billEdit(id); w.redraw(); }
    if (del) { const x = byId(db.bills, id); if (x && await sure('Delete this bill?', [esc(x.vendor) + ' · ' + billAmtTxt(x) + (x.due ? ' · due ' + fmtDay(x.due, true) : '')], 'Delete')) { db.bills = db.bills.filter(y => y !== x); await saveDb(); w.close(); render(); toast('Bill deleted'); } }
  });
  return w;
}

function billFields() {
  return [
    { name: 'vendor', label: 'Name (what goes on the file: Verizon, Comcast, PG&E…)', required: true, list: [...new Set(db.bills.map(b => b.vendor))] },
    { name: 'what', label: 'What it is for' },
    { name: 'cat', label: 'Category', type: 'select', options: [['', 'Not sorted yet'], ...billCats().map(c => [c.key, c.label])] },
    { name: 'amount', label: 'Amount (leave empty until the real bill comes in)', type: 'money', half: true },
    { name: 'due', label: 'Due date', type: 'date', required: true, half: true },
    { name: 'repeat', label: 'Repeats', type: 'select', options: [['none', 'No'], ['monthly', 'Every month']], half: true },
    { name: 'varies', label: 'Amount', type: 'check', text: 'Changes every month (next month starts empty)', half: true },
    { name: 'payHow', label: 'How it’s paid', type: 'select', options: BILL_PAY, half: true },
    { name: 'payCard', label: 'Which card / account', placeholder: 'e.g. Chase card ending 4410', half: true },
    { name: 'website', label: 'Website to pay it (no passwords)' },
    { name: 'note', label: 'Notes', type: 'textarea' }
  ];
}
function billSureLine(v) { return `<b>${esc(v.vendor)}</b> · ${v.amount === '' || v.amount == null ? 'amount not entered' : money(v.amount)} · due ${fmtDay(v.due, true)}`; }
async function billNew(pre) {
  const v = await form('Add bill', billFields(), { repeat: 'none', ...(pre && !pre.nodeType ? pre : {}) });
  if (!v) return;
  if (!(await sure('Add this bill?', [billSureLine(v)]))) return;
  db.bills.push({ id: uid(), ...v, at: Date.now() }); await saveDb(); render(); toast('✓ Bill added');
}
actions.billNew = () => billNew();
async function billEdit(id) {
  const b = byId(db.bills, id); if (!b) return;
  const v = await form('Edit bill · ' + b.vendor, billFields(), b);
  if (!v) return;
  if (!(await sure('Save these changes?', [billSureLine(v)]))) return;
  Object.assign(b, v); await saveDb(); render(); billRedrawWins(); toast('✓ Saved');
}
async function billPay(id) {
  const b = byId(db.bills, id); if (!b) return;
  const pay = BILL_PAY.find(p => p[0] === b.payHow)?.[1];
  const v = await form('Mark paid · ' + b.vendor, [
    ...(billAmt(b) == null ? [{ name: 'amount', label: 'How much was it?', type: 'money', required: true }] : []),
    { name: 'paidHow', label: 'How it was paid', list: ['Autopay', 'Card', 'Check', 'ACH', 'Online'] },
    { name: 'paidNote', label: 'Confirmation # or note' }
  ], { paidHow: b.payHow && b.payHow !== 'other' ? pay : '' }, { saveLabel: 'Mark paid' });
  if (!v) return;
  const amt = v.amount != null && v.amount !== '' ? v.amount : billAmt(b);
  const lines = [`${esc(b.vendor)} · ${amt == null ? '—' : money(amt)}`];
  if (b.repeat === 'monthly') lines.push(`Next month's bill will be added (due ${fmtDay(billNextDue(b), true)}${b.varies ? ', amount empty until it comes in' : ''}).`);
  if (!(await sure('Mark this bill paid?', lines, 'Yes, paid'))) return;
  Object.assign(b, v, { paidAt: Date.now(), paidBy: window.officeCloud?.name?.() || '' });
  if (b.repeat === 'monthly') db.bills.push({ id: uid(), vendor: b.vendor, what: b.what, cat: b.cat, amount: b.varies ? '' : b.amount, varies: b.varies, payHow: b.payHow, payCard: b.payCard, website: b.website, due: billNextDue(b), repeat: 'monthly', note: b.note, at: Date.now() });
  await saveDb(); render(); billRedrawWins(); toast('✓ Paid');
}

// ---------- Settings → 🧾 Bill categories ----------
function billCatsCardHtml(inWin) {
  const cats = billCats();
  const n = k => db.bills.filter(b => (b.cat || '') === k).length;
  return `<div class="card">${inWin ? '' : cardHead('🧾', 'Bill categories')}
    ${cats.map((c, i) => `<div class="row"><i class="bl-dot" style="background:${c.color};width:14px;height:14px"></i><div class="row-main">${esc(c.label)} <span class="small muted">${n(c.key)} bill${n(c.key) === 1 ? '' : 's'}</span></div>
      <button class="btn sm" data-action="billCatEdit" data-i="${i}">✏️</button><button class="btn sm" data-action="billCatUp" data-i="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-action="billCatDel" data-i="${i}">✕</button></div>`).join('')}
    ${n('') ? `<div class="small muted" style="margin-top:6px">${n('')} bill${n('') === 1 ? ' is' : 's are'} not sorted yet: open the bill → ✏️ Edit → Category.</div>` : ''}
    <button class="btn pri" style="margin-top:10px" data-action="billCatEdit">+ Add category</button></div>`;
}
async function billCatEdit(el) {
  const cats = billCats(), i = el?.dataset?.i, c = i != null ? cats[+i] : null;
  const v = await form(c ? 'Change category' : 'Add a category', [
    { name: 'label', label: 'Name', required: true },
    { name: 'color', label: 'Color', type: 'select', options: BILL_COLORS.map((x, k) => [x, ['Sky blue', 'Indigo', 'Teal', 'Purple', 'Red', 'Orange', 'Green', 'Grey', 'Pink', 'Lime', 'Dark teal', 'Violet'][k]]) }
  ], c || { color: BILL_COLORS[cats.length % BILL_COLORS.length] });
  if (!v) return;
  if (!(await sure(c ? 'Save this category?' : 'Add this category?', [c && c.label !== v.label ? `${esc(c.label)} → <b>${esc(v.label)}</b> (its bills keep it)` : `<b>${esc(v.label)}</b>`]))) return;
  if (c) Object.assign(c, v); else cats.push({ key: 'c' + uid(), ...v });
  await saveDb(); render(); blCatRedraw(); toast('✓ Saved');
}
async function billCatDel(el) {
  const cats = billCats(), c = cats[+el.dataset.i]; if (!c) return;
  const n = db.bills.filter(b => b.cat === c.key).length;
  if (!(await sure('Remove this category?', [`<b>${esc(c.label)}</b>`, n ? `${n} bill${n === 1 ? '' : 's'} in it go back to “Not sorted yet”.` : 'No bills use it.'], 'Remove'))) return;
  db.bills.forEach(b => { if (b.cat === c.key) b.cat = ''; });
  cats.splice(cats.indexOf(c), 1); await saveDb(); render(); blCatRedraw(); toast('Category removed');
}
async function billCatUp(el) { const cats = billCats(), i = +el.dataset.i; if (i > 0) { [cats[i - 1], cats[i]] = [cats[i], cats[i - 1]]; await saveDb(); render(); blCatRedraw(); } }
// The same list as a window over the Bills page (owner 2026-12-05: "it should also be a pop-up from here", it lives in Settings too)
let blCatWin = null;
function billCatsWin() { blCatWin = eqWin('🧾 Bill categories', () => billCatsCardHtml(true), 'bl-cat-win'); }
const blCatRedraw = () => { if (blCatWin?.bg.isConnected) blCatWin.redraw(); };
Object.assign(actions, { billCatEdit, billCatDel, billCatUp, billCatsWin });
const _blMgmt = views.management.html;
views.management.html = function () { const h = _blMgmt.apply(this, arguments); const i = h.indexOf('<div class="card">' + cardHead('💾', 'Backup')); return i < 0 ? h + billCatsCardHtml() : h.slice(0, i) + billCatsCardHtml() + h.slice(i); };
