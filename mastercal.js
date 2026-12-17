/* 📅 Master calendar (owner 2026-12-05, picked Option 1 "buttons across the top", from a "Company Calendar" picture):
   ONE calendar for the whole office. Every department keeps its own records; the calendar only SHOWS their dates
   ("enter it once, manage it in its department, show it everywhere it matters"). Nothing is stored for it.
   - Category buttons (tick = shown): Bills, Insurance & Licenses, Time Off, Equipment, Trucks / Cars, Shop & Purchasing,
     General events. Dashboard + Calendar page open with all ticked, the Bills page with only Bills (not remembered).
   - A tile click = its record as a window over the calendar. Drag a tile to another day = its real date changes
     (one window asks; a monthly bill / weekly reminder asks "Just this one" / "This and every one after").
   - The green "+$X in" (money collected that day in the ServPlus CRM) shows while Bills is ticked. */

const MC_CATS = [
  { key: 'bills', label: 'Bills', color: '#16a34a' },
  { key: 'ins', label: 'Insurance & Licenses', color: '#d97706' },
  { key: 'timeoff', label: 'Time Off', color: '#9333ea' },
  { key: 'equip', label: 'Equipment', color: '#0891b2' },
  { key: 'trucks', label: 'Trucks / Cars', color: '#64748b' },
  { key: 'shop', label: 'Purchase', color: '#ea580c' },
  { key: 'gen', label: 'General', color: '#2563eb' }
];
// A department page opens on its own category; others = all. Bills also shows Insurance & Licenses (owner 2026-12-06: "they are kind of like bills")
const MC_PAGE_CATS = { bills: ['bills', 'ins'], calendar: ['timeoff'] };   // calendar = the Time Off page (owner 2026-12-06)
let mcMonth = today().slice(0, 7);
let mcState = { page: '', on: null };
let mcLastRoute = '';
let mcView = 'roll';   // always 'roll' = this week + the next 4 weeks (the View drop-down was removed 2026-12-06)
// No emojis on the calendar (owner 2026-12-05): tile words are shown without them
const mcPlain = s => String(s || '').replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]️?/gu, '').replace(/\s{2,}/g, ' ').trim();
const mcReg = new Map(); let mcN = 0;

// Every draw of a new page starts the buttons over (not remembered)
const _mcNav = drawNav;
drawNav = function (r) { if (r !== mcLastRoute) { mcLastRoute = r; mcState = { page: '', on: null }; mcMonth = today().slice(0, 7); mcView = 'roll'; } return _mcNav.apply(this, arguments); };

function mcOn(page) {
  if (mcState.page !== page || !mcState.on) {
    const only = MC_PAGE_CATS[page];
    mcState = { page, on: Object.fromEntries(MC_CATS.map(c => [c.key, !only || only.includes(c.key)])) };
  }
  return mcState.on;
}
const mcCat = k => MC_CATS.find(c => c.key === k);

// Everything on the days shown: { day: [item] }. item = { cat, text, amt, cls, attrs, mv, rep, day }
function mcMap(days) {
  const map = {}, t0 = today(), add = (day, it) => { (map[day] ||= []).push({ ...it, day }); };
  const inRange = new Set(days);
  // Bills (real + expected monthly ones) for each month the grid touches
  [...new Set(days.map(d => d.slice(0, 7)))].forEach(ym => billsInMonth(ym).forEach(x => {
    if (!inRange.has(x.d)) return;
    const b = x.b, a = billGhostAmt(x), late = !b.paidAt && !x.ghost && x.d < t0;
    add(x.d, { cat: 'bills', text: (b.paidAt && !x.ghost ? '✓ ' : '') + b.vendor, amt: a == null ? '—' : billShort(a), dot: billCat(b).color, auto: b.payHow === 'auto',
      cls: x.ghost ? 'ghost' : b.paidAt ? 'paid' : late ? 'late' : '', attrs: `data-bl-open="${b.id}"`,
      tip: x.ghost ? 'Expected (monthly). Move the real bill to change the day.' : '',
      mv: x.ghost || b.paidAt ? null : { k: 'bill', id: b.id }, rep: b.repeat === 'monthly' });
  }));
  // Insurance & licenses: on the expiry day with the renewal cost; renewed ones (History) ✓ on their old date (insurance.js)
  [...new Set(days.map(d => d.slice(0, 7)))].forEach(ym => rnMonthItems(ym).forEach(x => {
    if (!inRange.has(x.d)) return;
    const a = rnCostNum(x);
    add(x.d, { cat: 'ins', text: (x.paid ? '✓ ' : '') + x.r.name + (x.paid ? ' renewed' : ' expires'), amt: a == null ? '' : billShort(a),
      cls: x.paid ? 'paid' : x.d < t0 ? 'late' : '', attrs: `data-action="rnOpen" data-id="${x.r.id}"`,
      mv: x.paid ? null : { k: 'field', list: 'renewals', id: x.r.id, f: 'expires' }, tip: x.paid ? 'Renewed. This is the old date.' : '' });
  }));
  for (const day of days) {
    (db.events || []).filter(e => e.date === day).forEach(e => add(day, { cat: 'gen', text: e.text, cls: e.done ? 'paid' : '', attrs: `data-action="calEvent" data-id="${e.id}"`, mv: { k: 'field', list: 'events', id: e.id, f: 'date' } }));
    db.approvals.forEach(a => {
      if (a.status === 'later' && a.laterDate === day) add(day, { cat: 'gen', text: `Owner: ${a.title}`, attrs: `data-action="apReview" data-id="${a.id}"`, mv: { k: 'field', list: 'approvals', id: a.id, f: 'laterDate' } });
      if (a.status === 'more' && a.moreDate === day) add(day, { cat: 'gen', text: `Owner: ${a.title}`, attrs: `data-action="apReview" data-id="${a.id}"`, mv: { k: 'field', list: 'approvals', id: a.id, f: 'moreDate' } });
    });
    db.purchases.filter(p => p.status === 'ordered' && (p.eta || p.delivery) === day).forEach(p => {
      const f = p.eta ? 'eta' : 'delivery';
      if (p.equipId) add(day, { cat: 'equip', text: `Part for ${p.equipment || 'a machine'}: ${p.item}`, attrs: `data-action="eqOpen" data-id="${p.equipId}"`, mv: { k: 'field', list: 'purchases', id: p.id, f } });
      else add(day, { cat: 'shop', text: `Delivery: ${p.item}`, attrs: `data-action="purOpen" data-id="${p.id}"`, mv: { k: 'field', list: 'purchases', id: p.id, f } });
    });
    calRulesOn(day).forEach(r => add(day, { cat: r.k === 'dispatch' ? 'gen' : 'shop', text: r.text, cls: 'rule', attrs: `data-action="calRule" data-k="${r.k}" data-day="${r.orig}"`, mv: { k: 'rule', rk: r.k, orig: r.orig }, rep: true }));
    if (typeof tfCalItems === 'function') tfCalItems(day).forEach(i => add(day, { cat: 'trucks', text: i.text, cls: i.cls === 'late' && day < t0 ? 'late' : '', attrs: `data-action="${i.act}"`,
      mv: i.mv ? { k: 'obj', o: i.mv[0], f: i.mv[1] } : null, tip: i.mv ? '' : 'Change this date in the truck file (✏️ Edit on the service).' }));
  }
  // Time off: one tile on every day off
  db.timeOff.filter(t => t.from && t.to).forEach(t => {
    for (let d = t.from, n = 0; d <= t.to && n < 120; d = addDays(d, 1), n++) if (inRange.has(d))
      add(d, { cat: 'timeoff', text: `${/\boff\b/i.test(t.who || '') ? t.who : (t.who || 'Someone') + ' off'}${t.kind && t.kind !== 'Vacation' ? ' · ' + t.kind : ''}`, attrs: `data-action="toView" data-id="${t.id}"`, mv: { k: 'timeoff', id: t.id } });
  });
  return map;
}

function mcChip(it, big) {
  const c = mcCat(it.cat), id = ++mcN; mcReg.set(String(id), it);
  const tip = `${it.text}${it.amt ? ' · ' + it.amt : ''} · ${c.label}${it.tip ? '\n' + it.tip : it.mv ? '\nDrag it to another day to move it.' : ''}`;
  return `<div class="mc-chip ${it.cls || ''}${big ? ' big' : ''}" ${it.attrs} ${it.mv && !big ? `draggable="true" data-mv="${id}"` : ''} style="--c:${c.color}" title="${esc(tip)}">
    <i class="mc-bd" style="background:${it.dot || c.color}"></i><span class="mc-n">${it.wk ? `<em class="mc-wk">${it.wk}</em>` : ''}${esc(mcPlain(it.text))}${it.auto ? '<em class="mc-auto">auto</em>' : ''}</span>${it.amt ? `<span class="mc-a">${esc(it.amt)}</span>` : ''}</div>`;
}

// A Friday also holds that Saturday + Sunday; other days just themselves
function mcWeekendDays(day) { return dayOf(day).getDay() === 5 ? [day, addDays(day, 1), addDays(day, 2)] : [day]; }
const MC_ORDER = Object.fromEntries(MC_CATS.map((c, i) => [c.key, i]));
function mcDayList(map, day, on) {
  const out = [];
  mcWeekendDays(day).forEach((d, i) => (map[d] || []).forEach(it => {
    if (!on[it.cat] || (i && it.cat === 'timeoff')) return;   // nobody works weekends: no "off" tiles for them
    out.push(i ? { ...it, wk: i === 1 ? 'Sat' : 'Sun' } : it);
  }));
  return out.sort((a, b) => (a.wk || '').localeCompare(b.wk || '') || MC_ORDER[a.cat] - MC_ORDER[b.cat]);
}
function mcGridHtml(page) {
  const on = mcOn(page), t = today();
  const [y, m] = mcMonth.split('-').map(Number);
  // Monday – Friday only (owner 2026-12-05: she doesn't work weekends). Saturday + Sunday things show on that Friday, tagged.
  // The month we're in = ROLLING: this week is always the top row, then the next 4 weeks (owner 2026-12-05: "she will always
  // have her week showing at the top"; on Monday the rows move up). Other months show as a normal month.
  const roll = mcView === 'roll' && mcMonth === t.slice(0, 7);
  const first = new Date(y, m - 1, 1), start = roll ? dayOf(t) : new Date(first);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const all = [], days = [];
  for (let w = 0; w < 6; w++) {
    const mon = new Date(start); mon.setDate(start.getDate() + w * 7);
    if (roll ? w >= 5 : w && mon > new Date(y, m, 0)) break;
    for (let i = 0; i < 7; i++) { const d = new Date(mon); d.setDate(mon.getDate() + i); all.push(ymd(d)); if (i < 5) days.push(ymd(d)); }
  }
  if (mcN > 5000) { mcReg.clear(); mcN = 0; }
  const map = mcMap(all);
  const cells = days.map(day => {
    const out = !roll && dayOf(day).getMonth() !== m - 1;
    const list = mcDayList(map, day, on);
    const inn = !out && on.bills ? mcWeekendDays(day).reduce((s, d) => s + (billInFor(d) || 0), 0) || null : null;
    return `<div class="mc-cell ${out ? 'out' : ''} ${mcWeekendDays(day).includes(t) ? 'today' : ''}" data-mc-day="${day}">
      <div class="mc-dh"><span class="mc-d">${roll && (dayOf(day).getDate() === 1 || day === days[0]) ? dayOf(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : dayOf(day).getDate()}</span><button class="mc-add" data-mc-add="${day}" title="Add something on ${fmtDay(day)}">+</button></div>
      ${list.slice(0, 4).map(it => mcChip(it)).join('')}${list.length > 4 ? `<button class="mc-more" data-mc-dayopen="${day}">+${list.length - 4} more</button>` : ''}
      ${inn ? `<div class="mc-inm" title="Collected in the ServPlus CRM that day">+${billShort(inn)} in</div>` : ''}</div>`;
  });
  // Look from the owner's picture (2026-12-05): title + Add event, "All categories" + dot buttons, ‹ month › + View,
  // bordered day-name boxes with the day's focus as a small tag, no emojis
  const allOn = MC_CATS.every(c => on[c.key]);
  const btns = `<button class="mc-cb mc-allc ${allOn ? 'on' : ''}" data-mc-all="1">${allOn ? '<span class="mc-ck">✓</span>' : ''}All categories</button>`
    + MC_CATS.map(c => `<button class="mc-cb ${on[c.key] && !allOn ? 'sel' : ''} ${on[c.key] ? '' : 'off'}" data-mc-cat="${c.key}" style="--c:${c.color}"><i style="background:${c.color}"></i>${esc(c.label)}</button>`).join('');
  const md = d => dayOf(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const title = roll ? `${md(days[0])} – ${md(days[days.length - 1])}, ${dayOf(days[days.length - 1]).getFullYear()}` : first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const cal = '<svg class="mc-ico" viewBox="0 0 24 24" width="26" height="26"><rect x="3" y="5" width="18" height="16" rx="3" fill="#dbeafe" stroke="#2563eb" stroke-width="1.6"/><path d="M3 10h18" stroke="#2563eb" stroke-width="1.6"/><path d="M8 3v4M16 3v4" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round"/><g fill="#2563eb"><rect x="6.5" y="12.5" width="2.5" height="2.2" rx=".5"/><rect x="10.75" y="12.5" width="2.5" height="2.2" rx=".5"/><rect x="15" y="12.5" width="2.5" height="2.2" rx=".5"/><rect x="6.5" y="16.2" width="2.5" height="2.2" rx=".5"/><rect x="10.75" y="16.2" width="2.5" height="2.2" rx=".5"/></g></svg>';
  // Owner 2026-12-06: the dates sit in the middle of the top row (no View drop-down), and everything down to the day
  // names stays put while only the days scroll (.mc-top / .mc-days)
  return `<div class="mc-top"><div class="mc-head"><span class="mc-hl">${cal}<span class="mc-ttl">Master calendar</span></span>
      <span class="mc-nav2"><button class="mc-arw" data-mc-mon="-1" title="Month before">‹</button><b class="mc-mt">${title}</b><button class="mc-arw" data-mc-mon="1" title="Next month">›</button>${mcMonth !== t.slice(0, 7) ? '<button class="btn sm" data-mc-mon="0">Today</button>' : ''}</span>
      <span class="mc-hbtns"><button class="btn sm" data-action="calFocus" title="One subject a day, shown beside each day name">Focus days</button><button class="btn pri mc-addev" data-mc-addev="1">+ Add event</button></span></div>
    <div class="mc-cbs">${btns}</div>
    <div class="mc-grid mc-dns">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => { const f = typeof focusOf === 'function' ? focusOf(i + 1) : ''; return `<div class="mc-dn"><b>${d}</b>${f ? `<span class="mc-dn-f" title="Focus: ${esc(f)}">${esc(f)}</span>` : ''}</div>`; }).join('')}</div></div>
    <div class="mc-days"><div class="mc-grid">${cells.join('')}</div>
    <div class="small muted" style="margin-top:8px">Click a tile to open it. Drag a tile to another day to change its date. Click a day to see everything on it.</div></div>`;
}
function mcHtml(page, extra = '') {
  if (mcOn(page).bills) billStatsLoad();
  return `<div class="card mc-card" data-lay="Master calendar" data-lay-def="12" data-mc-page="${page}"><div class="mc-in">${mcGridHtml(page)}</div>${extra}</div>`;
}
function mcRedraw() { document.querySelectorAll('.mc-card').forEach(c => { const i = c.querySelector('.mc-in'); if (i) i.innerHTML = mcGridHtml(c.dataset.mcPage); }); }

// ---------- Where it shows ----------
// Dashboard: all categories
const _mcDash = views.dashboard.html;
views.dashboard.html = function () { return _mcDash.apply(this, arguments) + mcHtml('dashboard'); };
// Calendar page: replaces the old month box (the week stays above it)
monthHtml = function () { return `<div style="margin-top:16px">${mcHtml('workday')}</div>`; };
// Time Off page: the same calendar under the time off tiles, opened with only Time Off ticked (owner 2026-12-06); its + adds time off
const _mcTimeOff = views.calendar.html;
views.calendar.html = function () { return _mcTimeOff.apply(this, arguments) + `<div style="margin-top:16px">${mcHtml('calendar')}</div>`; };
// Bills page: the same calendar with only Bills ticked + the black totals bar
billCalHtml = function () { blMonth = mcMonth; return mcHtml('bills', billTotBarHtml()); };
function billTotBarHtml() {
  const [y, m] = blMonth.split('-').map(Number), first = new Date(y, m - 1, 1);
  const items = billsInMonth(blMonth), tot = {}, cnt = {};
  items.forEach(x => { const a = billGhostAmt(x), k = x.b.cat || ''; if (a) tot[k] = (tot[k] || 0) + a; cnt[k] = (cnt[k] || 0) + 1; });
  rnMonthItems(blMonth).forEach(x => { const a = rnCostNum(x), k = rnBillCat().key; if (a) tot[k] = (tot[k] || 0) + a; cnt[k] = (cnt[k] || 0) + 1; });
  const cats = [...billCats(), BILL_NONE].filter(c => cnt[c.key]);
  let coll = null;
  if (typeof stData !== 'undefined' && stData?.jobs) { const w = stWeek(); coll = stNums(null, w.start, w.end).collected; }
  return `<div class="bl-totbar">${cats.map(c => `<div><span><i style="background:${c.color}"></i>${cnt[c.key]} ${esc(c.label)}</span><b>${money(tot[c.key] || 0)}</b></div>`).join('')}
    <div class="bl-tot-all"><span>All bills</span><b>${money(Object.values(tot).reduce((a, b) => a + b, 0))}</b></div>
    <div class="bl-tot-in"><span>Collected this week (since Thu 1 PM)</span><b>${coll != null ? money(coll) : window.officeCloud?.invoke && !stErr ? '…' : '—'}</b></div></div>`;
}

// ---------- Buttons, days, + ----------
async function mcDayOpen(day) {
  const page = mcState.page || mcLastRoute, on = mcOn(page);
  const list = mcDayList(mcMap(mcWeekendDays(day)), day, on);
  const inn = on.bills ? mcWeekendDays(day).reduce((s, d) => s + (billInFor(d) || 0), 0) || null : null;
  const r = await ask(dayOf(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (dayOf(day).getDay() === 5 ? ' + the weekend' : ''),
    `<div class="mc-daylist">${list.map(it => mcChip(it, true)).join('') || '<div class="muted">Nothing on this day.</div>'}</div>${inn ? `<div class="mc-inm" style="margin-top:10px">+${money(inn)} collected that day</div>` : ''}`,
    [{ label: 'Close', value: null }, { label: '+ Add a bill', value: 'bill' }, { label: '+ Add to calendar', cls: 'pri', value: 'add' }]);
  if (r === 'bill') billNew({ due: day }); else if (r === 'add') calAddTo(day);
}
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('.modal .mc-chip')) { setTimeout(() => t.closest('.modal-bg')?.remove(), 0); return; }
  const cat = t.closest('[data-mc-cat]');
  if (cat) {
    // With All categories on, a category button shows only that one; then each button adds / takes away one;
    // taking away the last one goes back to All
    const on = mcOn(cat.closest('.mc-card')?.dataset.mcPage || ''), k = cat.dataset.mcCat;
    if (MC_CATS.every(c => on[c.key])) MC_CATS.forEach(c => { on[c.key] = c.key === k; });
    else { on[k] = !on[k]; if (!MC_CATS.some(c => on[c.key])) MC_CATS.forEach(c => { on[c.key] = true; }); }
    return mcRedraw();
  }
  if (t.closest('[data-mc-addev]')) return route() === 'bills' ? billNew({ due: today() }) : route() === 'calendar' ? toNew({ from: today(), to: today() }) : mcAddPick(today());
  if (t.closest('[data-mc-all]')) { const on = mcOn(t.closest('.mc-card')?.dataset.mcPage || ''); MC_CATS.forEach(c => { on[c.key] = true; }); return mcRedraw(); }
  const mon = t.closest('[data-mc-mon]');
  if (mon) {
    const n = +mon.dataset.mcMon;
    if (!n) mcMonth = today().slice(0, 7); else { const d = dayOf(mcMonth + '-01'); d.setMonth(d.getMonth() + n); mcMonth = ymd(d).slice(0, 7); }
    return route() === 'bills' ? render() : mcRedraw();
  }
  const add = t.closest('[data-mc-add]');
  if (add) { const day = add.dataset.mcAdd; return route() === 'bills' ? billNew({ due: day }) : route() === 'calendar' ? toNew({ from: day, to: day }) : mcAddPick(day); }
  const more = t.closest('[data-mc-dayopen]');
  if (more) return mcDayOpen(more.dataset.mcDayopen);
  if (t.closest('.mc-chip, button, a')) return;
  const cell = t.closest('.mc-cell');
  if (cell && !cell.closest('.modal')) mcDayOpen(cell.dataset.mcDay);
});

// ---------- Drag a tile = change its date ----------
let mcDrag = null;
document.addEventListener('dragstart', e => {
  const c = e.target.closest?.('.mc-chip[data-mv]'); if (!c) return;
  mcDrag = mcReg.get(c.dataset.mv) || null; if (!mcDrag) return;
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', mcDrag.text);
  setTimeout(() => c.classList.add('mc-dragging'), 0);
});
document.addEventListener('dragend', () => { mcDrag = null; document.querySelectorAll('.mc-dragging, .mc-cell.over').forEach(x => x.classList.remove('mc-dragging', 'over')); });
document.addEventListener('dragover', e => {
  const cell = mcDrag && e.target.closest?.('.mc-cell'); if (!cell) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.mc-cell.over').forEach(x => x !== cell && x.classList.remove('over')); cell.classList.add('over');
});
document.addEventListener('drop', e => {
  const cell = mcDrag && e.target.closest?.('.mc-cell'); if (!cell) return;
  e.preventDefault(); const it = mcDrag; mcDrag = null; cell.classList.remove('over');
  mcMove(it, cell.dataset.mcDay);
});

const mcNice = d => dayOf(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
async function mcMove(it, nd) {
  if (!nd || nd === it.day) return;
  const mv = it.mv, c = mcCat(it.cat);
  let line = `<b>${esc(it.text)}</b> · ${esc(c.label)}`, when = `${mcNice(it.day)} → <b>${mcNice(nd)}</b>`;
  let t = null;
  if (mv.k === 'timeoff') {
    t = byId(db.timeOff, mv.id); if (!t) return;
    const dd = Math.round((dayOf(nd) - dayOf(it.day)) / 86400000);
    when = `${toRange(t)} → <b>${toRange({ from: addDays(t.from, dd), to: addDays(t.to, dd) })}</b>`;
    mv.dd = dd;
  }
  const html = `<ul class="ask-list"><li>${line}</li><li>${when}</li>${it.rep ? `<li class="small muted">${mv.k === 'rule' ? 'This happens every week.' : 'This bill comes every month.'}</li>` : ''}</ul>`;
  const btns = it.rep
    ? [{ label: 'Go back', value: null }, { label: mv.k === 'rule' ? 'Just this week' : 'Just this month', value: 'one' }, { label: mv.k === 'rule' ? 'Every week from now on' : 'This and every month after', cls: 'pri', value: 'all' }]
    : [{ label: 'Go back', value: null }, { label: 'Move it', cls: 'pri', value: 'one' }];
  const r = await ask('Move this to another day?', html, btns);
  if (!r) return;
  if (mv.k === 'bill') {
    const b = byId(db.bills, mv.id); if (!b) return;
    if (r === 'one' && it.rep) b.usual ||= b.due; else delete b.usual;
    b.due = nd;
  } else if (mv.k === 'field') {
    const x = byId(db[mv.list] || [], mv.id); if (!x) return; x[mv.f] = nd;
  } else if (mv.k === 'obj') {
    if (!mv.o) return; mv.o[mv.f] = nd;
  } else if (mv.k === 'timeoff') {
    t.from = addDays(t.from, mv.dd); t.to = addDays(t.to, mv.dd);
  } else if (mv.k === 'rule') {
    const s = db.settings;
    if (r === 'one') { s.calRuleMoves ||= {}; s.calRuleMoves[mv.rk + '|' + mv.orig] = nd; }
    else { s.calRuleDow ||= {}; s.calRuleDow[mv.rk] = dayOf(nd).getDay(); Object.keys(s.calRuleMoves || {}).forEach(k => { if (k.startsWith(mv.rk + '|') && k.split('|')[1] >= it.day) delete s.calRuleMoves[k]; }); }
  }
  await saveDb(); render(); if (typeof billRedrawWins === 'function') billRedrawWins();
  if (mv.k === 'timeoff' && typeof toLinkPush === 'function') toLinkPush();
  toast('✓ Moved to ' + fmtDay(nd, true));
}


// "What are you adding?" (owner 2026-12-06): the calendar's + Add event and each day's + on the Dashboard ask first,
// then open the SAME window that page uses, so it lands where it belongs in the CRM (and on this calendar).
const MC_ADD_KINDS = [
  { k: 'gen', ico: '📅', t: 'General event', s: 'A reminder, appointment or follow-up', go: d => calAddTo(d) },
  { k: 'bills', ico: '🧾', t: 'Bill', s: 'Goes on the Bills page', go: d => billNew({ due: d }) },
  { k: 'ins', ico: '🛡️', t: 'Insurance or license', s: 'Expires on this day', go: d => rnNew({ expires: d }) },
  { k: 'timeoff', ico: '🏖️', t: 'Time off', s: 'Someone off from this day', go: d => toNew({ from: d, to: d }) },
  { k: 'shop', ico: '🛒', t: 'Purchase request', s: 'Something the shop needs', go: () => purNew() },
  { k: 'equip', ico: '📦', t: 'Part for a machine', s: 'Pick the machine, then the part', go: () => mcPartPick() }
];
function mcAddPick(day) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal mc-pick" role="dialog"><div class="modal-head"><h3>What are you adding?</h3><button class="btn sm" data-x>✕ Close</button></div>
    <div class="modal-body"><div class="muted" style="margin-bottom:10px">📅 ${esc(fmtDay(day, true))}</div>
    <div class="mc-pick-grid">${MC_ADD_KINDS.map((x, i) => `<button class="mc-pick-btn mc-c-${x.k}" data-pi="${i}"><span class="mc-pick-ico">${x.ico}</span><span><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span></button>`).join('')}</div></div></div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  bg.addEventListener('click', e => {
    if (e.target === bg || e.target.closest('[data-x]')) return close();
    const b = e.target.closest('[data-pi]'); if (!b) return;
    close(); MC_ADD_KINDS[+b.dataset.pi].go(day);
  });
  document.body.appendChild(bg);
}
async function mcPartPick() {
  const ms = (typeof eqOpenMachines === 'function' ? eqOpenMachines() : db.equipment || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  if (!ms.length) return toast('No machines on the Equipment page yet.');
  const v = await form('Part for which machine?', [{ name: 'eq', label: 'Machine', type: 'select', options: ms.map(e => [e.id, e.name + (e.serial ? ' · S/N ' + e.serial : '')]) }], { eq: ms[0].id }, { saveLabel: 'Next ›' });
  const e = v && byId(db.equipment, v.eq);
  if (e) eqPartNew(e);
}
