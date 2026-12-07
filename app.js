/* SERVPLUS Office Management CRM
   Plain HTML/CSS/JS. Data lives in this browser's IndexedDB "servplus-office" (store "data", key "db").
   No Social Security numbers are ever stored here (owner's rule, 2026-11-25). */

// ---------- Storage ----------
const DB_NAME = 'servplus-office';
let db = null;
const chan = ('BroadcastChannel' in window) ? new BroadcastChannel('servplus-office') : null;

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 2);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('data')) d.createObjectStore('data'); if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function loadDb() {
  const d = await idb();
  return new Promise(res => {
    const q = d.transaction('data').objectStore('data').get('db');
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => res(null);
  });
}
async function saveDb() {
  db.savedAt = Date.now();
  const d = await idb();
  await new Promise((res, rej) => {
    const t = d.transaction('data', 'readwrite');
    t.objectStore('data').put(db, 'db');
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
  if (chan) chan.postMessage({ savedAt: db.savedAt });
}
if (chan) chan.onmessage = async () => { const d = await loadDb(); if (d) { db = d; migrate(); render(); } };

// ---------- Settings / defaults ----------
const DEFAULT_WORKDAY = [
  'Review Sunday dispatch handoff',
  'Enter previous day’s timesheets',
  'Update company stats',
  'Review urgent emails',
  'Prepare 8 AM meeting info',
  'Review upcoming bills',
  'Follow up on pending purchases',
  'Confirm tomorrow’s priorities'
];
const EQUIP_STATUS = {
  working: { label: 'Working', cls: 'grn' },
  service: { label: 'Service due', cls: 'grn' },
  schedule: { label: 'Schedule repair', cls: 'amb' },
  repair: { label: 'Broken', cls: 'red' },
  shop: { label: 'Being fixed', cls: 'amb' }
};
const PUR_STATUS = {
  pending: { label: 'Pending', cls: 'amb' },
  owner: { label: 'Waiting on owner', cls: 'amb' },
  approved: { label: 'Approved', cls: 'grn' },
  ordered: { label: 'Ordered', cls: '' },
  received: { label: 'Received', cls: 'gry' },
  declined: { label: 'Declined', cls: 'red' }
};
const BACKUP_ROLES = [
  ['coverage', 'Office coverage'],
  ['purchasing', 'Purchase Requests'],
  ['bills', 'Bills'],
  ['coi', 'COI requests'],
  ['urgent', 'Urgent requests']
];

function migrate() {
  db.settings ||= {};
  db.settings.weeklyBudget ??= 500;   // old single budget, no longer used (2026-12-02)
  db.settings.purPct ??= 15; db.settings.equipLow ??= 500; db.settings.equipHigh ??= 700;
  db.settings.workday ||= DEFAULT_WORKDAY.map(t => ({ id: uid(), text: t }));
  db.settings.backups ||= {};
  db.purchases ||= []; db.itemGroups ||= []; db.prices ||= []; db.priceHides ||= [];
  db.approvals ||= [];
  db.bills ||= [];
  db.equipment ||= [];
  db.dispatch ||= [];
  db.timeOff ||= [];
  db.renewals ||= [];
  db.workdayDays ||= {};
  db.receipts ||= [];
  db.docs ||= [];
  db.contacts ||= [];
}

// ---------- Helpers ----------
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function money(n) {
  n = Number(n) || 0;
  const cents = Math.round(n * 100) % 100 !== 0;
  return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
}
function moneyParse(s) { const n = parseFloat(String(s || '').replace(/[$,\s]/g, '')); return isNaN(n) ? null : n; }
// Numbers always show with commas: 200000 → "200,000" (owner 2026-11-30: "200,000 miles… this will get confusing").
// num() for showing, numParse() to save the plain number, and any <input data-num> gets the commas while typing.
function num(n, dec = 2) {
  const s = String(n ?? '').trim(); if (s === '') return '';
  const x = Number(s.replace(/[$,\s]/g, ''));
  return isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: dec }) : s;
}
function numParse(s) { const x = parseFloat(String(s ?? '').replace(/[^0-9.\-]/g, '')); return isNaN(x) ? '' : x; }
function numLive(el) {
  const v = el.value, caret = el.selectionStart ?? v.length;
  const digitsBefore = v.slice(0, caret).replace(/[^0-9.]/g, '').length;
  let clean = v.replace(/[^0-9.]/g, '');
  const dot = clean.indexOf('.');
  if (dot >= 0) clean = clean.slice(0, dot + 1) + clean.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  const [whole, frac] = clean.split('.');
  const out = (whole ? Number(whole).toLocaleString('en-US') : (frac !== undefined ? '0' : '')) + (frac !== undefined ? '.' + frac : '');
  if (out === v) return;
  el.value = out;
  let i = 0, seen = 0;                                   // put the cursor back after the same digit
  while (i < out.length && seen < digitsBefore) { if (/[0-9.]/.test(out[i])) seen++; i++; }
  try { el.setSelectionRange(i, i); } catch { /* not focused */ }
}
document.addEventListener('input', e => { if (e.target.matches?.('input[data-num]')) numLive(e.target); }, true);
function numBoxAttrs(type) { return `type="text" data-num inputmode="${type === 'money' ? 'decimal' : 'numeric'}"`; }
function ymd(d) { d = new Date(d); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function today() { return ymd(new Date()); }
function dayOf(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = dayOf(s); d.setDate(d.getDate() + n); return ymd(d); }
function daysUntil(s) { return Math.round((dayOf(s) - dayOf(today())) / 86400000); }
function fmtDay(s, year) { if (!s) return ''; return dayOf(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) }); }
function fmtWhen(t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
function daysAgo(t) { const n = Math.floor((Date.now() - t) / 86400000); return n <= 0 ? 'Today' : n === 1 ? '1 day' : n + ' days'; }
function byId(list, id) { return list.find(x => x.id === id); }
function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

// Shop week = Friday through Thursday (the $500 weekly budget, bought on Fridays).
function weekStart(s = today()) { const d = dayOf(s); const back = (d.getDay() - 5 + 7) % 7; d.setDate(d.getDate() - back); return ymd(d); }
function weekEnd(s = today()) { return addDays(weekStart(s), 6); }

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- Pop-up windows ----------
const modalRoot = () => document.getElementById('modalRoot');
// ask(title, html, buttons) → value of the button pressed (null = closed)
function ask(title, html, buttons) {
  return new Promise(res => {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal" role="dialog"><div class="modal-head"><h3>${esc(title)}</h3></div>
      <div class="modal-body">${html}</div>
      <div class="modal-foot">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    const done = v => { bg.remove(); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    bg.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) done(buttons[+b.dataset.i].value); });
    document.addEventListener('keydown', key);
    modalRoot().appendChild(bg); window.fillDocPreviews?.(bg);
  });
}
// ONE window per action (owner 2026-12-02: "there should never be 2 pop-up windows to get it sent"): when a fill-in
// window (form) was just saved, its own button WAS the "are you sure?", so the sure() that follows passes by itself.
// It still shows when it has a warning (⚠ over budget, 🔁 ordered again…), for deleting / removing, or with { keep: true }.
let formSavedAt = 0;
// Any new click / key after the save means the person moved on: the next sure() asks again
document.addEventListener('pointerdown', () => { formSavedAt = 0; }, true);
document.addEventListener('keydown', e => { if (e.key !== 'Enter') formSavedAt = 0; }, true);
const SURE_WARN = /⚠|🔁|📊|🛑|🚨|❗/;
async function sure(title, lines, yes = 'Yes, save', o = {}) {
  const fresh = Date.now() - formSavedAt < 8000; formSavedAt = 0;
  const warn = (Array.isArray(lines) ? lines : [lines]).some(l => SURE_WARN.test(String(l || '')));
  if (fresh && !o.keep && !warn && !/^(🗑\s*)?(delete|remove|stop|turn it off|yes, delete)/i.test(yes)) return true;
  const html = Array.isArray(lines) ? `<ul class="ask-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul>` : lines;
  return (await ask(title, html, [{ label: 'Go back', value: false }, { label: yes, cls: 'pri', value: true }])) === true;
}

// form(title, fields, values) → values or null. Fields: { name, label, type, options, required, hint, half, list }
function form(title, fields, values = {}, opts = {}) {
  return new Promise(res => {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    const fieldHtml = f => {
      const v = values[f.name] ?? f.value ?? '';
      let input;
      if (f.type === 'head') return `<div class="fld-head">${f.ico ? `<span>${f.ico}</span>` : ''}${esc(f.label)}</div>`;
      if (f.type === 'radio') input = `<div class="fld-radios">${f.options.map(o => { const [val, lbl] = Array.isArray(o) ? o : [o, o]; return `<label class="fld-radio"><input type="radio" name="${f.name}" value="${esc(val)}" ${String(val) === String(v) ? 'checked' : ''}> ${esc(lbl)}</label>`; }).join('')}</div>`;
      else if (f.type === 'select') input = `<select name="${f.name}">${f.options.map(o => { const [val, lbl] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lbl)}</option>`; }).join('')}</select>`;
      else if (f.type === 'textarea') input = `<textarea name="${f.name}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>${esc(v)}</textarea>`;
      else if (f.type === 'photo') input = `<input type="file" accept="image/*" name="${f.name}"><img class="photo-prev" ${v ? picAttr(v) : 'hidden'}>`;
      else if (f.type === 'check') input = `<label style="text-transform:none;font-weight:400;display:flex;gap:8px;align-items:center"><input type="checkbox" name="${f.name}" style="width:auto" ${v ? 'checked' : ''}> ${esc(f.text || '')}</label>`;
      else if (f.type === 'number' || f.type === 'money') input = `<input name="${f.name}" ${numBoxAttrs(f.type)} value="${esc(num(v))}" autocomplete="off">`;
      else input = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''} ${f.list ? `list="dl_${f.name}"` : ''} autocomplete="off">${f.list ? `<datalist id="dl_${f.name}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
      return `<div class="fld"${f.showIf ? ` data-show-if="${esc(f.showIf[0])}" data-show-val="${esc(f.showIf[1])}"` : ""}><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
    };
    let body = '', i = 0;
    while (i < fields.length) {
      if (fields[i].type === 'photo' && fields[i + 1]?.type === 'photo') { let row = ''; while (fields[i]?.type === 'photo') row += fieldHtml(fields[i++]); body += `<div class="fld-pics">${row}</div>`; }
      else if (fields[i].half && fields[i + 1]?.half) { body += `<div class="fld-2">${fieldHtml(fields[i])}${fieldHtml(fields[i + 1])}</div>`; i += 2; }
      else { body += fieldHtml(fields[i]); i++; }
    }
    bg.innerHTML = `<div class="modal${opts.side ? ' has-side' : ''}" role="dialog"><div class="modal-head"><button class="modal-x" data-x title="Back">‹</button><h3>${esc(title)}</h3>
      ${opts.onDelete ? `<button class="btn red sm" data-del>${esc(opts.delLabel || '🗑 Delete')}</button>` : ''}<button class="modal-x" data-x>✕ Close</button></div>
      ${opts.side ? '<div class="modal-split">' : ''}<form class="modal-body" autocomplete="off">${opts.top || ''}${body}</form>${opts.side ? '<aside class="modal-side"></aside></div>' : ''}
      <div class="modal-foot"><button class="btn" data-x>Cancel</button><button class="btn pri" data-save>💾 ${esc(opts.saveLabel || 'Save')}</button></div></div>`;
    modalRoot().appendChild(bg); window.fillDocPreviews?.(bg);
    const fm = bg.querySelector('form');
    const photos = {};
    let dirty = false;
    fm.addEventListener('input', () => { dirty = true; });
    // Enter in a box = Save (it used to submit the page and reload it, losing what was typed)
    fm.addEventListener('submit', e => { e.preventDefault(); bg.querySelector('[data-save]').click(); });
    // showIf: [field, value] = this box shows only while that radio / box has that value
    const showIfs = () => bg.querySelectorAll('[data-show-if]').forEach(d => { const el = fm.querySelector(`[name="${d.dataset.showIf}"]:checked`) || fm.querySelector(`[name="${d.dataset.showIf}"]:not([type=radio])`); d.hidden = (el ? el.value : '') !== d.dataset.showVal; });
    fm.addEventListener('change', showIfs); showIfs();
    // opts.side = { html(), wire(box, fm) }: a helper panel beside the form (e.g. our mechanics with their numbers)
    if (opts.side) { const box = bg.querySelector(".modal-side"); const draw = () => { box.innerHTML = opts.side.html(); opts.side.wire?.(box, fm, draw); }; draw(); }
    fm.querySelectorAll('input[type=file]').forEach(inp => inp.addEventListener('change', async () => {
      const file = inp.files[0]; if (!file) return;
      photos[inp.name] = await shrinkPhoto(file, fields.find(f => f.name === inp.name)?.max);
      const img = inp.nextElementSibling; img.src = photos[inp.name]; img.hidden = false; dirty = true;
    }));
    const close = v => { bg.remove(); document.removeEventListener('keydown', key); res(v); };
    const tryClose = async () => {
      if (dirty && !(await ask('Leave without saving?', 'What you typed in this window will be lost.', [{ label: 'Stay on this page', value: false }, { label: 'Leave without saving', cls: 'red', value: true }]))) return;
      close(null);
    };
    const key = e => { if (e.key === 'Escape' && modalRoot().lastElementChild === bg) tryClose(); };
    document.addEventListener('keydown', key);
    bg.addEventListener('click', async e => {
      if (e.target.closest('[data-x]')) { e.preventDefault(); tryClose(); }
      else if (e.target.closest('[data-del]')) { e.preventDefault(); if (await opts.onDelete()) close(null); }
      else if (e.target.closest('[data-save]')) {
        e.preventDefault();
        const out = {};
        let bad = null;
        fields.filter(f => f.type !== 'head').forEach(f => {
          const el = fm.elements.namedItem(f.name);
          let v = f.type === 'photo' ? (photos[f.name] ?? values[f.name] ?? '') : f.type === 'check' ? el.checked : el.value.trim();
          if (f.type === 'money') v = v === '' ? '' : moneyParse(v);
          if (f.type === 'number') v = numParse(v);
          if (f.required && (v === '' || v === null)) { bad ||= el; el.classList.add('need'); } else if (el?.classList) el.classList.remove('need');
          out[f.name] = v;
        });
        if (bad) { bad.focus(); toast('Fill in the boxes marked *'); return; }
        if (opts.check) { const msg = opts.check(out); if (msg) { toast(msg); return; } }
        formSavedAt = Date.now(); close(out);
      }
    });
    setTimeout(() => fm.querySelector('input:not([type=file]):not([type=checkbox]),textarea,select')?.focus(), 30);
  });
}
function shrinkPhoto(file, max = 500) {
  return new Promise(res => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = img.width * s; c.height = img.height * s;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.8));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

// ---------- Menu ----------
const PAGES = [
  ['dashboard', '🏠', 'Dashboard'],
  // the four kinds of employee request, in this order, where "Employee Requests" was (owner 2026-12-03: that tab is gone)
  ['purchasing', '🛒', 'Purchase Requests'],
  ['shop', '🔧', 'Equipment'],
  ['vehicles', '🚚', 'Trucks/Cars'],
  ['calendar', '🏖️', 'Time Off'],
  ['bills', '🧾', 'Bills'],
  ['stats', '📊', 'Company Stats'],
  ['insurance', '🛡️', 'Insurance & Licenses'],
  ['resources', '📚', 'Company Resources'],
  ['notebook', '📒', 'Office Notebook'],   // owner 2026-12-06: replaces Dispatch Updates + Company Meetings (notebook.js)
  ['contacts', '👤', 'Contacts'],
  ['vault', '🗄️', 'Vault'],
  ['management', '⚙️', 'Settings']
];
// Pages that live inside another menu item (owner 2026-11-26: Passwords + Employees = one "Vault" section;
// Smart Scan is only in the top bar now). The menu lights up the parent while one of them is open.
const NAV_PARENT = { passwords: 'vault', employees: 'vault' };
function navCount(page) {
  if (page === 'notebook') return typeof NB === 'object' && NB.count ? NB.count() : 0;
  if (page === 'approvals') return pendingApprovals().length;
  if (page === 'purchasing') return db.purchases.filter(p => purShop(p) && p.status === 'pending').length;
  if (page === 'bills') return db.bills.filter(b => !b.paidAt && daysUntil(b.due) <= 7).length;
  if (page === 'shop') return typeof eqNeeds === 'function' ? eqNeeds().reduce((a, n) => a + n.list.length, 0) : 0;
  if (page === 'requests') return (db.staffReqs || []).filter(r => !r.seen).length;
  if (page === 'vehicles') return (db.truckReqs || []).filter(t => t.status !== 'done').length;
  return 0;
}
function drawNav(route) {
  document.getElementById('nav').innerHTML = PAGES.map(([id, ico, name]) => {
    const n = navCount(id);
    return `<a class="nav-item ${route === id || NAV_PARENT[route] === id ? 'on' : ''}" href="#/${id}"><span class="ni">${ico}</span>${name}${n ? `<span class="nav-n">${n}</span>` : ''}</a>`;
  }).join('');
  const b = pendingApprovals().length;
  document.getElementById('bellN').textContent = b || '';
}

// ---------- Numbers ----------
function purTotal(p) { return (Number(p.price) || 0) * (Number(p.qty) || 1); }
// Equipment parts (equipId) are their own thing (owner 2026-12-02: "these are 2 different things"): they live in the
// machine file on the Equipment page, NOT on Purchase Requests. They still count in the weekly shop budget.
function purShop(p) { return !p.equipId; }
// Two budgets (owner 2026-12-02, Option 1; numbers in Management → Budgets because "sometimes it does change"):
//   Purchase Requests = a share (db.settings.purPct, 15%) of what was COLLECTED that Fri–Thu week (read from the
//   ServPlus CRM through stats.js; grows as money comes in). Equipment parts (equipId) = their own $500–$700 a week
//   (db.settings.equipLow / equipHigh).
function purWeekBase(s, keep) {
  const from = weekStart(s), to = weekEnd(s);
  const inWeek = p => p.orderedAt && ymd(p.orderedAt) >= from && ymd(p.orderedAt) <= to;
  const bought = db.purchases.filter(p => keep(p) && ['ordered', 'received'].includes(p.status) && inWeek(p));
  const open = db.purchases.filter(p => keep(p) && ['pending', 'owner', 'approved'].includes(p.status));
  const spent = bought.reduce((a, p) => a + purTotal(p), 0), pending = open.reduce((a, p) => a + purTotal(p), 0);
  return { from, to, bought, open, spent, pending };
}
// What was collected in the budget week (null = not known yet: not online / still loading)
function purCollected(from, to) {
  if (typeof spendEnsure === 'function') spendEnsure();   // kept numbers show at once; fresh ones are fetched (every 2 min at most)
  if (typeof stData === 'undefined' || !stData || typeof stMaster !== 'function') { if (typeof spendEnsure === 'function') spendEnsure(); return null; }
  const a = dayOf(from), b = dayOf(to); b.setDate(b.getDate() + 1);
  try { return stMaster(a, b).collected || 0; } catch { return null; }
}
// Other money out that comes out of the same 15% (owner 2026-12-06: "15% covers purchase requests and jobsite receipts,
// bills, and truck repairs"; payroll is NOT in it): jobsite receipts by their date, bills by the day they were marked paid,
// truck / car work by its day with the cost saved. One week = Friday – Thursday (from / to are YYYY-MM-DD).
function shopOther(from, to) {
  const inW = d => !!d && d >= from && d <= to, n = v => Number(v) || 0;
  const receipts = (db.receipts || []).filter(r => !r.sample && inW(r.date)).reduce((a, r) => a + n(r.amount), 0);
  const bills = (db.bills || []).filter(b => !b.sample && b.paidAt && inW(ymd(b.paidAt))).reduce((a, b) => a + n(b.amount), 0);
  let trucks = 0;
  if (typeof tfWork === 'function') (db.trucks || []).filter(t => !t.sample).forEach(t => { try { tfWork(t).forEach(w => { if (inW(w.day)) trucks += n(w.cost); }); } catch { /* a truck with odd data: skip it */ } });
  return { receipts, bills, trucks, total: receipts + bills + trucks };
}
function shopWeek(s = today()) {
  const w = purWeekBase(s, purShop), o = shopOther(w.from, w.to);
  const pct = Number(db.settings.purPct) || 0, collected = purCollected(w.from, w.to);
  const budget = collected == null ? null : Math.round(collected * pct) / 100;
  return { ...w, other: o, pct, collected, budget, left: budget == null ? null : budget - w.spent - w.pending - o.total };
}
function equipWeek(s = today()) {
  const w = purWeekBase(s, p => !purShop(p));
  // one weekly number (owner 2026-12-06); low = high so every older "target / top" line reads it the same
  const high = Number(db.settings.equipHigh) || Number(db.settings.equipLow) || 0, low = high;
  return { ...w, low, high, budget: high, left: high - w.spent - w.pending, toLow: low - w.spent - w.pending };
}
// "Are you sure?" lines for spending this amount (p = the request, or { equipId } for a new part)
function purBudgetLines(p, amount) {
  if (!(amount > 0)) return [];
  if (!purShop(p)) {
    const w = equipWeek(), used = w.spent + w.pending + (p.id && w.open.includes(p) ? 0 : amount);
    return used > w.high ? [`⚠️ This puts equipment over the ${money(w.high)} weekly budget (${money(used)}).`] : used > w.low ? [`🔧 Equipment this week will be ${money(used)}: past the ${money(w.low)} target, under the ${money(w.high)} top.`] : [];
  }
  const w = shopWeek(); if (w.budget == null) return [];
  const used = w.spent + w.pending + (p.id && w.open.includes(p) ? 0 : amount);
  return used > w.budget ? [`⚠️ This puts this week over the purchase budget (${w.pct}% of ${money(w.collected)} collected = ${money(w.budget)}).`] : [];
}
// How many times this item was ordered in the last 30 days
function repeatCount(item, notId) {
  const k = norm(item); if (!k) return 0;
  const since = Date.now() - 30 * 86400000;
  return db.purchases.filter(p => p.id !== notId && norm(p.item) === k && p.orderedAt && p.orderedAt >= since).length;
}
function pendingApprovals() { return db.approvals.filter(a => a.status === 'pending' || (a.status === 'later' && a.laterDate && a.laterDate <= today())); }
function billState(b) {
  if (b.paidAt) return { label: 'Paid ' + fmtWhen(b.paidAt), cls: 'gry' };
  const d = daysUntil(b.due);
  if (d < 0) return { label: (-d) + (d === -1 ? ' day' : ' days') + ' late', cls: 'red' };
  if (d === 0) return { label: 'Due today', cls: 'red' };
  if (d <= 7) return { label: fmtDay(b.due), cls: 'amb' };
  return { label: fmtDay(b.due), cls: 'gry' };
}

// ---------- Router ----------
const views = {};
function route() { return (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'dashboard'; }
function render() {
  if (!db) return;
  // The Calendar page was removed 2026-12-05 (the master calendar is on the Dashboard); old links land there
  if (route() === 'workday') { history.replaceState(null, '', '#/dashboard'); }
  const r = route();
  if (typeof apMoreSweep === 'function') apMoreSweep();
  const v = views[r] || views.soon;
  drawNav(r);
  const now = new Date();
  const h = now.getHours();
  document.getElementById('helloBig').textContent = h < 12 ? 'Good morning!' : h < 17 ? 'Good afternoon!' : 'Good evening!';
  document.getElementById('helloSub').textContent = 'Office Manager Dashboard • ' + now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  document.getElementById('main').innerHTML = (db.purchases.concat(db.bills, db.equipment).some(x => x.sample) && r === 'dashboard'
    ? `<div class="sample-bar">🧪 This is practice data so you can see how it works. <button class="btn sm" data-action="clearSamples">Remove practice data</button></div>` : '') + v.html(r);
  v.after?.();
  if (document.getElementById('apFile')) apDraw();   // the Owner Approvals window stays up to date over the page
  if (apWin?.bg.isConnected) apWin.redraw();
  document.body.classList.remove('menu-open');
}
window.addEventListener('hashchange', render);

function cardHead(ico, title, extra = '', link = '') {
  return `<div class="card-head"><span class="card-ico">${ico}</span><h2>${title}</h2>${extra}${link ? `<a class="view-all" href="${link}">View all →</a>` : ''}</div>`;
}

// ---------- Dashboard ----------
views.dashboard = {
  html() {
    return `<div class="grid g-top">${moneyCard()}${equipMoneyCard()}${approvalsCard()}</div>`;   // owner 2026-12-06: 🛒 purchases + 🔧 equipment parts money boxes; Purchase Request Queue, Bills and "How much can we spend" taken off
  }
};
// 💵 Two money boxes on the Dashboard (owner 2026-12-06: "an exact replica for the equipment parts budget… separate them"),
// both from the Budgets setting, Friday – Thursday. Spent = bought this week + still waiting (pending / owner / approved).
// 💵 Spending: Collected · Spent (purchase requests + jobsite receipts + bills paid + truck repairs, NOT payroll) · Can still spend (purPct % of collected). 🔧 Equipment parts: Budget · Spent · Can still spend (up to equipHigh).
const mnBox = (lbl, v, cls = '') => `<div class="bud-box ${cls}"><div class="lbl">${lbl}</div><div class="num">${v}</div></div>`;
const mnM = n => money(Math.round(Math.abs(n)));
const mnWeek = w => `<span class="week-lbl">📅 Fri, ${fmtDay(w.from)} – Thu, ${fmtDay(w.to)}</span>`;
const mnLeftBox = left => left == null ? mnBox('Can still spend', '—') : left < 0 ? mnBox('Over by', mnM(left), 'b-over') : mnBox('Can still spend', mnM(left), 'b-left');
function moneyCard() {
  const s = shopWeek(), known = s.budget != null, o = s.other, spent = s.spent + s.pending + o.total, left = known ? s.left : null;
  const parts = [`🛒 Purchases ${mnM(s.spent)}${s.pending ? ` + ${mnM(s.pending)} waiting` : ''}`, `🧾 Receipts ${mnM(o.receipts)}`, `📄 Bills paid ${mnM(o.bills)}`, `🚚 Truck repairs ${mnM(o.trucks)}`].join(' · ');
  return `<div class="card mn-card" data-lay="This week’s spending">${cardHead('💵', 'This week’s spending', mnWeek(s))}
    <div class="bud-boxes mn-boxes">${mnBox('Collected', known ? mnM(s.collected) : '—')}${mnBox('Spent', mnM(spent), 'b-pen')}${mnLeftBox(left)}</div>
    <div class="small muted" style="margin-top:8px">${known ? `Budget = ${s.pct}% of what was collected = <b>${mnM(s.budget)}</b>`
      : (window.officeCloud ? '⏳ Loading this week’s collected money from ServPlus Dispatch…' : 'Collected shows once you’re signed in online (it reads ServPlus Dispatch).')}<br>${parts}</div></div>`;
}
function equipMoneyCard() {
  const e = equipWeek(), spent = e.spent + e.pending, left = e.high - spent;
  return `<div class="card mn-card" data-lay="This week’s equipment parts">${cardHead('🔧', 'This week’s equipment parts', mnWeek(e))}
    <div class="bud-boxes mn-boxes">${mnBox('Budget', e.low !== e.high ? `${mnM(e.low)} – ${mnM(e.high)}` : mnM(e.high))}${mnBox('Spent', mnM(spent), 'b-pen')}${mnLeftBox(left)}</div>
    <div class="small muted" style="margin-top:8px">Budget ${mnM(e.high)} a week · bought ${mnM(e.spent)} · waiting ${mnM(e.pending)}</div></div>`;
}
function budgetCard() {
  const w = shopWeek();
  const head = cardHead('🛒', 'This week’s purchase budget', `<span class="week-lbl">📅 Fri, ${fmtDay(w.from)} – Thu, ${fmtDay(w.to)}</span>`);
  const used = w.spent + w.pending;
  if (w.budget == null) return `<div class="card">${head}
    <div class="bud-boxes"><div class="bud-box"><div class="lbl">Budget</div><div class="num">${w.pct}% of collected</div></div>
      <div class="bud-box b-buy"><div class="lbl">Purchased</div><div class="num">${money(w.spent)}</div></div>
      <div class="bud-box b-pen"><div class="lbl">Pending</div><div class="num">${money(w.pending)}</div></div></div>
    <div class="small muted" style="margin-top:8px">${window.officeCloud ? '⏳ Loading this week’s collected money from the ServPlus CRM…' : 'The budget shows once you’re signed in online (it reads what was collected in the ServPlus CRM).'}</div></div>`;
  const over = w.left < 0;
  const total = Math.max(w.budget, used) || 1;
  const pct = n => w.budget ? Math.round(n / w.budget * 100) : 0;
  const seg = (n, cls, txt) => n > 0 ? `<div class="${cls}" style="width:${n / total * 100}%" title="${esc(txt)}">${esc(txt)}</div>` : '';
  return `<div class="card">${head}
    <div class="bud-boxes">
      <div class="bud-box"><div class="lbl">Collected this week</div><div class="num">${money(Math.round(w.collected))}</div></div>
      <div class="bud-box b-buy"><div class="lbl">Budget (${w.pct}%)</div><div class="num">${money(Math.floor(w.budget))}</div></div>
      <div class="bud-box b-pen"><div class="lbl">Bought + pending</div><div class="num">${money(used)}</div></div>
      <div class="bud-box ${over ? 'b-over' : 'b-left'}"><div class="lbl">${over ? 'Over budget' : 'Left'}</div><div class="num">${money(over ? Math.ceil(-w.left) : Math.floor(w.left))}</div></div>
    </div>
    <div class="bud-bar">${seg(w.spent, 'bb-buy', `${money(w.spent)} bought (${pct(w.spent)}%)`)}${seg(w.pending, 'bb-pen', `${money(w.pending)} pending (${pct(w.pending)}%)`)}${over ? '' : seg(w.left, 'bb-left', `${money(Math.floor(w.left))} left (${pct(w.left)}%)`)}</div>
    ${over ? `<div class="alert red" style="margin:10px 0 0">Buying everything pending puts this week ${money(Math.ceil(-w.left))} over the budget (${w.pct}% of ${money(Math.round(w.collected))} collected).</div>`
      : ''}
    ${typeof spendBudgetLine === 'function' ? spendBudgetLine(w.pending) : ''}
  </div>`;
}
// Equipment page: parts only, $500 target / $700 top a week
function equipBudgetCard() {
  const w = equipWeek(), used = w.spent + w.pending, top = Math.max(w.high, used) || 1;
  const cls = used > w.high ? 'red' : used > w.high * 0.8 ? 'amb' : 'grn';   // one weekly number (owner 2026-12-06): amber past 80%
  const msg = used > w.high ? `🛑 ${money(used - w.high)} over the ${money(w.high)} budget this week.` : `${money(w.high - used)} left of the ${money(w.high)} budget this week.`;
  return `<div class="card eqb-card" data-lay-first="1">${cardHead('🔧', 'This week’s equipment budget', `<span class="week-lbl">${money(w.high)} · Fri, ${fmtDay(w.from)} – Thu, ${fmtDay(w.to)}</span>`)}
    <div class="eqb-bar"><div class="eqb-fill ${cls}" style="width:${Math.min(100, used / top * 100)}%"></div></div>
    <div class="eqb-under"><span>${money(w.spent)} bought + ${money(w.pending)} pending = <b>${money(used)}</b></span><span>${money(w.high)} a week</span></div>
    <div class="alert ${cls}" style="margin:10px 0 0">${msg}</div></div>`;
}
function approvalsCard() {
  const list = pendingApprovals();
  return `<div class="card">${cardHead('🛡️', 'Owner Approval', (list.length ? `<span class="pill amb">${list.length} pending</span>` : '') + '<button class="view-all" data-action="apAll">View all →</button>')}
    <div class="rows ap-tiles">${list.slice().sort((x, y) => y.askedAt - x.askedAt).slice(0, 4).map(apTile).join('') || '<div class="empty">Nothing waiting on the owner.</div>'}</div>
    <button class="btn sm" style="margin-top:8px" data-action="apNew">+ Ask the owner</button></div>`;
}
function workdayToday() {
  const d = db.workdayDays[today()] ||= { checked: {}, extra: [] };
  const items = db.settings.workday.concat(d.extra);
  return { d, items, done: items.filter(i => d.checked[i.id]).length };
}
function workdayList(items, d) {
  return items.map(i => `<label class="wd-item ${d.checked[i.id] ? 'done' : ''}"><input type="checkbox" data-wd="${i.id}" ${d.checked[i.id] ? 'checked' : ''}><span>${esc(i.text)}</span></label>`).join('');
}
function workdayCard() {
  const { d, items, done } = workdayToday();
  return `<div class="card">${cardHead('☑️', 'My Workday', `<span class="pill grn" style="margin-left:auto">${done} of ${items.length}</span>`)}
    <div>${workdayList(items, d)}</div>
    <a class="btn wide" style="display:block;text-align:center;margin-top:10px;text-decoration:none;background:var(--brand-soft);border-color:var(--brand-soft);color:var(--brand-dark)" href="#/workday">Open Calendar →</a></div>`;
}
function purRow(p, full) {
  const st = PUR_STATUS[p.status];
  const rep = repeatCount(p.item, p.id);
  return `<tr class="click" data-action="purOpen" data-id="${p.id}">
    <td><b>${esc(p.item)}</b>${p.qty > 1 ? ` <span class="muted">× ${p.qty}</span>` : ''}${rep >= 2 ? `<div class="small" style="color:var(--warn)">🔁 Ordered ${rep}× in 30 days</div>` : ''}${p.equipId && typeof eqPurNote === 'function' ? eqPurNote(p) : full && p.equipment ? `<div class="small muted">For: ${esc(p.equipment)}</div>` : ''}</td>
    <td class="ph-hide">${esc(p.supplier || '')}</td>
    <td class="ph-hide">${esc(p.partNo || '')}</td>
    <td class="ph-hide">${p.photo ? `<img class="thumb" ${picAttr(p.photo)}>` : '<span class="thumb">📦</span>'}</td>
    <td>${money(purTotal(p))}</td>
    <td><span class="pill ${st.cls}">${st.label}</span></td>
    ${full ? `<td class="ph-hide small muted">${esc(p.by || '')} · ${fmtWhen(p.at)}</td>` : ''}</tr>`;
}
function queueCard() {
  const list = db.purchases.filter(p => purShop(p) && !['received', 'declined'].includes(p.status)).sort((a, b) => b.at - a.at);
  return `<div class="card">${cardHead('📋', 'Purchase Request Queue', `<span class="pill grn" style="margin-left:auto">${list.length} requests</span>`, '#/purchasing')}
    ${list.length ? `<table class="tbl"><tr><th>Request</th><th class="ph-hide">Supplier</th><th class="ph-hide">Part number</th><th class="ph-hide">Photo</th><th>Price</th><th>Status</th></tr>
    ${list.slice(0, 5).map(p => purRow(p)).join('')}</table>` : '<div class="empty">No open requests.</div>'}
    <button class="btn sm pri" style="margin-top:10px" data-action="purNew">+ New purchase request</button></div>`;
}
function billsCard() {
  const open = db.bills.filter(b => !b.paidAt).sort((a, b) => a.due.localeCompare(b.due));
  const soon = open.filter(b => daysUntil(b.due) <= 7).length;
  return `<div class="card">${cardHead('🧾', 'Bills', soon ? `<span class="pill amb">${soon} due soon</span>` : '', '#/bills')}
    <table class="tbl"><tr><th>Bill / vendor</th><th>Amount</th><th>Due</th></tr>
    ${open.slice(0, 4).map(b => { const s = billState(b); return `<tr class="click" data-action="billOpen" data-id="${b.id}"><td><b>${esc(b.vendor)}</b><div class="small muted">${esc(b.what || '')}</div></td><td>${money(b.amount)}</td><td><span class="pill ${s.cls}">${s.label}</span></td></tr>`; }).join('') || '<tr><td colspan="3" class="empty">No unpaid bills.</td></tr>'}</table></div>`;
}
function shopCard() {
  const list = db.equipment.filter(e => typeof eqIsOpen === 'function' ? eqIsOpen(e) : e.status === 'repair').sort((a, b) => (a.brokeAt || '').localeCompare(b.brokeAt || ''));
  const needs = typeof eqNeeds === 'function' ? eqNeeds() : [];
  return `<div class="card">${cardHead('🔧', 'Equipment', list.length ? `<span class="pill red">${list.length} broken</span>` : '', '#/shop')}
    ${needs.length ? `<div class="alert amb" style="margin:0 0 8px">⚠ ${needs.map(n => esc(n.txt)).join(' · ')}</div>` : ''}
    <div class="rows">${list.slice(0, 3).map(e => { const ready = typeof eqReady === 'function' && eqReady(db, e);
      return `<div class="row click" data-action="eqOpen" data-id="${e.id}">
      ${e.photo ? `<img class="thumb thumb-lg" ${picAttr(e.photo)}>` : '<span class="thumb thumb-lg">🛠️</span>'}
      <div class="row-main"><div class="row-t">${esc(e.name)}</div><div class="row-s">${esc(e.note || '')}</div>
      <span class="pill ${ready ? 'grn' : 'red'}">${ready ? 'Parts here · ready to fix' : 'Broken'}</span></div><span class="muted">›</span></div>`; }).join('') || '<div class="empty">All equipment working.</div>'}</div></div>`;
}
function dispatchCard() {
  const d = db.dispatch.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  return `<div class="card">${cardHead('🌙', 'Dispatch Updates', d && !d.handedOff ? '<span class="pill amb">Sunday handoff</span>' : '', '#/dispatch')}
    ${d ? `<div style="font-weight:700;margin-bottom:6px">📅 ${dayOf(d.date).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} – After Hours Dispatch</div>
    <ul style="margin:0;padding-left:18px;line-height:1.5">${d.lines.slice(0, 4).map(l => `<li class="small">${l.time ? `<b>${esc(l.time)}</b> – ` : ''}${esc(l.text)}</li>`).join('')}</ul>
    <div style="display:flex;align-items:center;margin-top:10px;gap:8px"><span class="small muted">Handoff to dispatch:</span>
    ${d.handedOff ? '<span class="pill grn">✓ Handed off</span>' : `<button class="btn sm ok" data-action="dpHandoff" data-id="${d.id}">Mark handed off</button>`}</div>`
    : '<div class="empty">No after-hours notes yet.</div>'}
    <button class="btn sm" style="margin-top:8px" data-action="dpNew">+ Add after-hours call</button></div>`;
}
function coverageCard() {
  const mine = db.timeOff.filter(t => t.to >= today()).sort((a, b) => a.from.localeCompare(b.from))[0];
  const b = db.settings.backups;
  return `<div class="card">${cardHead('🏖️', 'Coverage & Time Off', mine ? '<span class="pill amb">Upcoming</span>' : '', '#/calendar')}
    ${mine ? `<div class="row"><span style="font-size:22px">✈️</span><div class="row-main"><div class="row-t">${esc(mine.who || 'My time off')}</div><div class="row-s">${fmtDay(mine.from)} – ${fmtDay(mine.to, true)}</div></div></div>` : '<div class="small muted">No time off planned.</div>'}
    <div style="font-weight:700;margin:10px 0 4px">Assigned backups</div>
    ${BACKUP_ROLES.map(([k, l]) => `<div class="small" style="display:flex;gap:6px;padding:2px 0"><span class="muted" style="min-width:110px">${l}:</span><b>${esc(b[k] || '—')}</b></div>`).join('')}</div>`;
}

// ---------- My Workday ----------
views.workday = {
  html() {
    // The My Workday checklist was removed (owner 2026-12-05); her own to-dos are in My Day on the Dashboard
    return `<div class="page-head"><h1>📅 Calendar</h1></div>`;
  }
};
function carryOver() {
  const out = [];
  for (let i = 1; i <= 7; i++) {
    const day = addDays(today(), -i), d = db.workdayDays[day];
    if (!d) continue;
    d.extra.filter(x => !d.checked[x.id]).forEach(x => out.push(`<div class="row"><div class="row-main"><div class="row-t">${esc(x.text)}</div><div class="row-s">From ${fmtDay(day)}</div></div><button class="btn sm" data-action="wdMove" data-day="${day}" data-id="${x.id}">Move to today</button></div>`));
  }
  return out.join('');
}

// ---------- Purchasing ----------
// Purchasing = 4 columns like the Equipment board (owner 2026-12-02, Option 1):
// Requested → Approved → Waiting on order (skipped when bought at the store) → Done (last 30 days)
let purTab = 'received', purHistOpen = false;
const PUR_DONE_DAYS = 30;
function purCol(p) {
  if (['pending', 'owner'].includes(p.status)) return 'req';
  if (p.status === 'approved') return p.pickup ? 'wait' : 'ok';   // approved for pick up = waiting on the guy to go get it (owner 2026-12-02)
  if (p.status === 'ordered') return 'wait';
  if (p.status === 'received' && (p.receivedAt || p.orderedAt || p.at) >= Date.now() - PUR_DONE_DAYS * 86400000) return 'done';
  return '';
}
function purTile(p, col) {
  const rep = repeatCount(p.item, p.id), cost = purTotal(p);
  const badge = {
    req: p.status === 'owner' ? ['amb', '👤 Owner', 'waiting ' + daysAgo(p.askedOwnerAt || p.at)] : ['amb', '📝 Requested', daysAgo(p.at)],
    ok: ['blu', '✓ Approved', p.approvedAt ? fmtWhen(p.approvedAt) : ''],
    wait: p.status === 'approved' && p.pickup ? ['pick', '🚚 Pick up', p.pickup.store || ''] : p.problem ? ['red', '⚠ Problem', p.problem === 'damaged' ? 'damaged' : 'wrong part'] : (() => { const late = p.eta && p.eta < today(); return [late ? 'red' : 'blu', late ? '⏰ Late' : '🚚 Ordered', p.eta ? 'coming ' + fmtDay(p.eta) : 'no date yet']; })(),
    done: ['grn', p.store ? '🏪 Store' : '📦 Arrived', fmtWhen(p.receivedAt || p.orderedAt || p.at)]
  }[col];
  const pic = p.photo ? `<img class="eqk-pic" draggable="false" ${picAttr(p.photo)}>` : `<div class="eqk-pic eqk-ico">${p.equipId ? '🔧' : '📦'}</div>`;
  const line = (l, v) => v ? `<div class="eqk-line"><b>${l}:</b> ${v}</div>` : '';
  const stage = {
    req: p.status === 'owner' ? ['amb', '👤', 'Waiting on the owner', 'Sent for the owner to approve'] : ['amb', '📝', 'Needs a yes or no', 'Approve, decline or send to the owner'],
    ok: ['blu', '🛒', 'Go buy it or order it', 'Bought at the store = Done · ordered = Waiting'],
    wait: p.status === 'approved' && p.pickup ? ['pick', '🚚', 'Waiting for pick up' + (p.pickup.store ? ' · ' + esc(p.pickup.store) : ''), p.pickup.who ? esc(p.pickup.who) + ' goes to get it' : 'A guy goes to get it · then mark it done'] : p.problem ? ['red', '⚠', p.problem === 'damaged' ? 'Came damaged' : 'Wrong part', 'Order a new one'] : ['blu', '🚚', p.eta ? 'Coming ' + fmtDay(p.eta, true) : 'Ordered · no date yet', p.tracking ? 'Tracking ' + esc(p.tracking) : 'Mark it received when it comes'],
    done: null
  }[col];
  return `<div class="eqk pur-tile click" draggable="true" data-pur-drag="${p.id}" data-action="purOpen" data-id="${p.id}">
    <div class="eqk-top">${pic}<div class="eqk-main"><div class="eqk-name">${esc(p.item)}${Number(p.qty) > 1 ? ` <span class="pur-qty">× ${num(p.qty)}</span>` : ''}</div><div class="eqk-sn">${esc(p.supplier || 'No supplier yet')}${p.partNo ? ' · #' + esc(p.partNo) : ''}</div></div>
      <div class="eqk-badge ${badge[0] === 'blu' ? 'pur-blu' : badge[0]}"><b>${badge[1]}</b>${badge[2] ? `<span>${esc(badge[2])}</span>` : ''}</div></div>
    ${line('Price', cost ? money(cost) + (Number(p.qty) > 1 && p.price ? ` <span class="muted">(${money(p.price)} each)</span>` : '') : '<span class="muted">not set</span>')}
    ${p.equipId && typeof eqPurNote === 'function' ? eqPurNote(p) : line('For', esc(p.equipment || ''))}
    ${line('Asked by', esc(p.by || '—') + ' · ' + fmtWhen(p.at))}
    ${col === 'done' ? line(p.store ? 'Bought' : 'Received', fmtWhen(p.receivedAt || p.orderedAt || p.at) + (p.receivedBy ? ' · ' + esc(p.receivedBy) : '')) : ''}
    ${rep >= 2 ? `<div class="eqk-line" style="color:var(--warn)">🔁 Ordered ${rep}× in 30 days</div>` : ''}
    ${stage ? `<div class="eqk-stage ${stage[0]}"><span class="eqk-si">${stage[1]}</span><div><b>${stage[2]}</b><span>${stage[3]}</span></div><span class="eqk-ar">›</span></div>` : ''}
    <button class="eqk-btn${col === 'done' ? ' pur-btn-done' : ''}">📄 View request</button></div>`;
}
views.purchasing = {
  html() {
    const w = shopWeek();
    const cols = { req: [], ok: [], wait: [], done: [] };
    db.purchases.filter(purShop).forEach(p => { const c = purCol(p); if (c) cols[c].push(p); });
    cols.req.sort((a, b) => a.at - b.at); cols.ok.sort((a, b) => (a.approvedAt || a.at) - (b.approvedAt || b.at));
    cols.wait.sort((a, b) => (b.problem ? 1 : 0) - (a.problem ? 1 : 0) || (a.eta || '9').localeCompare(b.eta || '9'));
    cols.done.sort((a, b) => (b.receivedAt || b.orderedAt || 0) - (a.receivedAt || a.orderedAt || 0));
    const col = (k, ico, name, cls, empty) => `<div class="card eq-col" data-pur-col="${k}">${cardHead(ico, name, `<span class="pill ${cls}">${cols[k].length}</span>`)}
      ${cols[k].map(p => purTile(p, k)).join('') || `<div class="empty">${empty}</div>`}</div>`;
    const tabs = [['received', 'Received'], ['declined', 'Declined'], ['all', 'All']];
    const list = db.purchases.filter(purShop).filter({ received: p => p.status === 'received', declined: p => p.status === 'declined', all: () => true }[purTab]).sort((a, b) => b.at - a.at);
    return `<div class="page-head"><h1>🛒 Purchase Requests</h1><span style="flex:1"></span><button class="btn pri" data-action="purNew">+ New purchase request</button></div>
      ${budgetCard()}
      <div class="eq-cols" style="margin-top:16px">${col('req', '📝', 'Requested', 'amb', 'No new requests.')}${col('ok', '✅', 'Approved', 'blu', 'Nothing approved and waiting to be bought.')}${col('wait', '🚚', 'Waiting on order', 'blu', 'Nothing ordered and on the way.')}${col('done', '🟢', `Done (last ${PUR_DONE_DAYS} days)`, 'grn', 'Nothing bought lately.')}</div>
      <div class="card" style="margin-top:16px">${cardHead('🔁', 'Ordered again and again (last 30 days)')}${repeatsHtml()}</div>
      <details class="card pur-hist" style="margin-top:16px"${purHistOpen ? ' open' : ''} ontoggle="purHistOpen = this.open"><summary>🗂 Every request (history)</summary>
      <div class="tabs" style="margin-top:10px">${tabs.map(([k, l]) => `<button class="tab ${purTab === k ? 'on' : ''}" data-action="purTab" data-k="${k}">${l}</button>`).join('')}</div>
      ${list.length ? `<table class="tbl"><tr><th>Request</th><th class="ph-hide">Supplier</th><th class="ph-hide">Part number</th><th class="ph-hide">Photo</th><th>Price</th><th>Status</th><th class="ph-hide">Asked by</th></tr>${list.map(p => purRow(p, true)).join('')}</table>` : '<div class="empty">Nothing here.</div>'}</details>
      <div class="small muted" style="margin-top:8px">Budget week: ${fmtDay(w.from)} (Fri) – ${fmtDay(w.to)} (Thu). Purchases count in the week they were ordered or bought.</div>`;
  }
};
function repeatsHtml() {
  const since = Date.now() - 30 * 86400000, m = new Map();
  db.purchases.filter(p => purShop(p) && p.orderedAt && p.orderedAt >= since).forEach(p => {
    const k = norm(p.item); const r = m.get(k) || { item: p.item, n: 0, qty: 0, spent: 0 };
    r.n++; r.qty += Number(p.qty) || 1; r.spent += purTotal(p); m.set(k, r);
  });
  const rows = [...m.values()].filter(r => r.n >= 2).sort((a, b) => b.n - a.n);
  return rows.length ? `<table class="tbl"><tr><th>Item</th><th>Times ordered</th><th>Qty bought</th><th>Spent</th></tr>${rows.map(r => `<tr><td><b>${esc(r.item)}</b></td><td>${r.n}</td><td>${r.qty}</td><td>${money(r.spent)}</td></tr>`).join('')}</table>
    <div class="alert amb" style="margin:10px 0 0">Check what's already in the shop before ordering these again.</div>` : '<div class="empty">No repeat orders.</div>';
}
function purFields() {
  return [
    { name: 'item', label: 'What is needed', required: true, list: [...new Set(db.purchases.map(p => p.item))] },
    { name: 'price', label: 'Price each', type: 'money', half: true },
    { name: 'qty', label: 'How many', type: 'number', value: 1, half: true },
    { name: 'supplier', label: 'Supplier', half: true, list: [...new Set(db.purchases.map(p => p.supplier).filter(Boolean))] },
    { name: 'partNo', label: 'Part number', half: true },
    { name: 'link', label: 'Website link', hint: 'Paste the page where it can be bought.' },
    { name: 'equipment', label: 'For which equipment', list: db.equipment.map(e => e.name), hint: 'Optional, just a note. A part to fix a broken machine is asked for in that machine’s file on the Equipment page.' },
    { name: 'by', label: 'Asked by', list: ['Shop', 'Office Manager', 'Owner'] },
    { name: 'note', label: 'Notes', type: 'textarea' },
    { name: 'photo', label: 'Picture', type: 'photo' }
  ];
}
async function purNew(pre) {
  const v = await form('New purchase request', purFields(), { by: 'Shop', qty: 1, ...(pre && !pre.nodeType ? pre : {}) });
  if (!v) return;
  v.qty = Number(v.qty) || 1;
  const rep = repeatCount(v.item);
  const w = shopWeek();
  const lines = [`<b>${esc(v.item)}</b>${v.qty > 1 ? ' × ' + v.qty : ''} · ${money((v.price || 0) * v.qty)}`];
  if (rep) lines.push(`🔁 <b>Ordered ${rep} time${rep > 1 ? 's' : ''} in the last 30 days.</b> Check the shop before ordering more.`);
  lines.push(...purBudgetLines({}, (v.price || 0) * v.qty));
  if (typeof spendWarnLines === 'function') lines.push(...spendWarnLines((v.price || 0) * v.qty));
  if (!(await sure('Add this purchase request?', lines))) return;
  db.purchases.push({ id: uid(), ...v, status: 'pending', at: Date.now() });
  await saveDb(); render(); toast('✓ Request added');
}
// Approving needs a price (owner 2026-12-02: "if you drag it or move it you need to have a price on it… or an
// estimated price"). No price yet = this ONE window asks for it; its button approves.
function purNeedsPrice(p) { return !(Number(p.price) > 0); }
async function purPriceAsk(p, label = 'Save · approve') {
  return form('Approve · ' + p.item, [
    { name: 'price', label: 'Price each (an estimate is OK)', type: 'money', required: true, half: true },
    { name: 'qty', label: 'How many', type: 'number', half: true }
  ], { price: '', qty: p.qty || 1 }, { saveLabel: label, top: '<div class="alert amb" style="margin:0 0 10px">💲 This request has no price yet. Put the price, or about what it costs, to approve it.</div>', check: v => Number(v.price) > 0 ? '' : 'Put a price above $0' });
}
async function purOpen(id, pick) {   // pick = do that action straight away (the machine file's part buttons)
  const p = byId(db.purchases, id); if (!p) return;
  // A part for a machine opens the whole machine file, right where you are (owner 2026-12-01: "the file is the file")
  if (!pick && p.equipId && typeof eqOpen === 'function' && byId(db.equipment, p.equipId)) return eqOpen(p.equipId, p.id);
  const st = PUR_STATUS[p.status];
  const rep = repeatCount(p.item, p.id);
  const btns = [];   // ✏️ Edit is gone: the request box is typed into right in the window (owner 2026-12-02); 'edit' still works as a pick
  if (p.status === 'pending') btns.push({ label: 'Send to owner', value: 'owner' }, { label: '✗ Decline', cls: 'red', value: 'decline' }, { label: '✓ Approve', cls: 'ok', value: 'approve' });
  if (p.status === 'approved') btns.push({ label: p.pickup ? '🚚 Pick-up: ' + (p.pickup.store || 'details') : '🚚 Approved for pick up', cls: 'pick', value: 'pickup' }, { label: '🏪 Bought it at the store', cls: 'ok', value: 'store' }, { label: '🛒 Ordered it', cls: 'pri', value: 'order' });
  if (p.status === 'ordered' && p.problem) btns.push({ label: '🛒 Ordered a new one', cls: 'pri', value: 'order' });
  else if (p.status === 'ordered') btns.push({ label: '📦 Mark received', cls: 'pri', value: 'receive' });
  const got = pick || await purFileWin(p, btns, st, rep);
  const side = got && typeof got === 'object' ? got.v : null, a = side ? got.a : got;   // side = what the side panel already asked (Approve / Send to owner)
  if (!a) return;
  if (a === 'edit') {
    const v = await form('Edit purchase request', purFields(), p, { onDelete: async () => { if (await sure('Delete this request?', [esc(p.item)], 'Delete')) { db.purchases = db.purchases.filter(x => x !== p); await saveDb(); render(); return true; } } });
    if (!v) return;
    if (!(await sure('Save these changes?', [esc(v.item)]))) return;
    Object.assign(p, v, { qty: Number(v.qty) || 1 }); await saveDb(); render(); toast('✓ Saved');
    return;
  }
  if (a === 'receive' && p.equipId && typeof eqArrived === 'function') return eqArrived(p, 'Office');
  let when = null;
  if (a === 'order') {
    when = await form('Ordered · ' + p.item, [
      { name: 'eta', label: 'Expected delivery date', type: 'date', hint: 'Leave it empty if you don’t know yet. The part shows as “no date yet” until it’s filled in.' },
      { name: 'price', label: 'Price each', type: 'money', half: true },
      { name: 'supplier', label: 'Supplier', half: true, list: [...new Set(db.purchases.map(x => x.supplier).filter(Boolean))] },
      { name: 'tracking', label: 'Tracking number', hint: 'Optional. The shop can tap it on the QR page to track the package.' },
      { name: 'link', label: 'Website / order link' }
    ], { eta: p.problem ? '' : p.eta || '', price: p.price, supplier: p.supplier || '', tracking: p.problem ? '' : p.tracking || '', link: p.link || '' }, { saveLabel: 'Save · it’s ordered' });
    if (!when) return;
  }
  // Bought at the store (owner 2026-12-02): skips Waiting on order, straight to Done; counts in this week's budget
  if (a === 'store') {
    when = await form('Bought at the store · ' + p.item, [
      { name: 'price', label: 'Price each', type: 'money', half: true },
      { name: 'supplier', label: 'Store', half: true, list: [...new Set(db.purchases.map(x => x.supplier).filter(Boolean))] },
      { name: 'boughtBy', label: 'Bought by', list: ['Office Manager', 'Shop', 'Owner'] }
    ], { price: p.price, supplier: p.supplier || '', boughtBy: 'Office Manager' }, { saveLabel: 'Save · bought it' });
    if (!when) return;
  }
  if (a === 'approve' && side && side.price) when = { ...side };
  else if (a === 'approve' && purNeedsPrice(p)) { when = await purPriceAsk(p); if (!when) return; when.qty = Number(when.qty) || Number(p.qty) || 1; }
  if (a === 'pickup' && side) return purSetPickup(p, side);
  if (a === 'owner' && side) return apSave(side, { purchaseId: p.id });
  if (a === 'owner') return apNew({ title: p.item + (p.qty > 1 ? ' × ' + p.qty : ''), kind: 'Purchase', detail: [p.partNo ? 'Part # ' + p.partNo : '', p.equipment].filter(Boolean).join(' · '), amount: purTotal(p), supplier: p.supplier || '', link: p.link || '', purchaseId: p.id });
  const words = { approve: ['Approve this purchase?', 'Approve'], decline: ['Decline this purchase?', 'Decline'], order: ['Mark it as ordered?', 'Yes, ordered'], receive: ['Mark it as received?', 'Yes, received'], store: ['Bought it at the store?', 'Yes, it’s done'] }[a];
  const extra = a === 'order' || a === 'store' || a === 'approve' ? purBudgetLines(p, when && when.price !== '' ? when.price * (Number(when.qty || p.qty) || 1) : purTotal(p)) : [];
  if (purShop(p) && (a === 'approve' || a === 'order' || a === 'store') && typeof spendWarnLines === 'function') extra.push(...spendWarnLines(purTotal(p), p.status === 'pending' ? p.id : null));
  const whenLine = !when || a === 'approve' ? [] : a === 'store' ? [`🏪 ${esc(when.supplier || 'Store')}${when.boughtBy ? ' · bought by ' + esc(when.boughtBy) : ''} · goes straight to Done`] : [when.eta ? '📅 Coming ' + fmtDay(when.eta, true) : '📅 No delivery date yet'];
  if (!(side && a === 'approve') && !(await sure(words[0], [`${esc(p.item)} · ${money(when && when.price !== '' ? when.price * (Number(when.qty || p.qty) || 1) : purTotal(p))}`, ...extra, ...whenLine], words[1]))) return;
  if (a === 'approve') { if (when) { p.price = when.price; p.qty = when.qty; } p.status = 'approved'; p.approvedAt = Date.now(); }
  if (a === 'store') { const t = Date.now(); Object.assign(p, { status: 'received', store: true, orderedAt: t, receivedAt: t, receivedBy: when.boughtBy || 'Office', price: when.price === '' ? p.price : when.price, supplier: when.supplier }); delete p.eta; delete p.tracking; }
  if (a === 'decline') p.status = 'declined';
  if (a === 'order') { Object.assign(p, { status: 'ordered', orderedAt: p.problem ? Date.now() : p.orderedAt || Date.now(), eta: when.eta || '', price: when.price === '' ? p.price : when.price, supplier: when.supplier, link: when.link, tracking: (when.tracking || '').trim() }); if (p.problem) { (p.problems ||= []).push({ problem: p.problem, note: p.problemNote || '', by: p.problemBy || '', at: p.problemAt || 0 }); delete p.problem; delete p.problemNote; } }
  if (a === 'receive') { p.status = 'received'; p.receivedAt = Date.now(); }
  await saveDb(); render(); toast('✓ Saved');
}


// Drag a tile to the next column (owner 2026-12-02). Each drop runs the same steps as the button in the
// request window (same "are you sure?" windows), so dragging never skips a question.
//   Requested → Approved = Approve · Approved → Waiting = Ordered it · Approved → Done = Bought it at the store
//   Waiting → Done = Mark received · Requested → Waiting / Done = Approve first, then that step
const PUR_COL_ORDER = ['req', 'ok', 'wait', 'done'];
let purDragId = '';
async function purDrop(id, to) {
  const p = byId(db.purchases, id); if (!p) return;
  const from = purCol(p);
  if (!from || from === to) return;
  if (PUR_COL_ORDER.indexOf(to) < PUR_COL_ORDER.indexOf(from)) return toast('Tiles only move forward. Open the request to change it.');
  if (p.status === 'owner') return toast('👤 This one is waiting on the owner’s answer.');
  if (p.problem && to === 'done') return toast('⚠ This one came with a problem. Open it and order a new one.');
  if (from === 'req') {
    await purOpen(p.id, 'approve');
    if (p.status !== 'approved' || to === 'ok') return;
  }
  if (to === 'wait') return purOpen(p.id, 'order');
  if (to === 'done') return purOpen(p.id, p.status === 'ordered' ? 'receive' : 'store');
}
document.addEventListener('dragstart', e => {
  const t = e.target.closest && e.target.closest('[data-pur-drag]'); if (!t) return;
  purDragId = t.dataset.purDrag; e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', purDragId); } catch {}
  setTimeout(() => { t.classList.add('pur-dragging'); document.body.classList.add('pur-drag-on'); }, 0);
});
document.addEventListener('dragend', () => {
  purDragId = ''; document.body.classList.remove('pur-drag-on');
  document.querySelectorAll('.pur-dragging, .pur-over').forEach(x => x.classList.remove('pur-dragging', 'pur-over'));
});
document.addEventListener('dragover', e => {
  if (!purDragId) return;
  const c = e.target.closest && e.target.closest('[data-pur-col]'); if (!c) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  document.querySelectorAll('.pur-over').forEach(x => x !== c && x.classList.remove('pur-over'));
  c.classList.add('pur-over');
});
document.addEventListener('drop', e => {
  if (!purDragId) return;
  const c = e.target.closest && e.target.closest('[data-pur-col]'); if (!c) return;
  e.preventDefault();
  const id = purDragId; purDragId = '';
  document.querySelectorAll('.pur-dragging, .pur-over').forEach(x => x.classList.remove('pur-dragging', 'pur-over'));
  document.body.classList.remove('pur-drag-on');
  purDrop(id, c.dataset.purCol);
});
// ---------- The purchase request "paper form" (owner 2026-12-02, picked Option 1) ----------
// Left = the request; middle = every time we bought this before (how many, price, where, who); right = our supplier
// websites (Contacts → Suppliers, starred first) + ✨ Find the best price (office-assistant mode "price", web search).
function purHistory(p) {
  const k = norm(p.item), pn = norm(p.partNo);
  return db.purchases.filter(x => x !== p && purShop(x) === purShop(p) && ['ordered', 'received'].includes(x.status) && (norm(x.item) === k || (pn && norm(x.partNo) === pn)))
    .sort((a, b) => (b.orderedAt || b.receivedAt || b.at) - (a.orderedAt || a.receivedAt || a.at));
}
function purFavs(p) {
  const list = (db.contacts || []).filter(c => c.section === 'suppliers' && c.website);
  const sup = norm(p.supplier);
  return list.sort((a, b) => (norm(ctTitle(b)) === sup) - (norm(ctTitle(a)) === sup) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b))).slice(0, 10);
}
// A store's own search page for this item, when we know how that store searches; else its home page
function purSiteSearch(web, q) {
  const h = ctWebHref(web), e = encodeURIComponent(q || '');
  if (!q) return h;
  if (/homedepot\.com/i.test(h)) return 'https://www.homedepot.com/s/' + e;
  if (/lowes\.com/i.test(h)) return 'https://www.lowes.com/search?searchTerm=' + e;
  if (/grainger\.com/i.test(h)) return 'https://www.grainger.com/search?searchQuery=' + e;
  if (/amazon\.com/i.test(h)) return 'https://www.amazon.com/s?k=' + e;
  return h;
}
// ✨ Find the best price answer = a box that scrolls; drag its bottom corner to make it taller / shorter, kept on this computer (owner 2026-12-02: "taking up the whole page")
function pfBodyH() { const h = Number(localStorage.getItem("office-pf-ai-h")); return h >= 120 && h <= 2000 ? h : 340; }
// Every box in the request window: drag its bottom-right corner to resize; heights kept on this computer (double-click the corner = normal)
function pfRsAll() { try { return JSON.parse(localStorage.getItem("office-pf-boxes") || "{}"); } catch { return {}; } }
function pfRs(k) { const h = pfRsAll()[k]; return h >= 60 && h <= 3000 ? `style="height:${h}px"` : ""; }
function pfRsSave(k, h) { const a = pfRsAll(); if (h) a[k] = Math.round(h); else delete a[k]; localStorage.setItem("office-pf-boxes", JSON.stringify(a)); }
// Our supplier websites as browser-style tabs in the request window's top bar (user 2026-12-02); a tab = that store's search for this item, new tab
function purTabsHtml(p) {
  const q = [p.partNo, p.item].filter(Boolean).join(' ');
  const tabs = purFavs(p).map(c => {
    let host = ''; try { host = new URL(ctWebHref(c.website)).hostname; } catch (e) {}
    const ico = host ? `<img src="https://${esc(host)}/favicon.ico" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${c.important ? '⭐' : '🌐'}'}))">` : `<span>${c.important ? '⭐' : '🌐'}</span>`;
    return `<a class="pf-tab" href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener" title="${esc(ctTitle(c))} · ${esc(ctWebShow(c.website))}">${ico}<b>${esc(ctTitle(c))}</b></a>`;
  }).join('');
  return `<div class="pf-tabs">${tabs}<button class="pf-tab pf-tab-add" data-pf-fav title="Add a supplier website">＋${tabs ? '' : ' Add a website'}</button></div>`;
}
// 📄 The request = type-in boxes right in the window (owner 2026-12-02: "it shouldn't need to open another window, some
// things will be copied and pasted"). Typing makes a draft (d); 💾 Save changes keeps it (the button is the check), Undo drops it.
// ⤴ Use on a price sheet row / AI card fills Supplier + Price + Website into the draft.
const PF_ED = ['item', 'qty', 'price', 'supplier', 'partNo', 'link', 'equipment', 'note'];
function pfSuppliers() {
  return [...new Set((typeof contacts === 'function' ? contacts() : db.contacts || []).filter(c => c.section === 'suppliers').map(c => ctTitle(c))
    .concat((db.purchases || []).map(x => x.supplier), (db.prices || []).map(x => x.vendor)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
function pfDirty(p, d) { return PF_ED.some(k => String(d[k] ?? '') !== String(p[k] ?? '')); }
function pfEdRows(p, d) {
  const v = d || p;
  const box = (k, ph, extra = '') => `<input class="pf-in" data-pf-ed="${k}" value="${esc(v[k] ?? '')}" placeholder="${ph}" ${extra}>`;
  const tot = (Number(v.qty) || 1) * (Number(v.price) || 0);
  const r = (l, h) => `<span>${l}</span><div class="pf-cell">${h}</div>`;
  return r('What', box('item', 'What is needed')) +
    r('How many', box('qty', '1', 'type="number" min="1" step="1"')) +
    r('Price each', `<div class="pf-money"><i>$</i>${box('price', '0.00', 'type="number" min="0" step="0.01"')}</div>`) +
    r('Total', `<b data-pf-total>${tot ? money(tot) : '<span class="muted">—</span>'}</b>`) +
    r('Supplier', box('supplier', 'Pick or type a supplier', 'list="pfSupList"') + `<datalist id="pfSupList">${pfSuppliers().map(s => `<option value="${esc(s)}">`).join('')}</datalist>`) +
    r('Part #', box('partNo', 'Part number')) +
    r('Website', `<div class="pf-linkrow">${box('link', 'Paste the page it can be bought from')}${v.link ? `<a href="${esc(ctWebHref(v.link))}" target="_blank" rel="noopener" title="Open the page">↗</a>` : ''}</div>`) +
    r('For', p.equipId && typeof eqPurNote === 'function' ? eqPurNote(p) : box('equipment', 'Which machine (optional)', `list="pfEqList"`) + `<datalist id="pfEqList">${(db.equipment || []).map(e => `<option value="${esc(e.name)}">`).join('')}</datalist>`) +
    r('Notes', `<textarea class="pf-in" data-pf-ed="note" rows="2" placeholder="Anything else">${esc(v.note || '')}</textarea>`);
}
async function pfSaveDraft(p, d) {
  if (!String(d.item || '').trim()) { toast('Type what is needed first.'); return false; }
  Object.assign(p, { item: String(d.item).trim(), qty: Number(d.qty) || 1, price: d.price === '' || d.price == null ? '' : Number(d.price), supplier: String(d.supplier || '').trim(), partNo: String(d.partNo || '').trim(), link: String(d.link || '').trim(), equipment: String(d.equipment || '').trim(), note: String(d.note || '') });
  await saveDb(); render(); toast('✓ Saved'); return true;
}
function purFileHtml(p, st, rep, busy, d) {
  const f = (l, v) => `<span>${l}</span><b>${v || '<span class="muted">—</span>'}</b>`;
  const hist = purHistory(p), qtyAll = hist.reduce((a, x) => a + (Number(x.qty) || 1), 0), spent = hist.reduce((a, x) => a + purTotal(x), 0);
  const favs = purFavs(p), q = [p.partNo, p.item].filter(Boolean).join(' ');
  const pc = p.priceCheck;
  const left = `<div class="pf-box pf-req" data-rs="req" ${pfRs('req')}><div class="pf-h">📄 The request</div>
    <div class="pf-grid pf-edgrid">${pfEdRows(p, d)}${f('Asked by', esc(p.by || '') + ' · ' + fmtWhen(p.at))}
      ${p.orderedAt ? f(p.store ? 'Bought' : 'Ordered', fmtWhen(p.orderedAt)) : ''}${p.receivedAt && !p.store ? f('Received', fmtWhen(p.receivedAt) + (p.receivedBy ? ' · ' + esc(p.receivedBy) : '')) : ''}
      ${p.status === 'ordered' ? f('Delivery', p.eta ? fmtDay(p.eta, true) : 'no date yet') : ''}${p.tracking ? f('Tracking', trackLink(p.tracking)) : ''}
      </div>
    <div class="pf-edbar${d && pfDirty(p, d) ? ' on' : ''}"><button class="btn sm" data-pf-undo>Undo</button><button class="btn pri sm" data-pf-save>💾 Save changes</button></div>
    ${p.problem ? `<div class="alert red" style="margin:8px 0 0">⚠ ${p.problem === 'damaged' ? 'Came damaged' : 'Wrong part'}${p.problemBy ? ' · ' + esc(p.problemBy) : ''}${p.problemNote ? ': ' + esc(p.problemNote) : ''}</div>` : ''}
    ${p.pickup && p.status === 'approved' ? `<div class="alert pfk" style="margin:8px 0 0">🚚 <b>Approved for pick up</b> at ${esc(p.pickup.store)}${p.pickup.address ? ` · <a href="${esc(mapHref(p.pickup.address))}" target="_blank" rel="noopener">${esc(p.pickup.address)}</a>` : ''}${p.pickup.who ? ` · ${esc(p.pickup.who)} goes` : ''}${p.pickup.note ? `<div class="small">${esc(p.pickup.note)}</div>` : ''}</div>` : ''}
    ${rep ? `<div class="alert amb" style="margin:8px 0 0">🔁 Ordered ${rep}× in the last 30 days.</div>` : ''}
    ${p.photo ? `<img class="pf-pic" ${picAttr(p.photo)}>` : ''}${docPreviewHtml(p)}<button class="pf-del" data-pf-del>🗑 Delete this request</button></div>`;
  const mid = `<div class="pf-box pf-bef" data-rs="bef" ${pfRs('bef')}><div class="pf-h">🕘 Bought before${hist.length ? ` · ${hist.length} time${hist.length > 1 ? 's' : ''}` : ''}</div>
    ${hist.length ? `<div class="pf-sum">${num(qtyAll)} in all${spent ? ' · ' + money(spent) : ''} · last ${fmtWhen(hist[0].orderedAt || hist[0].receivedAt || hist[0].at)}</div>
    ${hist.map(x => `<div class="pf-hrow click" data-pf-open="${x.id}"><div class="pf-hl"><b>${fmtWhen(x.orderedAt || x.receivedAt || x.at)} · ×${num(x.qty || 1)}</b><span>${x.price ? money(x.price) + ' each' : ''}${x.supplier ? ' · ' + esc(x.supplier) : ''}</span></div>
      <div class="pf-hs">Asked by ${esc(x.by || '—')}${x.store ? ' · 🏪 bought at the store' + (x.receivedBy ? ' by ' + esc(x.receivedBy) : '') : x.status === 'ordered' ? ' · 🚚 on the way' : x.receivedBy ? ' · received by ' + esc(x.receivedBy) : ''}${x.equipment ? ' · for ' + esc(x.equipment) : ''}</div></div>`).join('')}`
    : '<div class="empty">First time we’re buying this.</div>'}</div>`;
  const ai = `<div class="pf-ai" data-rs="ai" ${pfRs('ai')}><div class="pf-h">✨ Find the best price</div>
    ${p.priceInfo && !(pfAsk?.id === p.id) && !(pc && !busy) ? `<div class="pf-info"><b>📝 What you told it:</b> ${esc(p.priceInfo)}</div>` : ''}
    ${busy === 'check' ? '<div class="pf-busy">🤔 Checking if it knows enough to find the right one…</div>'
    : busy ? `<div class="pf-busy">🔎 Looking near us and online${busy === 'deep' ? ' (deeper look)' : ''}… this takes about 20–40 seconds.</div>`
    : pfAsk?.id === p.id ? `<div class="pf-ask"><div class="pf-askh">Before it searches, it needs to know:</div>
      ${pfAsk.questions.map((q, i) => `<label class="pf-q"><span>${esc(q.q)}</span><input data-pf-ans="${i}" placeholder="${esc(q.hint || 'Type the answer, or leave it empty')}" autocomplete="off"></label>`).join('')}
      <div class="pf-aib"><button class="btn pri" data-pf-go="answers">🔎 Search with these answers</button><button class="btn sm" data-pf-go="anyway">Search anyway</button><button class="btn sm" data-pf-go="cancel">Cancel</button></div></div>`
    : pc ? `<div class="pf-aibody" data-pf-body style="height:${pfBodyH()}px">${p.priceInfo ? `<div class="pf-info"><b>📝 What you told it:</b> ${esc(p.priceInfo)}</div>` : ''}
      ${pc.summary ? `<div class="pf-ais">${esc(pc.summary)}</div>` : ''}
      ${(pc.results || []).map((r, i) => (r.url ? `<a class="pf-res" href="${esc(r.url)}" target="_blank" rel="noopener">` : `<div class="pf-res pf-nolink" title="The search didn’t give a page for this one">`) + `<div><b>${esc(r.store || '')}</b>${r.where === 'local' ? ' <span class="pill grn">near us</span>' : ' <span class="pill blu">online</span>'}${r.best ? ' <span class="pill amb">best</span>' : ''}
        <div class="small">${[r.price !== '' && r.price != null ? money(r.price) + ' each' : 'price not shown', r.shipping, r.delivery, r.stock].filter(Boolean).map(esc).join(' · ')}</div>${r.note ? `<div class="small muted">${esc(r.note)}</div>` : ''}</div>${r.url ? "<span>↗</span></a>" : "<span class=\"muted small\">no link</span></div>"}<button class="pf-use" data-pf-use="${i}" title="Put this store, price and link in the request">⤴ Use this in the request</button>${Number(r.price) > 0 ? (psSaved(p, r) ? `<div class="pf-kept">✓ On the price sheet</div>` : `<button class="pf-keep" data-pf-keep="${i}">+ Save this price to the price sheet</button>`) : ""}`).join('') || '<div class="small muted">No prices to save from this search. Try the store tabs at the top.</div>'}
      <button class="pf-keep pf-own" data-ps-add>+ Type in a price it found</button>
      <div class="pf-aim">Checked ${fmtWhen(pc.at)} ${new Date(pc.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}${pc.by ? ' by ' + esc(pc.by) : ''} · cost ${pc.cost != null ? '$' + Number(pc.cost).toFixed(2) : '—'}${pc.deep ? ' · deeper look' : ''}. Prices and stock can change: check the page before buying.</div></div>
      <div class="pf-reply"><textarea data-pf-said rows="2" placeholder="Answer it or add details (model, size, part #, brand)…"></textarea></div>
      <div class="pf-aib"><button class="btn sm" data-pf-ai="quick">↻ Search again · ~6¢</button><button class="btn sm" data-pf-ai="deep">🔍 Dig deeper · ~20¢</button></div>`
    : `<div class="small">Near us (Portland / Vancouver) and online, with shipping and delivery.</div>
      <div class="pf-reply"><textarea data-pf-said rows="2" placeholder="Optional: model, size, part #, brand… (it will ask if it needs more)"></textarea></div>
      <div class="pf-aib"><button class="btn pri" data-pf-ai="quick">✨ Search · about 6¢</button><button class="btn sm" data-pf-ai="deep">🔍 Deeper · ~20¢</button></div>`}</div>`;
  const right = `<div class="pf-side">${ai}</div>`;
  return `<div class="pf-top"><span class="pill ${st.cls}">${st.label}</span><b class="pf-amt">${purTotal(p) ? money(purTotal(p)) : ''}</b></div><div class="pf-cols">${left}${mid}${right}<div class="pf-ps" data-rs="ps" ${pfRs('ps')}>${psRequestHtml(p)}</div></div>`;
}
// The window itself: resolves with the button pressed (same values as before: edit, approve, store, order…) or null

// ---------- 💲 Price sheet (owner 2026-12-02, Option 1 "tables") ----------
// Built from every purchase with a price and a supplier (nothing extra is typed). Same product, different names
// ("Filters", "Air filters", "AC filter") = one group: db.itemGroups [{ id: psKey(name), name, group }], answered once
// per new name by office-assistant mode "items" (Haiku). Until then only the same name (plural / case aside) matches.
function psKey(s) { return norm(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').map(w => w.length > 3 ? w.replace(/(es|s)$/, '') : w).join(' '); }
function psGroupOf(name) { const k = psKey(name); return (db.itemGroups || []).find(g => g.id === k)?.group || k; }
const psSame = (a, b) => psKey(psGroupOf(a)) === psKey(psGroupOf(b));
// ➕ Prices typed in by hand (owner 2026-12-02: "she can add vendors and websites and prices here easily… do it once and
// add the prices"): db.prices [{ id, item, vendor, price, link, note, at, by }]. They join the price sheet like a purchase,
// and the vendor is added to Contacts → Suppliers (or gets its website) so it shows in Our websites too.
function psSaved(p, r) { return (db.prices || []).some(x => norm(x.vendor) === norm(r.store) && Number(x.price) === Number(r.price) && psSame(x.item, p.item)); }
function psHost(link) { try { return new URL(/^https?:/i.test(link) ? link : 'https://' + link).hostname.replace(/^www\./, ''); } catch { return ''; } }
async function psAdd(pre = {}, from = null) {
  const sups = [...new Set([...(db.contacts || []).filter(c => c.section === 'suppliers').map(ctTitle), ...(db.purchases || []).map(x => x.supplier)].filter(Boolean))];
  const v = await form(from ? '✏️ Change price · ' + (from.sup || '') : '➕ Add a price', [
    { name: 'item', label: 'Item', required: true, list: [...new Set((db.purchases || []).map(x => x.item).filter(Boolean))] },
    { name: 'vendor', label: 'Vendor / store', required: true, list: sups, half: true },
    { name: 'price', label: 'Price each', type: 'money', required: true, half: true },
    { name: 'link', label: 'Website for this item', hint: 'Paste the page where it can be ordered. The vendor’s website is saved in Contacts too.' },
    { name: 'note', label: 'Note', hint: 'Optional: shipping, pack size, in stock…' }
  ], { item: pre.item || '', vendor: pre.vendor || '', price: pre.price ?? '', link: pre.link || '', note: pre.note || '' }, { saveLabel: from ? 'Save change' : 'Save price', top: from?.p ? '<div class="hint">This price came from a purchase. The purchase stays in the history; your new price is shown on the price sheet from now on.</div>' : '', check: x => Number(x.price) > 0 ? '' : 'Put a price above $0' });
  if (!v) return false;
  const who = window.officeCloud?.name?.() || 'Office';
  if (from?.saved) Object.assign(from.saved, { item: v.item, vendor: v.vendor, price: Number(v.price), link: v.link || '', note: v.note || '', at: Date.now(), by: who });
  else {
    if (from?.p && (norm(from.sup) !== norm(v.vendor) || !psSame(from.item, v.item))) psHideKey(from.sup, from.item);   // moved to another vendor / item: the old line goes
    (db.prices ||= []).push({ id: uid(), item: v.item, vendor: v.vendor, price: Number(v.price), link: v.link || '', note: v.note || '', at: Date.now(), by: who });
  }
  const host = psHost(v.link || '');
  const c = (db.contacts ||= []).find(x => x.section === 'suppliers' && norm(ctTitle(x)) === norm(v.vendor));
  if (!c) db.contacts.push({ id: uid(), section: 'suppliers', company: v.vendor, name: '', phone: '', email: '', website: host, notes: '', important: false, at: Date.now(), via: 'Price sheet' });
  else if (!c.website && host) c.website = host;
  await saveDb(); toast(c ? '✓ Price saved' : '✓ Price saved · ' + v.vendor + ' added to Contacts'); psChanged();
  return true;
}
// ✏️ / ✕ on EVERY price sheet row (owner 2026-12-02: "maybe the price changed, maybe they stopped carrying the product").
// A row from a purchase can't be changed (the purchase is history): ✏️ saves a newer price that takes its place,
// ✕ hides that vendor + item from the price sheet (db.priceHides [{ id, vendor, key, at, by }]; a later purchase shows again).
function psRowOf(ref) {
  const [k, id] = String(ref).split(':');
  if (k === 's') { const x = byId(db.prices || [], id); return x && { saved: x, item: x.item, sup: x.vendor, price: x.price, link: x.link, note: x.note }; }
  const p = byId(db.purchases || [], id); return p && { p, item: p.item, sup: p.supplier, price: p.price, link: p.link || '' };
}
function psHideKey(vendor, item) {
  const key = psKey(psGroupOf(item)), at = Date.now(), who = window.officeCloud?.name?.() || 'Office';
  db.prices = (db.prices || []).filter(x => !(norm(x.vendor) === norm(vendor) && psKey(psGroupOf(x.item)) === key));
  (db.priceHides ||= []).push({ id: uid(), vendor: norm(vendor), key, at, by: who });
}
async function psEdit(ref) {
  const r = psRowOf(ref); if (!r) return false;
  return psAdd({ item: r.item, vendor: r.sup, price: r.price, link: r.link, note: r.note || '' }, r);
}
async function psRemove(ref) {
  const r = psRowOf(ref); if (!r) return false;
  if (!(await sure('Take this off the price sheet?', [`${esc(r.sup)} · ${esc(r.item)} · ${money(r.price)}`, r.p ? 'The purchase itself stays in the history. If it’s bought from them again, it comes back.' : ''].filter(Boolean), 'Remove'))) return false;
  psHideKey(r.sup, r.item); await saveDb(); toast('Removed from the price sheet'); psChanged(); return true;
}
// Everything that shows a price sheet draws again: open contact page, open request windows, the page behind
function psChanged() {
  if (typeof ctDrawFile === 'function') ctDrawFile();
  document.querySelectorAll('[data-ps-redraw]').forEach(el => el.dispatchEvent(new Event('ps-redraw')));
}
function psContactOf(name) { return (typeof contacts === 'function' ? contacts() : db.contacts || []).find(x => x.section === 'suppliers' && norm(ctTitle(x)) === norm(name)); }
const psVendor = name => { const c = psContactOf(name); return c ? `<a href="#" class="ps-vend" data-ps-contact="${c.id}" title="Open ${esc(ctTitle(c))} in Contacts">${esc(name)}</a>` : `<b>${esc(name)}</b>`; };
// One click handler for every place a price sheet shows; true = handled
async function psClick(e, pre = {}) {
  const t = e.target;
  if (t.closest('[data-ps-add]')) { e.preventDefault(); await psAdd(pre); return true; }
  const ed = t.closest('[data-ps-edit]'); if (ed) { await psEdit(ed.dataset.psEdit); return true; }
  const rm = t.closest('[data-ps-rm]'); if (rm) { await psRemove(rm.dataset.psRm); return true; }
  const ct = t.closest('[data-ps-contact]'); if (ct) { e.preventDefault(); ctOpen(ct.dataset.psContact); return true; }
  return false;
}
function psRows() {
  return (db.purchases || []).filter(p => ['ordered', 'received'].includes(p.status) && Number(p.price) > 0 && p.supplier && p.item)   // only CONFIRMED prices (owner 2026-12-02: a request’s estimate isn’t a real price)
    .map(p => ({ p, item: p.item, group: psGroupOf(p.item), sup: p.supplier, price: Number(p.price), at: p.receivedAt || p.orderedAt || p.at || 0, real: ['ordered', 'received'].includes(p.status) }))
    .concat((db.prices || []).map(x => ({ p: { link: x.link, item: x.item, partNo: '' }, saved: x, item: x.item, group: psGroupOf(x.item), sup: x.vendor, price: Number(x.price), at: x.at || 0, real: true })))
    .filter(r => !(db.priceHides || []).some(h => h.vendor === norm(r.sup) && h.key === psKey(r.group) && r.at <= h.at));   // ✕ taken off the price sheet
}
function psOrderHref(r) {
  if (r.p.link) return r.p.link;
  const c = (typeof contacts === 'function' ? contacts() : db.contacts || []).find(x => x.website && norm(ctTitle(x)) === norm(r.sup));
  return c ? purSiteSearch(c.website, [r.p.partNo, r.item].filter(Boolean).join(' ')) : '';
}
// Latest row per key, with how many times
function psLatest(rows, keyOf) {
  const m = new Map();
  rows.sort((a, b) => b.at - a.at).forEach(r => { const k = keyOf(r), o = m.get(k); if (o) o.n++; else m.set(k, { ...r, n: 1, names: new Set([r.item]) }); m.get(k).names.add(r.item); });
  return [...m.values()];
}
// Price sheet row buttons, stacked (owner 2026-12-02, from their picture): ✨ Auto fill · ↗ Visit site · ✏️ Edit · 🗑 Delete
const PS_ICO = {
  fill: '<svg viewBox="0 0 24 24"><path d="m15 4 5 5M4 20l11-11M14 3v2M19 8h2M17.5 5.5 19 4M8 3l.6 1.4L10 5l-1.4.6L8 7l-.6-1.4L6 5l1.4-.6zM19 13l.6 1.4 1.4.6-1.4.6L19 17l-.6-1.4L17 15l1.4-.6z"/></svg>',
  visit: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};
const psBtn = (kind, label, attrs, tag = 'button') => `<${tag} class="ps-btn ps-b-${kind}" ${attrs}>${label}</${tag}>`;   // words only, 2 × 2 (owner 2026-12-02)
const psLink = r => { const h = psOrderHref(r); return h ? psBtn('visit', 'Visit site', `href="${esc(h)}" target="_blank" rel="noopener" title="Open this store’s page"`, 'a') : ''; };
const psPrice = r => `<b class="ps-pr">${money(r.price)}</b>${r.saved ? ` <span class="ps-saved" title="Saved by ${esc(r.saved.by || '')}">saved price</span>${r.saved.note ? `<div class="muted small">${esc(r.saved.note)}</div>` : ''}` : r.real ? '' : ' <span class="ps-est" title="Asked for, not bought yet">est.</span>'}`;
const psDelBtn = r => { const ref = r.saved ? 's:' + r.saved.id : 'p:' + r.p.id; return psBtn('edit', 'Edit', `data-ps-edit="${ref}" title="Change this price"`) + psBtn('del', 'Delete', `data-ps-rm="${ref}" title="Take it off the price sheet"`); };
// Contact page: what this supplier charges for each item
function psContactHtml(c) {
  const name = norm(ctTitle(c));
  const rows = psLatest(psRows().filter(r => norm(r.sup) === name), r => psKey(r.group));
  const add = `<button class="btn sm ps-add" data-ps-add-vendor>➕ Add price</button>`;
  if (!rows.length) return c.section === 'suppliers' ? `<div class="ps-card"><div class="ps-h"><span class="ps-hl">💲 ${esc(ctTitle(c))} price sheet</span>${add}</div><div class="empty">No prices from ${esc(ctTitle(c))} yet. Press ➕ Add price to put in what they charge.</div></div>` : '';
  return `<div class="ps-card"><div class="ps-h"><span class="ps-hl">💲 ${esc(ctTitle(c))} price sheet</span>${add}</div>
    <table class="ps-tbl"><tr><th>Item</th><th>Price each</th><th>Last time</th><th></th></tr>
    ${rows.sort((a, b) => a.item.localeCompare(b.item)).map(r => `<tr><td><b>${esc(r.item)}</b>${r.p.equipment ? ` <span class="muted small">· for ${esc(r.p.equipment)}</span>` : ''}${r.names.size > 1 ? `<div class="muted small">also called ${[...r.names].filter(x => x !== r.item).map(esc).join(', ')}</div>` : ''}</td>
      <td>${psPrice(r)}</td><td class="muted small">${fmtWhen(r.at)}${r.saved ? '' : ` · ${r.n} time${r.n > 1 ? 's' : ''}`}</td><td><div class="ps-acts">${psLink(r)}${psDelBtn(r)}</div></td></tr>`).join('')}</table></div>`;
}
// Request window: every vendor that sold this item (any name for it) and their price, cheapest marked
function psRequestHtml(p) {
  const rows = psLatest(psRows().filter(r => psSame(r.item, p.item)), r => norm(r.sup));   // this request too, once it is ordered
  const names = [...new Set(psRows().filter(r => psSame(r.item, p.item)).map(r => r.item))].filter(x => norm(x) !== norm(p.item));
  const head = `<div class="ps-h"><span class="ps-hl">💲 Price sheet · ${esc(p.item)}${names.length ? ` <span class="muted small">(also “${names.map(esc).join('”, “')}”)</span>` : ''}</span><button class="btn sm ps-add" data-ps-add>➕ Add price</button></div>`;
  if (!rows.length) return `<div class="ps-card">${head}<div class="empty">No vendor prices for this yet. Press ➕ Add price to put one in, or it fills in by itself once it’s bought with a price and a supplier.</div></div>`;
  const low = Math.min(...rows.map(r => r.price));
  return `<div class="ps-card">${head}
    <table class="ps-tbl"><tr><th>Vendor</th><th>Item as we called it</th><th>Price each</th><th>When</th><th></th></tr>
    ${rows.sort((a, b) => a.price - b.price).map(r => `<tr><td>${psVendor(r.sup)}${r.price === low && rows.length > 1 ? ' <span class="ps-best">Cheapest</span>' : ''}</td>
      <td class="muted">${[...r.names].map(esc).join(', ')}</td><td>${psPrice(r)}</td><td class="muted small">${fmtWhen(r.at)}${r.n > 1 && !r.saved ? ` · ${r.n} times` : ''}</td><td><div class="ps-acts">${psBtn("fill", "Auto fill", `data-ps-use="${r.saved ? "s:" + r.saved.id : "p:" + r.p.id}" title="Put this supplier, price and link in the request"`)}${psLink(r)}${psDelBtn(r)}</div></td></tr>`).join('')}</table></div>`;
}
// ✨ New names get their group from the AI once (online only), then the open screen redraws
let psSyncAt = 0, psSyncing = false;
async function purGroupSync(force) {
  if (!window.officeCloud?.invoke || psSyncing || (!force && Date.now() - psSyncAt < 60000)) return;
  db.itemGroups ||= [];
  const known = new Set(db.itemGroups.map(g => g.id));
  const fresh = [...new Map((db.purchases || []).filter(p => p.item).concat(db.prices || []).map(p => [psKey(p.item), p.item])).entries()].filter(([k]) => !known.has(k));
  psSyncAt = Date.now();
  if (!fresh.length) return;
  psSyncing = true;
  try {
    const groups = [...new Set(db.itemGroups.map(g => g.group))];
    const r = await window.officeCloud.invoke('office-assistant', { mode: 'items', names: fresh.map(x => x[1]).slice(0, 60), groups });
    if (r?.error || !Array.isArray(r?.matches)) return;
    const byName = new Map(r.matches.map(m => [psKey(m.name), m.group]));
    fresh.slice(0, 60).forEach(([k, name]) => { const g = byName.get(k); if (g) db.itemGroups.push({ id: k, name, group: String(g).slice(0, 80) }); });
    await saveDb();
    if (typeof ctDrawFile === 'function') ctDrawFile();
    document.querySelectorAll('[data-ps-redraw]').forEach(el => el.dispatchEvent(new Event('ps-redraw')));
  } catch (e) { console.warn('Price sheet names', e); } finally { psSyncing = false; }
}
// ✓ Approve / Send to owner open a panel from the RIGHT side; the request window slides left and stays in view, so
// what's on it can be read or copied while filling this in (owner 2026-12-02). The panel's button is the check (one window).
function pfSideClose(bg) { bg.querySelector('.pf-drawer')?.remove(); bg.classList.remove('pf-side-on'); }
function pfSideOpen(bg, p, kind, onDone) {
  if (kind === 'pickup') return pfPickupSide(bg, p, onDone);
  pfSideClose(bg);
  const qty = Number(p.qty) || 1, needPrice = kind === 'approve' && purNeedsPrice(p);
  const inp = (name, label, val, extra = '') => `<label class="pfd-f"><span>${label}</span><input name="${name}" value="${esc(val ?? '')}" ${extra}></label>`;
  const warn = amount => {
    const l = purBudgetLines(p, amount);
    if (purShop(p) && typeof spendWarnLines === 'function') l.push(...spendWarnLines(amount, p.status === 'pending' ? p.id : null));
    return l.map(x => `<div class="alert amb" style="margin:8px 0 0">${x}</div>`).join('');
  };
  const sum = `<div class="pfd-sum"><b>${esc(p.item)}</b>${qty > 1 ? ' × ' + num(qty) : ''}<div>${purTotal(p) ? money(purTotal(p)) : '<span class="muted">No price yet</span>'}${p.supplier ? ' · ' + esc(p.supplier) : ''}</div>${p.link ? `<a href="${esc(ctWebHref(p.link))}" target="_blank" rel="noopener">Open the page ↗</a>` : ''}</div>`;
  const body = kind === 'approve'
    ? `${sum}${needPrice ? `<div class="alert amb" style="margin:10px 0 0">💲 No price yet. Put the price, or about what it costs, to approve it.</div><div class="pfd-two">${inp('price', 'Price each *', '', 'type="number" min="0" step="0.01"')}${inp('qty', 'How many', qty, 'type="number" min="1" step="1"')}</div>` : ''}<div data-pfd-warn>${warn(purTotal(p))}</div>`
    : `${inp('title', 'What needs approval *', p.item + (qty > 1 ? ' × ' + qty : ''))}
       <div class="pfd-two"><label class="pfd-f"><span>Kind</span><select name="kind">${['Purchase', 'Bill', 'Equipment', 'Insurance', 'Other'].map(k => `<option>${k}</option>`).join('')}</select></label>${inp('amount', 'Amount', purTotal(p) || '', 'type="number" min="0" step="0.01"')}</div>
       ${inp('supplier', 'From which supplier', p.supplier || '', 'list="pfdSupList" placeholder="Leave blank if you couldn’t find one"')}<datalist id="pfdSupList">${pfSuppliers().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
       ${inp('link', 'Their website link', p.link || '', 'placeholder="The page to buy it from (optional)"')}
       <label class="pfd-f"><span>Details</span><textarea name="detail" rows="4">${esc([p.partNo ? 'Part # ' + p.partNo : '', p.equipment].filter(Boolean).join(' · '))}</textarea></label>`;
  const dr = document.createElement('div'); dr.className = 'pf-drawer'; dr.setAttribute('role', 'dialog');
  dr.innerHTML = `<div class="pfd-head"><b>${kind === 'approve' ? '✓ Approve this purchase?' : '👤 Send to the owner'}</b><button class="modal-x" data-pf-side-x>✕</button></div>
    <div class="pfd-body">${body}<div class="pfd-err"></div></div>
    <div class="pfd-foot"><button class="btn" data-pf-side-x>Cancel</button><button class="btn ${kind === 'approve' ? 'ok' : 'pri'}" data-pfd-go>${kind === 'approve' ? '✓ Approve' : '💾 Save and send'}</button></div>`;
  bg.appendChild(dr); bg.classList.add('pf-side-on');
  const val = n => dr.querySelector(`[name="${n}"]`)?.value ?? '';
  dr.addEventListener('input', () => { if (needPrice) dr.querySelector('[data-pfd-warn]').innerHTML = warn((Number(val('price')) || 0) * (Number(val('qty')) || 1)); });
  dr.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); dr.querySelector('[data-pfd-go]').click(); } });
  dr.querySelector('[data-pfd-go]').addEventListener('click', () => {
    const err = m => { dr.querySelector('.pfd-err').textContent = m; };
    if (kind === 'approve') {
      if (!needPrice) return onDone({});
      if (!(Number(val('price')) > 0)) return err('Put a price above $0.');
      return onDone({ price: Number(val('price')), qty: Number(val('qty')) || qty });
    }
    if (!val('title').trim()) return err('Type what needs approval.');
    onDone({ title: val('title').trim(), kind: val('kind'), amount: val('amount') === '' ? '' : Number(val('amount')), supplier: val('supplier').trim(), link: val('link').trim(), detail: val('detail').trim() });
  });
  setTimeout(() => dr.querySelector(needPrice ? '[name="price"]' : kind === 'owner' ? '[name="supplier"]' : '[data-pfd-go]')?.focus(), 60);
}
function purFileWin(p, btns, st, rep) {
  return new Promise(res => {
    let busy = '';
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.dataset.psRedraw = '1';
    bg.innerHTML = `<div class="modal pur-file" role="dialog"><div class="modal-head"><button class="modal-x" data-x title="Back">‹</button><h3>🛒 ${esc(p.item)}${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''}</h3>${purTabsHtml(p)}<button class="modal-x" data-x>✕ Close</button></div>
      <div class="pf-btns">${btns.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div><div class="modal-body"></div></div>`;
    const body = bg.querySelector('.modal-body');
    bg.addEventListener('pointerup', () => { const b = bg.querySelector('[data-pf-body]'); if (b && Math.abs(b.offsetHeight - pfBodyH()) > 4) localStorage.setItem('office-pf-ai-h', String(b.offsetHeight)); bg.querySelectorAll('[data-rs]').forEach(el => { if (el.style.height) pfRsSave(el.dataset.rs, el.offsetHeight); }); });
    bg.addEventListener('dblclick', e => { const el = e.target.closest('[data-rs]'); if (!el) return; const r = el.getBoundingClientRect(); if (e.clientX > r.right - 18 && e.clientY > r.bottom - 18) { el.style.height = ''; pfRsSave(el.dataset.rs, 0); } });
    let d = null;   // the request box's typing, not saved yet
    const dirty = () => d && pfDirty(p, d);
    const draw = () => {
      if (!bg.isConnected) return;
      const f = document.activeElement?.closest?.('[data-pf-ed]'), fk = f && bg.contains(f) ? f.dataset.pfEd : '', sel = fk ? [f.selectionStart, f.selectionEnd] : null;
      body.innerHTML = purFileHtml(p, st, rep, busy, d); const t = bg.querySelector('.pf-tabs'); if (t) t.outerHTML = purTabsHtml(p); window.fillDocPreviews?.(bg);
      if (fk) { const n = bg.querySelector(`[data-pf-ed="${fk}"]`); if (n) { n.focus(); try { if (sel[0] != null) n.setSelectionRange(sel[0], sel[1]); } catch (e) {} } }
    };
    bg._draw = () => draw();   // the Notes card (truckfile.js) redraws the window after adding a note
    const edBar = () => { bg.querySelector('.pf-edbar')?.classList.toggle('on', !!dirty()); const tt = bg.querySelector('[data-pf-total]'); if (tt && d) { const n = (Number(d.qty) || 1) * (Number(d.price) || 0); tt.innerHTML = n ? money(n) : '<span class="muted">—</span>'; } };
    const fill = vals => { d ||= Object.fromEntries(PF_ED.map(k => [k, p[k] ?? ''])); Object.assign(d, vals); draw(); toast('⤴ Filled in · press 💾 Save changes to keep it'); };
    const done = v => { bg.remove(); document.removeEventListener('keydown', key); res(v); };
    // Leaving with typing not saved asks: Stay / Leave without saving / 💾 Save changes
    const leave = async () => {
      if (!dirty()) return done(null);
      const a = await ask('Leave without saving?', 'You changed the request but didn’t press 💾 Save changes.', [{ label: 'Stay', value: null }, { label: 'Leave without saving', cls: 'red', value: 'leave' }, { label: '💾 Save changes', cls: 'pri', value: 'save' }]);
      if (a === 'leave') return done(null);
      if (a === 'save' && await pfSaveDraft(p, d)) return done(null);
    };
    const key = e => { if (e.key === 'Escape' && modalRoot().lastElementChild === bg) { if (bg.querySelector('.pf-drawer')) pfSideClose(bg); else leave(); } };
    bg.addEventListener('input', e => { const i = e.target.closest('[data-pf-ed]'); if (!i) return; d ||= Object.fromEntries(PF_ED.map(k => [k, p[k] ?? ''])); d[i.dataset.pfEd] = i.value; edBar(); });
    bg.addEventListener('click', async e => {
      const b = e.target.closest('[data-i]');
      if (b) {
        if (dirty() && !(await pfSaveDraft(p, d))) return; d = null;   // an action button keeps the typing first
        const val = btns[+b.dataset.i].value;
        if (val === 'owner' || val === 'approve' || val === 'pickup') { return pfSideOpen(bg, p, val, v => done({ a: val, v })); }   // a panel from the side, the request stays in view (owner 2026-12-02)
        return done(val);
      }
      if (e.target.closest('[data-pf-side-x]')) return pfSideClose(bg);
      if (e.target.closest('[data-x]') || e.target === bg) return leave();
      if (e.target.closest('[data-pf-save]')) { if (await pfSaveDraft(p, d)) { d = null; draw(); } return; }
      if (e.target.closest('[data-pf-undo]')) { d = null; return draw(); }
      if (e.target.closest('[data-pf-del]')) { if (await sure('Delete this request?', [esc(p.item)], 'Delete')) { db.purchases = db.purchases.filter(x => x !== p); await saveDb(); render(); done(null); } return; }
      const us = e.target.closest('[data-ps-use]');
      if (us) { const r = psRowOf(us.dataset.psUse); if (r) fill({ supplier: r.sup, price: r.price, link: r.link || d?.link || p.link || '' }); return; }
      const uc = e.target.closest('[data-pf-use]');
      if (uc) { e.preventDefault(); e.stopPropagation(); const r = (p.priceCheck?.results || [])[+uc.dataset.pfUse]; if (r) fill({ supplier: r.store, ...(Number(r.price) > 0 ? { price: Number(r.price) } : {}), link: r.url || '' }); return; }
      const o = e.target.closest('[data-pf-open]'); if (o) return purOpen(o.dataset.pfOpen);
      if (e.target.closest('[data-pf-fav]')) { await purAddFav(); return draw(); }
      if (await psClick(e, { item: p.item })) return draw();
      const kp = e.target.closest('[data-pf-keep]');
      if (kp) { const r = (p.priceCheck?.results || [])[+kp.dataset.pfKeep]; if (r && await psAdd({ item: p.item, vendor: r.store, price: r.price, link: r.url || '', note: [r.note, r.shipping, r.delivery, r.stock].filter(Boolean).join(' · ') })) draw(); return; }
      const a = e.target.closest('[data-pf-ai]');
      const run = async deep => { pfAsk = null; busy = deep ? 'deep' : 'quick'; draw(); await purPriceCheck(p, deep); busy = ''; draw(); };
      if (a && !busy) {
        // What she typed in the box goes with the search; then it asks first when it needs more (owner 2026-12-02)
        const said = bg.querySelector('[data-pf-said]')?.value.trim();
        if (said) { p.priceInfo = [p.priceInfo, said].filter(Boolean).join(' · ').slice(0, 600); await saveDb(); }
        const deep = a.dataset.pfAi === 'deep';
        busy = 'check'; draw(); const qs = await purPriceQuestions(p); busy = '';
        if (qs.length) { pfAsk = { id: p.id, deep, questions: qs }; draw(); bg.querySelector('[data-pf-ans]')?.focus(); return; }
        return run(deep);
      }
      const g = e.target.closest('[data-pf-go]');
      if (g && pfAsk) {
        const k = g.dataset.pfGo;
        if (k === 'cancel') { pfAsk = null; return draw(); }
        if (k === 'answers') {
          const said = pfAsk.questions.map((q, i) => { const v = bg.querySelector(`[data-pf-ans="${i}"]`)?.value.trim(); return v ? `${q.q.replace(/\?$/, '')}: ${v}` : ''; }).filter(Boolean).join(' · ');
          if (said) { p.priceInfo = [p.priceInfo, said].filter(Boolean).join(' · ').slice(0, 600); await saveDb(); }
        }
        return run(pfAsk.deep);
      }
    });
    document.addEventListener('keydown', key);
    bg.addEventListener('ps-redraw', () => draw());
    modalRoot().appendChild(bg); draw(); purGroupSync();
  });
}
async function purAddFav() {
  const v = await form('Add a supplier website', [
    { name: 'company', label: 'Store / supplier', required: true, list: [...new Set(db.purchases.map(x => x.supplier).filter(Boolean))] },
    { name: 'website', label: 'Website', required: true, hint: 'e.g. homedepot.com' },
    { name: 'important', label: 'Star it', type: 'check', text: '⭐ One of our favorites (shows first)', value: true }
  ], { important: true });
  if (!v) return;
  if (!(await sure('Add this website?', [`${esc(v.company)} · ${esc(ctWebShow(v.website))}`, 'It’s saved in Contacts → Suppliers.']))) return;
  const old = (db.contacts ||= []).find(c => c.section === 'suppliers' && norm(ctTitle(c)) === norm(v.company));
  if (old) Object.assign(old, { website: v.website, important: !!v.important || old.important });
  else db.contacts.push({ id: uid(), section: 'suppliers', company: v.company, name: '', phone: '', email: '', website: v.website, notes: '', important: !!v.important, at: Date.now(), via: 'Purchase Requests' });
  await saveDb(); toast('✓ Website added');
}
// ✨ Best price: the AI searches the web (office-assistant mode "price"). Nothing is bought; results are links to check.
// Before searching: does it know enough to find the RIGHT item? (office-assistant price + check, Haiku, no web search,
// a fraction of a cent). Returns up to 3 questions; none = go ahead. Not online / older server = no questions.
let pfAsk = null;
async function purPriceQuestions(p) {
  if (!window.officeCloud) return [];
  try {
    const r = await window.officeCloud.invoke('office-assistant', { mode: 'price', check: true, item: p.item, partNo: p.partNo || '', qty: Number(p.qty) || 1, supplier: p.supplier || '', link: p.link || '', note: p.note || '', equipment: p.equipment || '', details: p.priceInfo || '',
      history: purHistory(p).slice(0, 5).map(x => ({ date: ymd(x.orderedAt || x.receivedAt || x.at), qty: x.qty, price: x.price, store: x.supplier || '' })) });
    return Array.isArray(r?.questions) ? r.questions.filter(q => q && q.q).slice(0, 3) : [];
  } catch { return []; }
}
async function purPriceCheck(p, deep) {
  if (!window.officeCloud) { toast('The price search needs the CRM to be online.'); return; }
  const hist = purHistory(p).slice(0, 5).map(x => ({ date: ymd(x.orderedAt || x.receivedAt || x.at), qty: x.qty, price: x.price, store: x.supplier || '' }));
  try {
    const r = await window.officeCloud.invoke('office-assistant', { mode: 'price', deep: !!deep, item: p.item, partNo: p.partNo || '', qty: Number(p.qty) || 1, supplier: p.supplier || '', link: p.link || '', note: p.note || '', equipment: p.equipment || '', details: p.priceInfo || '', history: hist, favorites: purFavs(p).map(c => ctTitle(c)), today: today() });
    if (!r || r.error) { toast('⚠ ' + (r?.error || 'The price search didn’t answer.')); return; }
    p.priceCheck = { at: Date.now(), by: window.officeCloud?.name?.() || 'Office', deep: !!deep, summary: r.summary || '', cost: r.cost, results: (r.results || []).slice(0, 8) };
    await saveDb();
  } catch (err) { toast('⚠ The price search didn’t work: ' + (err?.message || err)); }
}

// ---------- Owner approvals ----------
// No page of its own any more (owner 2026-12-03: "not needed as a side bar"): the Dashboard card's View all opens
// this window over the page. Four columns, each a running list, newest on top: Pending approvals, More action
// (more action needed, or Pay later whose day hasn't come), Approved and Declined (answered in the last 30 days).
// Every tile is a button: it opens the approval's own small FILE (apFileOpen, laid out like the machine file):
// all the information, notes, history, and ✓ Approve / 🕒 More action needed (what?) / ✗ Decline (why?).
const AP_DAYS = 30;
views.approvals = {   // old links (#/approvals: search, the bell) land on the Dashboard with the window open
  html() { setTimeout(() => { location.replace('#/dashboard'); apOpen(); }); return ''; }
};
// The look-again day came (owner 2026-12-03): a More action item moves back to Pending approvals by itself.
// Checked on every draw and every 30 min; History gets a line, the tile and file still say what more was needed.
function apMoreSweep() {
  if (typeof db === 'undefined' || !db?.approvals) return false;
  let moved = false;
  db.approvals.forEach(a => {
    if (a.status !== 'more' || !a.moreDate || a.moreDate > today()) return;
    a.status = 'pending'; a.backAt = Date.now(); a.backFrom = a.moreWhat || '';
    (a.log ||= []).push({ at: Date.now(), text: '↩ Back to Pending approvals: the look-again day (' + apMD(a.moreDate) + ') came' + (a.moreWhat ? ' · was: ' + a.moreWhat : '') });
    moved = true;
  });
  if (moved) saveDb();
  return moved;
}
setInterval(() => { if (apMoreSweep()) render(); }, 30 * 60000);
function apIsMore(a) { return a.status === 'more' || (a.status === 'later' && !(a.laterDate <= today())); }
function apMD(t) { if (!t) return ''; const d = typeof t === 'number' ? new Date(t) : dayOf(t); return (d.getMonth() + 1) + '/' + String(d.getDate()).padStart(2, '0'); }
function apWhen(a) { return a.status === 'approved' || a.status === 'declined' ? a.answeredAt : a.status === 'more' ? (a.moreAt || a.askedAt) : a.status === 'pending' && a.backAt ? a.backAt : a.askedAt; }
// One tile = a button (the dashboard card and the window use the same one)
function apTile(a) {
  const sub = [esc(a.kind || ''), a.amount ? '<b>' + money(a.amount) + '</b>' : '', a.supplier ? 'from ' + esc(a.supplier) : '', a.detail ? esc(a.detail) : ''].filter(Boolean).join(' · ');
  const note = a.status === 'more' && a.moreWhat ? `<div class="ap-why amb">🕒 ${esc(a.moreWhat)}</div>`
    : a.status === 'pending' && a.backAt ? `<div class="ap-why amb">↩ Back from More action${a.backFrom ? ': ' + esc(a.backFrom) : ''}</div>`
    : a.status === 'later' ? `<div class="ap-why amb">🕒 Pay later ${apMD(a.laterDate)}</div>`
    : a.status === 'declined' && a.declineWhy ? `<div class="ap-why red">✗ ${esc(a.declineWhy)}</div>` : '';
  return `<div class="ap-tile st-${a.status}" data-ap-open="${a.id}" role="button" tabindex="0" title="Open to review">
    <div class="ap-date">${apMD(apWhen(a))}</div>
    <div class="ap-tmain"><div class="row-t">${esc(a.title)}</div>${sub ? `<div class="row-s">${sub}</div>` : ''}${note}</div>
    <span class="ap-go">›</span></div>`;
}
// A tile anywhere opens its file
document.addEventListener('click', e => {
  const t = e.target.closest('[data-ap-open]'); if (!t || e.target.closest('a, button')) return;
  e.stopPropagation(); apFileOpen(t.dataset.apOpen);
}, true);
document.addEventListener('keydown', e => { const t = e.target.closest?.('[data-ap-open]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); apFileOpen(t.dataset.apOpen); } });
function apOpen() {
  document.getElementById('apFile')?.remove();
  const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'apFile';
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-ap-x]')) apClose(); });
  modalRoot().appendChild(bg); apDraw();
}
function apClose() { document.getElementById('apFile')?.remove(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('apFile') && modalRoot().lastElementChild?.id === 'apFile') apClose(); });
function apDraw() {
  const bg = document.getElementById('apFile'); if (!bg) return;
  const since = Date.now() - AP_DAYS * 86400000;
  const newest = (x, y) => (apWhen(y) || 0) - (apWhen(x) || 0);
  const pend = pendingApprovals().sort(newest);
  const more = db.approvals.filter(apIsMore).sort(newest);
  const ans = st => db.approvals.filter(a => a.status === st && (a.answeredAt || 0) >= since).sort(newest);
  const sec = (cls, ico, title, list, empty) => `<div class="ap-sec ${cls}"><div class="ap-sh"><span>${ico}</span><b>${title}</b><span class="ap-n">${list.length}</span></div>
    ${list.map(apTile).join('') || `<div class="empty">${empty}</div>`}</div>`;
  const keep = [...bg.querySelectorAll('.ap-sec')].map(s => s.scrollTop);
  bg.innerHTML = `<div class="modal ap-file" role="dialog">
    <div class="modal-head"><button class="modal-x" data-ap-x title="Back">‹</button><h3>🛡️ Owner Approvals</h3>
      <button class="btn sm pri" data-action="apNew">+ Ask the owner</button><button class="modal-x" data-ap-x>✕ Close</button></div>
    <div class="ap-body">
      ${sec('ap-pend', '⏳', 'Pending approvals', pend, 'Nothing waiting on the owner.')}
      ${sec('ap-more', '🕒', 'More action', more, 'Nothing needs more action.')}
      ${sec('ap-ok', '✅', 'Approved', ans('approved'), `Nothing approved in the last ${AP_DAYS} days.`)}
      ${sec('ap-no', '✗', 'Declined', ans('declined'), `Nothing declined in the last ${AP_DAYS} days.`)}
    </div><div class="small muted ap-foot">Newest on top. Click a tile to open it. Approved and declined show the last ${AP_DAYS} days.</div></div>`;
  bg.querySelectorAll('.ap-sec').forEach((s, i) => { s.scrollTop = keep[i] || 0; });
}
function apFields(a = {}) {
  const kinds = ['Purchase', 'Bill', 'Equipment', 'Insurance', 'Other'];
  if (a.kind && !kinds.includes(a.kind)) kinds.push(a.kind);   // e.g. Truck repair from the Trucks page
  return [
    { name: 'title', label: 'What needs approval', required: true },
    { name: 'kind', label: 'Kind', type: 'select', options: kinds, half: true },
    { name: 'amount', label: 'Amount', type: 'money', half: true },
    { name: 'supplier', label: 'From which supplier', half: true, list: pfSuppliers(), hint: 'Optional. Leave it blank if you couldn’t find one.' },
    { name: 'link', label: 'Their website link', half: true, hint: 'Optional. The page to buy it from.' },
    { name: 'detail', label: 'Details', type: 'textarea' }
  ];
}
// ✏️ Edit in the approval's file (owner 2026-12-03): the same boxes as Ask the owner; its button saves (one window)
async function apEdit(a) {
  const keys = ['title', 'kind', 'amount', 'supplier', 'link', 'detail'];
  const v = await form('Edit · ' + a.title, apFields(a), a, { saveLabel: 'Save changes' });
  if (!v) return;
  const lbl = { title: 'Name', kind: 'Kind', amount: 'Amount', supplier: 'Supplier', link: 'Link', detail: 'Details' };
  const changed = keys.filter(k => String(v[k] ?? '') !== String(a[k] ?? ''));
  if (!changed.length) return toast('Nothing changed');
  changed.forEach(k => { a[k] = v[k]; });
  (a.log ||= []).push({ at: Date.now(), text: '✏️ Edited: ' + changed.map(k => lbl[k]).join(', ') });
  const p = a.purchaseId && byId(db.purchases, a.purchaseId);
  if (p) { if (changed.includes('supplier') && v.supplier) p.supplier = v.supplier.trim(); if (changed.includes('link') && v.link) p.link = v.link.trim(); }
  await saveDb(); render(); toast('✓ Saved');
}
async function apNew(pre = {}) {
  const v = await form('Ask the owner', apFields(), pre, { saveLabel: 'Save and send' });
  if (!v) return;
  if (!(await sure('Send this to the owner?', [`<b>${esc(v.title)}</b>${v.amount ? ' · ' + money(v.amount) : ''}`], 'Yes, send'))) return;
  return apSave(v, pre);
}
async function apSave(v, pre = {}) {   // the side panel in the request window calls this straight (its button is the check)
  db.approvals.push({ id: uid(), ...v, purchaseId: pre.purchaseId || '', billId: pre.billId || '', status: 'pending', askedAt: Date.now(), askedBy: typeof tfrWho === 'function' ? tfrWho() : '' });
  if (pre.purchaseId) { const p = byId(db.purchases, pre.purchaseId); if (p) { p.status = 'owner'; p.askedOwnerAt = Date.now(); if (v.supplier) p.supplier = v.supplier.trim(); if (v.link) p.link = v.link.trim(); } }   // a supplier / link picked here goes on the request too
  await saveDb(); render(); toast('✓ Sent to the owner');
}
// how: approved / declined; o.why = the decline reason when it was already asked (the file's Decline window)
async function apAnswer(a, how, o = {}) {
  const pp = a.purchaseId && byId(db.purchases, a.purchaseId);
  let priced = null, why = o.why || '';
  if (how === 'declined' && !why) {   // ONE window: why it is declined; its button declines
    const v = await form('Decline · ' + a.title, [{ name: 'why', label: 'Why is it declined?', type: 'textarea', required: true }], {}, { saveLabel: 'Decline' });
    if (!v) return; why = v.why.trim();
  } else if (how === 'approved' && pp && pp.status === 'owner' && purNeedsPrice(pp)) { priced = await purPriceAsk(pp); if (!priced) return; pp.price = priced.price; pp.qty = Number(priced.qty) || Number(pp.qty) || 1; a.amount = purTotal(pp); }
  else if (how === 'approved' && !(await sure('Approve this?', [`<b>${esc(a.title)}</b>${a.amount ? ' · ' + money(a.amount) : ''}`], 'Approve'))) return;
  a.status = how; a.answeredAt = Date.now();
  delete a.backAt; delete a.backFrom;
  if (how === 'declined') a.declineWhy = why;
  (a.log ||= []).push({ at: Date.now(), text: how === 'approved' ? '✓ Approved' : '✗ Declined' + (why ? ': ' + why : '') });
  const p = a.purchaseId && byId(db.purchases, a.purchaseId);
  if (p && p.status === 'owner') { p.status = how === 'approved' ? 'approved' : 'declined'; if (how === 'approved') p.approvedAt = Date.now(); if (why) p.declineWhy = why; }
  await saveDb(); render(); toast(how === 'approved' ? '✓ Approved' : 'Declined');
}
// 🕒 More action needed: what is needed (and when to look again); it moves to the More action column
async function apMore(a) {
  const v = await form('More action needed · ' + a.title, [
    { name: 'what', label: 'What more action is needed?', type: 'textarea', required: true, placeholder: 'e.g. Get a second quote, find a cheaper supplier, send a picture…' },
    { name: 'date', label: 'Look at it again on (optional)', type: 'date' }
  ], { what: a.status === 'more' ? a.moreWhat || '' : '', date: a.moreDate || '' }, { saveLabel: 'Save · more action' });
  if (!v) return;
  Object.assign(a, { status: 'more', moreWhat: v.what.trim(), moreDate: v.date || '', moreAt: Date.now() });
  delete a.backAt; delete a.backFrom;
  delete a.laterDate;
  (a.log ||= []).push({ at: Date.now(), text: '🕒 More action needed: ' + v.what.trim() + (v.date ? ' · look again ' + apMD(v.date) : '') });
  await saveDb(); render(); toast('🕒 Moved to More action');
}
async function apBack(a) {
  if (!(await sure('Put it back on Pending approvals?', [`<b>${esc(a.title)}</b>`], 'Yes, back to pending'))) return;
  a.status = 'pending'; delete a.answeredAt; delete a.laterDate;
  (a.log ||= []).push({ at: Date.now(), text: '↩ Back to pending' });
  await saveDb(); render(); toast('↩ Back on Pending approvals');
}
async function apNote(a) {
  const v = await form('Add a note · ' + a.title, [{ name: 'text', label: 'Note', type: 'textarea', required: true }, { name: 'by', label: 'From', list: ['Office Manager', 'Owner'] }], { by: 'Office Manager' }, { saveLabel: 'Add note' });
  if (!v) return;
  (a.notes ||= []).push({ at: Date.now(), by: v.by, text: v.text.trim() });
  await saveDb(); render(); toast('✓ Note added');
}
// The approval's file (owner 2026-12-03: "open up like a little file to review… match the equipment page")
let apWin = null;
function apFileHtml(a) {
  const st = { pending: ['wait', '⏳ Waiting on the owner', 'Asked ' + apMD(a.askedAt) + ' · ' + daysAgo(a.askedAt)],
    more: ['wait', '🕒 More action needed', 'Since ' + apMD(a.moreAt || a.askedAt) + (a.moreDate ? ' · look again ' + apMD(a.moreDate) : '')],
    later: ['wait', '🕒 Pay later', 'On ' + apMD(a.laterDate)],
    approved: ['ok', '✓ Approved', apMD(a.answeredAt)], declined: ['bad', '✗ Declined', apMD(a.answeredAt)] }[a.status] || ['wait', a.status, ''];
  const ico = { Purchase: '🛒', Bill: '🧾', Equipment: '🔧', Insurance: '🛡️', 'Truck repair': '🚚' }[a.kind] || '📄';
  const card = (i, title, btn, body) => `<div class="eqf-card"><div class="eqf-h"><span>${i} ${title}</span>${btn || ''}</div>${body}</div>`;
  const ini = s => esc(String(s || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
  const facts = [['📅', 'Asked', apMD(a.askedAt)], ['💲', 'Amount', a.amount ? money(a.amount) : '—'], ['🏷', 'Kind', esc(a.kind || '—')], ['🏪', 'Supplier', a.supplier ? esc(a.supplier) : '—']];
  const open = ['pending', 'more', 'later'].includes(a.status);
  const pur = a.purchaseId && byId(db.purchases, a.purchaseId), bill = a.billId && byId(db.bills, a.billId);
  const acts = open ? `<button class="btn ok" data-apf="approve">✓ Approve</button><button class="btn amb-btn" data-apf="more">🕒 More action needed</button><button class="btn red" data-apf="decline">✗ Decline</button>`
    : `<button class="btn" data-apf="back">↩ Back to pending</button>`;
  const editBtn = `<button class="btn" data-apf="edit">✏️ Edit</button>`;
  const left = `<div class="eqf-card eqf-top">
      <div class="eqf-head"><div class="eqf-pic eqf-ico">${ico}</div>
        <div class="eqf-id"><div class="eqf-name">${esc(a.title)}</div><div class="eqf-kind">${esc(a.kind || 'Other')}</div></div>
        <div class="eqf-status ${st[0]}"><b>${st[1]}</b><span>${st[2]}</span></div></div>
      <div class="eqf-facts">${facts.map(([i, l, v]) => `<div><span>${i} ${l}</span><b>${v}</b></div>`).join('')}</div>
      ${a.status === 'more' && a.moreWhat ? `<div class="ap-fwhy amb"><b>🕒 What more action is needed</b><div>${esc(a.moreWhat)}</div></div>` : ''}
      ${a.status === 'pending' && a.backAt ? `<div class="ap-fwhy amb"><b>↩ Back from More action (look-again day ${apMD(a.moreDate)})</b><div>${esc(a.backFrom || '—')}</div></div>` : ''}
      ${a.status === 'declined' && a.declineWhy ? `<div class="ap-fwhy red"><b>✗ Why it was declined</b><div>${esc(a.declineWhy)}</div></div>` : ''}
      <div class="eqf-acts">${acts}${editBtn}</div></div>
    ${card('📝', 'Details', '', `${a.detail ? `<div class="ap-detail">${esc(a.detail)}</div>` : '<div class="eqf-empty">No details written.</div>'}
      ${a.link ? `<div style="margin-top:8px"><a class="btn sm" href="${esc(ctWebHref(a.link))}" target="_blank" rel="noopener">↗ Open the page</a></div>` : ''}
      ${pur ? `<div style="margin-top:8px"><button class="btn sm" data-action="purOpen" data-id="${pur.id}">🛒 Open the purchase request</button></div>` : ''}
      ${bill ? `<div style="margin-top:8px"><button class="btn sm" data-action="billOpen" data-id="${bill.id}">🧾 Open the bill</button></div>` : ''}`)}`;
  const notes = (a.notes || []).slice().reverse();
  const log = [{ at: a.askedAt, text: '📨 Sent to the owner' }, ...(a.log || [])].filter(x => x.at).reverse();
  const right = card('💬', 'Notes', '<button class="btn sm" data-apf="note">+ Add note</button>', notes.map(n => `<div class="eqf-note"><div class="eqf-av">${ini(n.by)}</div><div><div class="eqf-note-h"><b>${esc(n.by || '—')}</b> <span>${apMD(n.at)}</span></div><div>${esc(n.text)}</div></div></div>`).join('') || '<div class="eqf-empty">No notes yet.</div>')
    + card('🕘', 'History', '', log.map(x => `<div class="eqf-hist"><div class="eqf-hist-h"><b>${apMD(x.at)}</b></div><div>${esc(x.text)}</div></div>`).join(''));
  return `<div class="eqf"><div class="eqf-col">${left}</div><div class="eqf-col">${right}</div></div>`;
}
function apFileOpen(id) {
  const a = byId(db.approvals, id); if (!a) return;
  if (apWin?.bg.isConnected) apWin.close();
  const w = apWin = eqWin('🛡️ ' + a.title, () => byId(db.approvals, id) ? apFileHtml(a) : '<div class="empty">This approval was deleted.</div>', 'eq-win-file ap-win');
  w.bg.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-apf]'); if (!b) return;
    ev.stopPropagation();
    const k = b.dataset.apf;
    if (k === 'approve') await apAnswer(a, 'approved');
    if (k === 'decline') await apAnswer(a, 'declined');
    if (k === 'more') await apMore(a);
    if (k === 'back') await apBack(a);
    if (k === 'note') await apNote(a);
    if (k === 'edit') await apEdit(a);
    w.redraw();
  });
}
function apReview(id) { apFileOpen(id); }   // older buttons (calendar) open the file

// ---------- Bills ----------
views.bills = {
  html() {
    const open = db.bills.filter(b => !b.paidAt).sort((a, b) => a.due.localeCompare(b.due));
    const sum = f => open.filter(f).reduce((a, b) => a + (Number(b.amount) || 0), 0);
    const late30 = open.filter(b => daysUntil(b.due) <= -23);
    const paid = db.bills.filter(b => b.paidAt).sort((a, b) => b.paidAt - a.paidAt);
    return `<div class="page-head"><h1>🧾 Bills</h1><button class="btn pri" data-action="billNew">+ Add bill</button></div>
      ${late30.length ? `<div class="alert red">⚠️ ${late30.map(b => esc(b.vendor)).join(', ')} ${late30.length > 1 ? 'are' : 'is'} close to 30 days overdue.</div>` : ''}
      <div class="bud-boxes" style="margin-bottom:16px">
        <div class="bud-box b-over"><div class="lbl">Overdue</div><div class="num">${money(sum(b => daysUntil(b.due) < 0))}</div></div>
        <div class="bud-box b-pen"><div class="lbl">Due this week</div><div class="num">${money(sum(b => daysUntil(b.due) >= 0 && daysUntil(b.due) <= 7))}</div></div>
        <div class="bud-box b-buy"><div class="lbl">Due next week</div><div class="num">${money(sum(b => daysUntil(b.due) > 7 && daysUntil(b.due) <= 14))}</div></div>
        <div class="bud-box"><div class="lbl">All unpaid</div><div class="num">${money(sum(() => true))}</div></div></div>
      <div class="card">${cardHead('📌', 'Unpaid')}<table class="tbl"><tr><th>Bill / vendor</th><th>Amount</th><th>Due</th><th class="ph-hide">Repeats</th><th></th></tr>
        ${open.map(b => { const s = billState(b); return `<tr class="click" data-action="billOpen" data-id="${b.id}"><td><b>${esc(b.vendor)}</b><div class="small muted">${esc(b.what || '')}</div></td><td>${money(b.amount)}</td><td><span class="pill ${s.cls}">${s.label}</span></td><td class="ph-hide small muted">${b.repeat === 'monthly' ? 'Monthly' : ''}</td><td><button class="btn sm ok" data-action="billPay" data-id="${b.id}">Mark paid</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">No unpaid bills.</td></tr>'}</table></div>
      <div class="card" style="margin-top:16px">${cardHead('✓', 'Paid')}${paid.slice(0, 20).map(b => `<div class="row"><div class="row-main"><div class="row-t">${esc(b.vendor)} · ${money(b.amount)}</div><div class="row-s">Due ${fmtDay(b.due)} · paid ${fmtWhen(b.paidAt)}${b.paidHow ? ' · ' + esc(b.paidHow) : ''}</div></div></div>`).join('') || '<div class="empty">Nothing paid yet.</div>'}</div>`;
  }
};
function billFields() {
  return [
    { name: 'vendor', label: 'Vendor', required: true, list: [...new Set(db.bills.map(b => b.vendor))] },
    { name: 'what', label: 'What it is for' },
    { name: 'amount', label: 'Amount', type: 'money', required: true, half: true },
    { name: 'due', label: 'Due date', type: 'date', required: true, half: true },
    { name: 'repeat', label: 'Repeats', type: 'select', options: [['none', 'No'], ['monthly', 'Every month']] },
    { name: 'note', label: 'Notes', type: 'textarea' }
  ];
}
async function billNew() {
  const v = await form('Add bill', billFields(), { repeat: 'none' });
  if (!v) return;
  if (!(await sure('Add this bill?', [`<b>${esc(v.vendor)}</b> · ${money(v.amount)} · due ${fmtDay(v.due, true)}`]))) return;
  db.bills.push({ id: uid(), ...v, at: Date.now() }); await saveDb(); render(); toast('✓ Bill added');
}
async function billOpen(id) {
  const b = byId(db.bills, id); if (!b) return;
  const v = await form('Bill · ' + b.vendor, billFields(), b, { top: (typeof ctFileTop === 'function' ? ctFileTop(b.vendor) : '') + docPreviewHtml(b), onDelete: async () => { if (await sure('Delete this bill?', [esc(b.vendor) + ' · ' + money(b.amount)], 'Delete')) { db.bills = db.bills.filter(x => x !== b); await saveDb(); render(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [`${esc(v.vendor)} · ${money(v.amount)} · due ${fmtDay(v.due, true)}`]))) return;
  Object.assign(b, v); await saveDb(); render(); toast('✓ Saved');
}
async function billPay(id) {
  const b = byId(db.bills, id); if (!b) return;
  const v = await form('Mark paid · ' + b.vendor, [
    { name: 'paidHow', label: 'How it was paid', list: ['Card', 'Check', 'ACH', 'Online'] },
    { name: 'paidNote', label: 'Confirmation # or note' }
  ], {}, { saveLabel: 'Mark paid' });
  if (!v) return;
  const lines = [`${esc(b.vendor)} · ${money(b.amount)}`];
  if (b.repeat === 'monthly') lines.push(`Next month's bill will be added (due ${fmtDay(nextMonth(b.due), true)}).`);
  if (!(await sure('Mark this bill paid?', lines, 'Yes, paid'))) return;
  Object.assign(b, v, { paidAt: Date.now() });
  if (b.repeat === 'monthly') db.bills.push({ id: uid(), vendor: b.vendor, what: b.what, amount: b.amount, due: nextMonth(b.due), repeat: 'monthly', note: b.note, at: Date.now() });
  await saveDb(); render(); toast('✓ Paid');
}
function nextMonth(s) { const d = dayOf(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return ymd(d); }

// ---------- Dispatch updates (Sunday after hours) ----------
views.dispatch = {
  html() {
    const list = db.dispatch.slice().sort((a, b) => b.date.localeCompare(a.date));
    return `<div class="page-head"><h1>🌙 Dispatch Updates</h1><button class="btn pri" data-action="dpNew">+ Add after-hours call</button></div>
      ${list.map(d => `<div class="card" style="margin-bottom:12px">${cardHead('📅', dayOf(d.date).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + ' – After Hours', d.handedOff ? `<span class="pill grn" style="margin-left:auto">✓ Handed off ${d.handedAt ? fmtWhen(d.handedAt) : ''}</span>` : `<button class="btn sm ok" style="margin-left:auto" data-action="dpHandoff" data-id="${d.id}">Mark handed off</button>`)}
        ${d.lines.map((l, i) => `<div class="row"><div class="row-main"><div class="row-t">${l.time ? esc(l.time) + ' – ' : ''}${esc(l.text)}</div></div><button class="btn sm" data-action="dpDel" data-id="${d.id}" data-i="${i}">✕</button></div>`).join('')}</div>`).join('') || '<div class="card empty">No after-hours calls logged yet.</div>'}`;
  }
};
async function dpNew(day) {
  const last = new Date(); last.setDate(last.getDate() - ((last.getDay() + 7) % 7));
  const v = await form('After-hours call', [
    { name: 'date', label: 'Day', type: 'date', required: true, value: typeof day === 'string' ? day : ymd(last), half: true },
    { name: 'time', label: 'Time', type: 'time', half: true },
    { name: 'text', label: 'What came in / what needs to happen', type: 'textarea', required: true, hint: 'e.g. Water leak, Acct #7821, scheduled Mon 8 AM.' }
  ]);
  if (!v) return;
  if (!(await sure('Save this call?', [esc(v.text)]))) return;
  let d = db.dispatch.find(x => x.date === v.date);
  if (!d) { d = { id: uid(), date: v.date, lines: [], handedOff: false }; db.dispatch.push(d); }
  const t = v.time ? new Date('2000-01-01T' + v.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
  d.lines.push({ time: t, text: v.text }); d.handedOff = false;
  await saveDb(); render(); toast('✓ Saved');
}

// ---------- Insurance & licenses ----------
views.insurance = {
  html() {
    const list = db.renewals.slice().sort((a, b) => a.expires.localeCompare(b.expires));
    const st = r => { const d = daysUntil(r.expires); return d < 0 ? ['red', 'Expired'] : d <= 30 ? ['red', d + ' days left'] : d <= 60 ? ['amb', d + ' days left'] : ['grn', d + ' days left']; };
    return `<div class="page-head"><h1>🛡️ Insurance & Licenses</h1><button class="btn pri" data-action="rnNew">+ Add</button></div>
      <div class="card">${cardHead('📅', 'Renewals')}<div class="rows">${list.map(r => { const [c, t] = st(r); return `<div class="row click" data-action="rnOpen" data-id="${r.id}"><div class="row-main"><div class="row-t">${esc(r.name)}</div><div class="row-s">Expires ${fmtDay(r.expires, true)}${r.contact ? ' · ' + esc(r.contact) : ''}</div></div><span class="pill ${c}">${t}</span></div>`; }).join('') || '<div class="empty">Add insurance, CCB, licenses, certificates and COIs.</div>'}</div></div>
      <div class="small muted" style="margin-top:8px">Reminders at 90, 60, 30 and 7 days show on the Dashboard bell. Sending them to the shared Outlook calendar comes later.</div>`;
  }
};
function rnFields() {
  return [
    { name: 'name', label: 'What it is', required: true, list: ['General Liability Insurance', 'Workers’ Compensation', 'Vehicle Insurance', 'Contractor License / CCB', 'IICRC Certification', 'COI'] },
    { name: 'expires', label: 'Expires', type: 'date', required: true, half: true },
    { name: 'cost', label: 'Renewal cost', type: 'money', half: true },
    { name: 'contact', label: 'Who to call to renew' },
    { name: 'note', label: 'Notes', type: 'textarea' }
  ];
}
async function rnNew() {
  const v = await form('Add renewal', rnFields()); if (!v) return;
  if (!(await sure('Add this?', [esc(v.name) + ' · expires ' + fmtDay(v.expires, true)]))) return;
  db.renewals.push({ id: uid(), ...v }); await saveDb(); render(); toast('✓ Added');
}
async function rnOpen(id) {
  const r = byId(db.renewals, id); if (!r) return;
  const v = await form(r.name, rnFields(), r, { top: (typeof ctFileTop === 'function' ? ctFileTop(r.contact) : '') + docPreviewHtml(r), onDelete: async () => { if (await sure('Delete this?', [esc(r.name)], 'Delete')) { db.renewals = db.renewals.filter(x => x !== r); await saveDb(); render(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [esc(v.name) + ' · expires ' + fmtDay(v.expires, true)]))) return;
  Object.assign(r, v); await saveDb(); render(); toast('✓ Saved');
}

// ---------- Time Off (owner 2026-11-30, from their picture: a tile per request, Upcoming + Coverage on the right) ----------
const TO_KINDS = ['Vacation', 'Personal / Time Off', 'Sick', 'Medical Leave', 'Family / Personal', 'Training / Offsite'];
const TO = { tab: 'all', who: '' };   // who = the Time off history filter (one employee, '' = everyone)
function toKindIco(k) {
  const s = norm(k);
  return /vac/.test(s) ? '🌴' : /sick/.test(s) ? '🤒' : /med|doctor/.test(s) ? '➕' : /fam/.test(s) ? '👪' : /train|offsite|class/.test(s) ? '🎓' : '✈️';
}
function toDays(t) { return Math.round((dayOf(t.to) - dayOf(t.from)) / 86400000) + 1; }
function toRange(t) { return t.from === t.to ? fmtDay(t.from, true) : `${fmtDay(t.from)} – ${fmtDay(t.to, true)}`; }
// Only the dates decide it (owner 2026-11-30: "we don't really approve or decline time off"): Off now, Upcoming or Past
function toState(t) {
  const d = today();
  return t.to < d ? 'past' : t.from <= d ? 'now' : daysUntil(t.from) <= 7 ? 'upcoming' : 'later';   // upcoming = starts within the next 7 days
}
const TO_STATES = {
  now: { label: 'Off now', ico: '🏖️', cls: 'now' },
  upcoming: { label: 'Upcoming', ico: '📅', cls: 'up' },
  later: { label: 'Later', ico: '🗓', cls: 'later' },
  past: { label: 'Past', ico: '', cls: 'past' }
};
const TO_ICO_CAL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="8.5" cy="14" r=".7" fill="currentColor"/><circle cx="12" cy="14" r=".7" fill="currentColor"/><circle cx="15.5" cy="14" r=".7" fill="currentColor"/><circle cx="8.5" cy="17" r=".7" fill="currentColor"/><circle cx="12" cy="17" r=".7" fill="currentColor"/></svg>';
const TO_ICO_TEAM = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="12" cy="8" r="3.2"/><circle cx="5.5" cy="9.5" r="2.4"/><circle cx="18.5" cy="9.5" r="2.4"/><path d="M6.5 20c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6z"/><path d="M1 19c0-2.8 1.8-4.6 4.2-4.6 1 0 1.8.3 2.4.8C6.4 16.4 5.8 17.9 5.7 19z"/><path d="M23 19c0-2.8-1.8-4.6-4.2-4.6-1 0-1.8.3-2.4.8 1.2 1.2 1.8 2.7 1.9 3.8z"/></svg>';
function toWhen(ms) { return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
function toTileHtml(t) {
  const s = toState(t), S = TO_STATES[s], n = toDays(t);
  const team = /team|crew|dispatch|office|everyone/i.test(t.who || '');
  const btns = `<button class="btn" data-action="toView" data-id="${t.id}">👁 View</button><button class="btn" data-action="toEdit" data-id="${t.id}">✏️ Edit</button>`;
  return `<div class="to-tile to-${S.cls}">
    <span class="to-ico">${team ? TO_ICO_TEAM : TO_ICO_CAL}</span>
    <div class="to-main">
      <div class="to-top"><b class="to-who">${esc(t.who || '—')}</b><button class="to-more" data-action="toMore" data-id="${t.id}" title="More">⋮</button></div>
      <div class="to-when"><b>${toRange(t)}</b><span class="to-sep">|</span>${n} day${n === 1 ? '' : 's'}</div>
      <div class="to-kind">${esc(t.kind || 'Time off')}</div>
      ${t.backup ? `<div class="to-cover">👥 Covered by <b>${esc(t.backup)}</b></div>` : ''}
      ${t.at ? `<div class="to-asked">Asked ${toWhen(t.at)}${t.viaQr ? ' · 📱 QR' : ''}</div>` : ''}
      <div class="to-btns">${btns}</div>
    </div></div>`;
}
views.calendar = {
  html() {
    const all = db.timeOff.filter(t => t.from && t.to);
    // Three columns going down, each tile in ONE column only (owner 2026-11-30): All = more than a week away (past ones faded at the bottom) · Upcoming = starts within 7 days · Off now = off today
    const order = { now: 0, upcoming: 1, later: 2, past: 3 };
    const sorted = all.slice().sort((a, b) => (order[toState(a)] - order[toState(b)]) || (toState(a) === 'past' ? b.from.localeCompare(a.from) : a.from.localeCompare(b.from)));
    const cols = [
      ['all', '📋 All', sorted.filter(t => toState(t) === 'later'), 'Nothing more than a week away.'],
      ['upcoming', '📅 Upcoming', sorted.filter(t => toState(t) === 'upcoming'), 'Nothing coming up.'],
      ['now', '🏖️ Off now', sorted.filter(t => toState(t) === 'now'), 'Nobody is off today.']
    ];
    const left = `<div class="card to-card" data-lay-def="9">${cardHead('🏖️', 'Time off')}
      <div class="to-cols">${cols.map(([k, l, list, none]) => `<div class="to-col to-col-${k}"><div class="to-col-head">${l} <span>${list.length}</span></div>
        ${list.map(toTileHtml).join('') || `<div class="empty">${none}</div>`}</div>`).join('')}</div></div>`;
    // Right side: Coverage & Notes
    const b = db.settings.backups;
    const cur = all.filter(t => ['now', 'upcoming'].includes(toState(t)) && t.backup).sort((x, y) => x.from.localeCompare(y.from));
    const right = `<div class="card to-side" data-lay-def="3">
      <div class="to-sec"><div class="to-sec-head"><span class="to-sec-ico">${TO_ICO_TEAM}</span><h2>Coverage &amp; Notes</h2><button class="btn sm" data-action="backups">✏️ Edit</button></div>
        <div class="to-cov"><span class="to-cov-ico">✓</span><div class="to-cov-body"><b>Assigned Coverage</b>
          ${cur.map(t => `<div class="to-cov-row"><span>${esc(t.who)} off:</span><b>${esc(t.backup)} (${toRange(t)})</b></div>`).join('')}
          ${BACKUP_ROLES.map(([k, l]) => `<div class="to-cov-row"><span>${l}:</span><b>${esc(b[k] || '—')}</b></div>`).join('')}</div></div></div></div>
      <div class="card to-side to-side-hist" data-lay-def="3" data-lay-col="10">${toHistHtml(all)}</div>`;
    return `<div class="page-head"><h1>🏖️ Time Off</h1><button class="btn pri" data-action="toNew">+ Add time off</button></div>
      <div class="grid g-top to-page">${left}${right}</div>`;
  }
};
// The Time Off boxes (one list, also used by the staff QR form in requests.js)
function toFields() {
  const names = [...new Set((db?.timeOff || []).map(t => t.who).filter(Boolean))];
  return [
    { name: 'who', label: 'Who', required: true, value: 'Office Manager', list: names },
    { name: 'kind', label: 'What kind', type: 'select', options: [...new Set([...TO_KINDS, ...(db?.settings?.toKinds || [])])], value: 'Vacation' },
    { name: 'from', label: 'From', type: 'date', required: true, half: true },
    { name: 'to', label: 'To', type: 'date', required: true, half: true },
    { name: 'backup', label: 'Who covers for them', list: names },
    { name: 'note', label: 'Notes' }
  ];
}
const toCheck = v => v.to < v.from ? 'The end date is before the start date' : '';
async function toNew() {
  const v = await form('Add time off', toFields(), {}, { check: toCheck });
  if (!v) return;
  if (!(await sure('Add this time off?', [`${esc(v.who)} · ${esc(v.kind)} · ${toRange(v)}`]))) return;
  db.timeOff.push({ id: uid(), ...v, at: Date.now() }); await saveDb(); render(); toast('✓ Added'); toLinkPush();
}
async function toEdit(id) {
  const t = byId(db.timeOff, id); if (!t) return;
  const v = await form('Edit time off', toFields(), t, { check: toCheck, onDelete: () => toRemove(id), delLabel: '🗑 Remove' });
  if (!v) return;
  const ch = toFields().filter(f => String(t[f.name] ?? '') !== String(v[f.name] ?? '')).map(f => `${esc(f.label)}: <b>${esc(v[f.name] || '—')}</b>`);
  if (!ch.length) return;
  if (!(await sure('Save these changes?', ch))) return;
  Object.assign(t, v); await saveDb(); render(); toast('✓ Saved'); toLinkPush();
}
async function toRemove(id) {
  const t = byId(db.timeOff, id); if (!t) return false;
  if (!(await sure('Remove this time off?', [`${esc(t.who)} · ${toRange(t)}`], 'Remove'))) return false;
  db.timeOff = db.timeOff.filter(x => x !== t); await saveDb(); render(); toLinkPush(); return true;
}
async function toView(id) {
  const t = byId(db.timeOff, id); if (!t) return;
  const S = TO_STATES[toState(t)];
  const line = (l, v) => v ? `<div class="to-v-row"><span>${l}</span><b>${v}</b></div>` : '';
  const html = `<div class="to-v">${line('Kind', `${toKindIco(t.kind)} ${esc(t.kind || 'Time off')}`)}
    ${line('Dates', `${toRange(t)} · ${toDays(t)} day${toDays(t) === 1 ? '' : 's'}`)}${line('Covered by', esc(t.backup || ''))}${line('Notes', esc(t.note || ''))}
    ${line('Asked', t.at ? `${toWhen(t.at)}${t.viaQr ? ' · 📱 sent by QR code' : ''}` : '')}</div>`;
  const a = await ask(t.who || 'Time off', html, [{ label: 'Close', value: null }, { label: '✏️ Edit', cls: 'pri', value: 'edit' }]);
  if (a === 'edit') toEdit(id);
}
async function toMore(id) {
  const t = byId(db.timeOff, id); if (!t) return;
  const a = await ask(t.who || 'Time off', `<div class="small muted">${esc(t.kind || 'Time off')} · ${toRange(t)}</div>`, [{ label: 'Close', value: null }, { label: '✏️ Edit', value: 'edit' }, { label: '🗑 Remove', cls: 'red', value: 'del' }]);
  if (a === 'edit') toEdit(id); else if (a === 'del') toRemove(id);
}
async function editBackups() {
  const v = await form('Assigned backups', BACKUP_ROLES.map(([k, l]) => ({ name: k, label: l })), db.settings.backups);
  if (!v) return;
  if (!(await sure('Save the backups?', BACKUP_ROLES.map(([k, l]) => `${l}: <b>${esc(v[k] || '—')}</b>`)))) return;
  db.settings.backups = v; await saveDb(); render(); toast('✓ Saved');
}

// ---------- Management ----------
views.management = {
  html() {
    return `<div class="page-head"><h1>⚙️ Settings</h1></div>
      <div class="grid g-top"><div class="card">${cardHead('💵', 'Budgets · each week Friday – Thursday')}<div class="bset"><div><span>💵 Spending: purchase requests, jobsite receipts, bills paid, truck repairs</span><b>${num(db.settings.purPct)}% of what was collected that week</b></div><div><span>🔧 Equipment parts</span><b>${money(Number(db.settings.equipHigh) || Number(db.settings.equipLow) || 0)} a week</b></div></div><button class="btn" style="margin-top:8px" data-action="setBudget">✏️ Change</button></div>
</div>
      <div class="card">${cardHead('💾', 'Backup')}<div class="btn-row"><button class="btn" data-action="download">⬇ Download backup</button><button class="btn red" data-action="clearSamples">Remove practice data</button></div>
      <div class="small muted" style="margin-top:8px">${window.officeCloud ? 'Everything is also saved in the office database online.' : 'The data is only on this computer until the online database is set up.'} 🔒 No Social Security numbers are stored in this CRM.</div></div>
      ${typeof clCardHtml === 'function' ? clCardHtml() : ''}`;
  }
};

// ---------- Pages not built yet ----------
const SOON = {
  requests: ['Employee Requests', ['One inbox for "Order something", "Need a document", "Question", "Problem"', 'Pick a priority and a day to handle it, so questions wait for your focus time', 'Employees see the answer without walking to your desk']],
  employees: ['Employees', ['Which papers each person has turned in (W-4, I-9, ID, …) — no Social Security numbers', 'New hire packet sent on their first day', 'Who to contact for what']],
  // stats: built (stats.js)
  vehicles: ['Trucks/Cars', ['DMV registration dates', 'Insurance and maintenance', 'Reminders before they are due']],
  resources: ['Company Resources', ['One place to find answers: vendors, procedures, forms', 'How to request a COI (for when you are out)']],
  meetings: ['Company Meetings', ['8 AM meeting notes', 'To-dos from the meeting with who owns them, so nothing is forgotten']],
  help: ['Help & Training', ['Short how-tos for each screen']]
};
views.soon = {
  html(r) {
    const [title, items] = SOON[r] || ['Coming soon', []];
    return `<div class="page-head"><h1>${esc(title)}</h1><span class="pill amb">Coming next</span></div>
      <div class="card soon">This part isn't built yet. From the office manager's interview, it will hold:<ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
  }
};

// ---------- Search ----------
function searchAll(q) {
  const k = norm(q); if (k.length < 2) return [];
  // every word must be there; small words like "the" / "where is" don't count
  const STOP = ['the', 'a', 'an', 'is', 'where', 'whats', 'what', 'find', 'for', 'of', 'my', 'our', 'show', 'me', 'look', 'up', 'search'];
  const words = k.split(' ').filter(w => w.length > 1 && !STOP.includes(w));
  if (!words.length) return [];
  const hit = (...xs) => { const s = norm(xs.join(' ')); return words.every(w => s.includes(w)); };
  const out = [];
  PAGES.forEach(([id, ico, name]) => hit(name) && out.push({ t: ico + ' ' + name, w: 'Page', go: '#/' + id }));
  db.purchases.forEach(p => hit(p.item, p.supplier, p.partNo, p.equipment) && out.push({ t: p.item, w: (purShop(p) ? 'Purchase Requests · ' : '🔧 Part for ' + (p.equipment || 'a machine') + ' · ') + PUR_STATUS[p.status].label, act: () => purOpen(p.id) }));
  db.bills.forEach(b => hit(b.vendor, b.what) && out.push({ t: b.vendor + ' · ' + money(b.amount), w: 'Bills · ' + billState(b).label, act: () => billOpen(b.id) }));
  db.equipment.forEach(e => hit(e.name, e.kind, e.brand, e.model, e.serial) && out.push({ t: e.name, w: 'Equipment · ' + EQUIP_STATUS[e.status].label, act: () => eqOpen(e.id) }));
  if (typeof tfTrucks === 'function') tfTrucks().forEach(t => hit('truck', t.num, t.year, t.make, t.model, t.vin, t.plate) && out.push({ t: '🚚 Truck ' + trKey(t.num) + (tfName(t) ? ' · ' + tfName(t) : ''), w: 'Trucks/Cars', act: () => tfOpen(t.key) }));
  db.approvals.forEach(a => hit(a.title, a.detail) && out.push({ t: a.title, w: 'Owner Approvals', go: '#/approvals' }));
  (db.contacts || []).forEach(c => hit(c.name, c.company, c.email, c.phone, c.website, c.notes) && out.push({ t: (c.important ? '⭐ ' : '') + ctTitle(c) + (c.company && c.name && c.name !== c.company ? ' · ' + c.name : ''), w: 'Contacts', act: () => ctOpen(c.id) }));
  db.renewals.forEach(r => hit(r.name, r.contact) && out.push({ t: r.name, w: 'Insurance & Licenses · expires ' + fmtDay(r.expires, true), act: () => rnOpen(r.id) }));
  return out.slice(0, 20);
}
function wireSearch() {
  const inp = document.getElementById('search'), box = document.getElementById('searchRes');
  let res = [];
  const draw = () => {
    res = searchAll(inp.value);
    box.innerHTML = res.map((r, i) => `<div class="sr-row" data-i="${i}"><div>${esc(r.t)}</div><div class="sr-where">${esc(r.w)}</div></div>`).join('') || (inp.value.trim().length > 1 ? '<div class="sr-row muted">Nothing found</div>' : '');
    box.classList.toggle('open', !!box.innerHTML);
  };
  const pick = r => { if (!r) return; inp.value = ''; box.classList.remove('open'); if (r.go) location.hash = r.go; else r.act(); };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') pick(res[0]); if (e.key === 'Escape') { inp.value = ''; box.classList.remove('open'); } });
  box.addEventListener('mousedown', e => { const r = e.target.closest('[data-i]'); if (r) { e.preventDefault(); pick(res[+r.dataset.i]); } });
  inp.addEventListener('blur', () => setTimeout(() => box.classList.remove('open'), 150));
}

// ---------- Clicks ----------
const actions = {
  toggleMenu: () => document.body.classList.toggle('menu-open'),
  purNew, apNew: () => apNew(), billNew, eqNew: () => eqNew(), dpNew, rnNew, toNew, backups: editBackups,
  toTab: el => { TO.tab = el.dataset.k; render(); }, toView: el => toView(el.dataset.id), toEdit: el => toEdit(el.dataset.id), toMore: el => toMore(el.dataset.id),
  purOpen: el => purOpen(el.dataset.id),
  purTab: el => { purTab = el.dataset.k; purHistOpen = true; render(); },
  apReview: el => apReview(el.dataset.id), apAll: () => apOpen(),
  apApprove: el => { const a = byId(db.approvals, el.dataset.id); if (a) apAnswer(a, 'approved'); },
  billOpen: el => billOpen(el.dataset.id),
  billPay: el => billPay(el.dataset.id),
  eqOpen: el => eqOpen(el.dataset.id),
  rnOpen: el => rnOpen(el.dataset.id),
  dpHandoff: async el => {
    const d = byId(db.dispatch, el.dataset.id); if (!d) return;
    if (!(await sure('Mark handed off to dispatch?', [`${d.lines.length} call${d.lines.length > 1 ? 's' : ''} from ${fmtDay(d.date)}`], 'Yes'))) return;
    d.handedOff = true; d.handedAt = Date.now(); await saveDb(); render(); toast('✓ Handed off');
  },
  dpDel: async el => {
    const d = byId(db.dispatch, el.dataset.id); if (!d) return;
    const l = d.lines[+el.dataset.i];
    if (!(await sure('Remove this call?', [esc(l.text)], 'Remove'))) return;
    d.lines.splice(+el.dataset.i, 1); if (!d.lines.length) db.dispatch = db.dispatch.filter(x => x !== d);
    await saveDb(); render();
  },
  toDel: async el => {
    const t = byId(db.timeOff, el.dataset.id); if (!t) return;
    if (!(await sure('Remove this time off?', [`${esc(t.who)} · ${fmtDay(t.from)} – ${fmtDay(t.to)}`], 'Remove'))) return;
    db.timeOff = db.timeOff.filter(x => x !== t); await saveDb(); render();
  },
  wdAdd: async () => {
    const inp = document.getElementById('wdAdd'); const t = inp.value.trim(); if (!t) return inp.focus();
    workdayToday().d.extra.push({ id: uid(), text: t }); await saveDb(); render(); document.getElementById('wdAdd')?.focus();
  },
  wdMove: async el => {
    const d = db.workdayDays[el.dataset.day]; const x = d && byId(d.extra, el.dataset.id); if (!x) return;
    d.extra = d.extra.filter(y => y !== x); workdayToday().d.extra.push(x); await saveDb(); render();
  },
  wdTplAdd: async () => {
    const inp = document.getElementById('wdTpl'); const t = inp.value.trim(); if (!t) return inp.focus();
    if (!(await sure('Add to the everyday list?', [esc(t)]))) return;
    db.settings.workday.push({ id: uid(), text: t }); await saveDb(); render();
  },
  wdDel: async el => {
    const w = db.settings.workday[+el.dataset.i];
    if (!(await sure('Remove from the everyday list?', [esc(w.text)], 'Remove'))) return;
    db.settings.workday.splice(+el.dataset.i, 1); await saveDb(); render();
  },
  wdUp: async el => {
    const i = +el.dataset.i; if (!i) return;
    const l = db.settings.workday; [l[i - 1], l[i]] = [l[i], l[i - 1]]; await saveDb(); render();
  },
  setBudget: async () => {
    // owner 2026-12-06: equipment parts = ONE weekly number (kept in equipHigh; equipLow follows it)
    const s = db.settings, eqNow = Number(s.equipHigh) || Number(s.equipLow) || 0;
    const v = await form('Budgets', [
      { name: 'purPct', label: '💵 Spending: % of what was collected that week', type: 'number', required: true, hint: 'Purchase requests, jobsite receipts, bills paid and truck repairs (not payroll, not equipment parts). Example: 15 = 15% of the money collected Friday – Thursday.' },
      { name: 'equip', label: '🔧 Equipment parts: weekly budget', type: 'money', required: true, hint: 'Parts for machines only, Friday – Thursday.' }
    ], { purPct: s.purPct, equip: eqNow });
    if (!v) return;
    v.purPct = Number(v.purPct) || 0; const eq = Number(v.equip) || 0;
    const ch = [];
    if (v.purPct !== Number(s.purPct)) ch.push(`💵 Spending: ${num(s.purPct)}% → <b>${num(v.purPct)}%</b> of collected`);
    if (eq !== eqNow || Number(s.equipLow) !== eq) ch.push(`🔧 Equipment parts: ${money(eqNow)} → <b>${money(eq)}</b> a week`);
    if (!ch.length) return toast('Nothing changed');
    if (!(await sure('Change the budgets?', ch))) return;
    Object.assign(s, { purPct: v.purPct, equipLow: eq, equipHigh: eq }); await saveDb(); render(); toast('✓ Saved');
  },
  download: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' }));
    a.download = 'office-crm-backup-' + today() + '.json'; a.click();
  },
  clearSamples: async () => {
    if (!(await sure('Remove the practice data?', 'Only the made-up examples are removed. Anything you added yourself stays.', 'Remove'))) return;
    ['purchases', 'approvals', 'bills', 'equipment', 'dispatch', 'timeOff', 'renewals'].forEach(k => { db[k] = db[k].filter(x => !x.sample); });
    if (db.settings.backupsSample) { db.settings.backups = {}; delete db.settings.backupsSample; }
    await saveDb(); render(); toast('✓ Practice data removed');
  }
};
document.addEventListener('click', e => {
  if (e.target.closest('a[data-stop]')) return;   // a link inside a clickable card (email / phone) opens itself
  const a = e.target.closest('[data-action]');
  if (a && actions[a.dataset.action]) { e.preventDefault(); actions[a.dataset.action](a); return; }
  const g = e.target.closest('[data-go]');
  if (g) location.hash = g.dataset.go;
  if (document.body.classList.contains('menu-open') && !e.target.closest('.side')) document.body.classList.remove('menu-open');
});
// Workday ticks save instantly
document.addEventListener('change', async e => {
  const id = e.target.dataset?.wd; if (!id) return;
  const { d } = workdayToday();
  if (e.target.checked) d.checked[id] = Date.now(); else delete d.checked[id];
  await saveDb(); render();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'wdAdd') actions.wdAdd();
  if (e.key === 'Enter' && e.target.id === 'wdTpl') actions.wdTplAdd();
});

// ---------- Practice data (removable) ----------
function addSamples() {
  const t = today(), now = Date.now(), ago = n => now - n * 86400000, s = { sample: true };
  const fri = weekStart();
  db.purchases.push(
    { id: uid(), ...s, item: 'Coupling – 2" Camlock', supplier: 'SupplyHouse', partNo: 'CH200', price: 42.5, qty: 1, by: 'Shop', status: 'pending', at: ago(1) },
    { id: uid(), ...s, item: 'Pressure Gauge (0–300 PSI)', supplier: 'Grainger', partNo: '4XM72', price: 36.9, qty: 1, by: 'Shop', status: 'approved', at: ago(2) },
    { id: uid(), ...s, item: 'PVC Ball Valve – 2"', supplier: 'Ferguson', partNo: 'PV200BV', price: 28.75, qty: 1, by: 'Shop', status: 'pending', at: ago(1) },
    { id: uid(), ...s, item: 'Generator – Service Kit', supplier: 'Home Depot Pro', partNo: 'GXK-450', price: 77.99, qty: 1, by: 'Shop', status: 'ordered', at: ago(3), orderedAt: dayOf(fri).getTime() + 36e6 },
    { id: uid(), ...s, item: 'Air filters', supplier: 'Grainger', price: 18, qty: 5, by: 'Shop', status: 'ordered', at: ago(2), orderedAt: dayOf(fri).getTime() + 37e6, equipment: 'Air scrubber #4' },
    { id: uid(), ...s, item: 'Air filters', supplier: 'Grainger', price: 18, qty: 5, by: 'Shop', status: 'received', at: ago(9), orderedAt: ago(9), receivedAt: ago(6) },
    { id: uid(), ...s, item: 'Air filters', supplier: 'Grainger', price: 18, qty: 5, by: 'Shop', status: 'received', at: ago(17), orderedAt: ago(17), receivedAt: ago(14) }
  );
  db.approvals.push(
    { id: uid(), ...s, title: 'Pressure Washer (8 GPM)', kind: 'Purchase', detail: 'Shop equipment', amount: 1250, status: 'pending', askedAt: ago(3) },
    { id: uid(), ...s, title: 'Bulk Fittings Order', kind: 'Purchase', detail: 'Supplies', amount: 432.18, status: 'pending', askedAt: ago(1) },
    { id: uid(), ...s, title: 'Safety Harness Kit (x4)', kind: 'Equipment', detail: 'Equipment', amount: 620, status: 'pending', askedAt: ago(0) }
  );
  db.bills.push(
    { id: uid(), ...s, vendor: 'United Rentals', what: 'Equipment rental', amount: 1240, due: addDays(t, 2), repeat: 'none' },
    { id: uid(), ...s, vendor: 'Pacific Power', what: 'Shop electric', amount: 386.72, due: addDays(t, 3), repeat: 'monthly' },
    { id: uid(), ...s, vendor: 'Waste Management', what: 'Shop service', amount: 162.85, due: addDays(t, 7), repeat: 'monthly' },
    { id: uid(), ...s, vendor: 'Verizon Business', what: 'Phones & internet', amount: 298.4, due: addDays(t, 9), repeat: 'monthly' },
    { id: uid(), ...s, vendor: 'Equipment supplier', what: 'Parts invoice', amount: 650, due: addDays(t, -5), repeat: 'none' }
  );
  db.equipment.push(
    { id: uid(), ...s, name: 'Pressure Washer #3', kind: 'Pressure washer', status: 'repair', note: 'Low pressure – needs service' },
    { id: uid(), ...s, name: 'Trailer – Unit T-04', kind: 'Trailer', status: 'schedule', note: 'Brake lights intermittent' },
    { id: uid(), ...s, name: 'Generator – Shop', kind: 'Generator', status: 'service', note: 'Routine service due (250 hrs)' },
    { id: uid(), ...s, name: 'Dehu #12', kind: 'Dehumidifier', status: 'working' },
    { id: uid(), ...s, name: 'Dehu #14', kind: 'Dehumidifier', status: 'repair', note: 'Not pulling water' },
    { id: uid(), ...s, name: 'Air scrubber #4', kind: 'Air scrubber', status: 'working' }
  );
  const sun = addDays(t, -((dayOf(t).getDay() + 7) % 7) || -7);
  db.dispatch.push({ id: uid(), ...s, date: sun, handedOff: false, lines: [
    { time: '6:14 PM', text: 'Water leak (Acct #7821) – scheduled for Mon, 8:00 AM' },
    { time: '8:47 PM', text: 'No heat (Acct #7790) – urgent, labeled for priority dispatch' },
    { time: '10:32 PM', text: 'Sewer backup (Acct #7818) – technician declined. Follow up Mon morning.' }
  ] });
  db.timeOff.push({ id: uid(), ...s, who: 'My time off', from: addDays(t, 20), to: addDays(t, 24) });
  db.renewals.push(
    { id: uid(), ...s, name: 'General Liability Insurance', expires: addDays(t, 10) },
    { id: uid(), ...s, name: 'Contractor License / CCB', expires: addDays(t, 25) },
    { id: uid(), ...s, name: 'Workers’ Compensation', expires: addDays(t, 45) }
  );
  db.settings.backups = { coverage: 'Dispatch team', purchasing: 'Owner', bills: 'Owner', coi: 'Dispatch team', urgent: 'Dispatch → Owner (if needed)' };
  db.settings.backupsSample = true;
  db.samplesAdded = true;
}

// ---------- Start ----------
document.addEventListener('DOMContentLoaded', async () => {
  if (window.OFFICE_REQ_PAGE) return reqPageStart();                         // a staff member scanned a QR code (requests.js)
  const online = window.officeCloudStart ? await officeCloudStart() : null;   // cloud.js: sign in + the office database
  db = online || (await loadDb()) || {};
  migrate();
  if (!db.samplesAdded) addSamples();
  await saveDb();                                                             // keep a copy on this computer
  wireSearch();
  render();
  window.officeCloudAfter?.();
});

// 🔗 Time off → the ServPlus CRM (owner 2026-11-30: dispatchers see it on the Schedule under Weekend On Call).
// Sends the whole current list (not past; no notes) through office-link → crm-office-link "timeOff" whenever it changed.
// Checked every minute (also catches staff QR requests); the last sent copy is remembered per computer.
let toLinkBusy = false;
async function toLinkPush(force) {
  if (!db || !window.officeCloud?.invoke || toLinkBusy || window.OFFICE_REQ_PAGE) return;
  const list = db.timeOff.filter(t => t.from && t.to && t.to >= today()).sort((a, b) => a.from.localeCompare(b.from))
    .map(t => ({ id: t.id, who: t.who || '', kind: t.kind || '', from: t.from, to: t.to, backup: t.backup || '' }));
  const sig = JSON.stringify(list);
  if (!force && localStorage.getItem('office-to-sent') === sig) return;
  toLinkBusy = true;
  try {
    const r = await window.officeCloud.invoke('office-link', { action: 'timeOff', list });
    if (!r?.error) localStorage.setItem('office-to-sent', sig); else console.warn('Time off link:', r.error);
  } catch (e) { console.warn('Time off link:', e); }
  finally { toLinkBusy = false; }
}
setInterval(() => toLinkPush(), 60000);
setTimeout(() => toLinkPush(), 8000);

// 📜 Time off history (owner 2026-11-30): every time off that is over, newest first, under Coverage & Notes,
// with a filter by employee (that person's count and total days on top).
function toHistHtml(all) {
  const past = all.filter(t => toState(t) === 'past');
  const names = [...new Set(past.map(t => (t.who || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (TO.who && !names.includes(TO.who)) TO.who = '';
  const list = past.filter(t => !TO.who || (t.who || '').trim() === TO.who).sort((a, b) => b.from.localeCompare(a.from));
  const total = list.reduce((s, t) => s + toDays(t), 0);
  return `<div class="to-sec to-hist"><div class="to-sec-head"><span class="to-sec-ico">${TO_ICO_CAL}</span><h2>Time off history</h2></div>
    <select class="to-hist-who" data-to-who><option value="">All employees</option>${names.map(n => `<option ${n === TO.who ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
    ${list.length ? `<div class="to-hist-sum">${list.length} time${list.length === 1 ? '' : 's'} off · <b>${total} day${total === 1 ? '' : 's'}</b>${TO.who ? '' : ' in all'}</div>` : ''}
    <div class="to-hist-list">${list.map(t => `<div class="to-hist-row" data-action="toView" data-id="${t.id}">
      <div class="to-hist-who-n">${esc(t.who || '—')}</div>
      <div><b>${toRange(t)}</b> · ${toDays(t)} day${toDays(t) === 1 ? '' : 's'}</div>
      ${t.kind ? `<div class="muted small">${esc(t.kind)}</div>` : ''}</div>`).join('') || '<div class="small muted">No finished time off yet.</div>'}</div></div>`;
}
document.addEventListener('change', e => { const s = e.target.closest?.('[data-to-who]'); if (!s) return; TO.who = s.value; render(); });
// 📍 An address → a map link (Apple Maps on iPhone / iPad, Google Maps elsewhere), opens in a new tab
function mapHref(a) { const q = encodeURIComponent(String(a || '').trim()); return /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'https://maps.apple.com/?q=' + q : 'https://www.google.com/maps/search/?api=1&query=' + q; }

// 🚚 Approved for pick up (owner 2026-12-02: "sometimes the office doesn't get it and wants the guy to go get it himself;
// sometimes it's ordered and sometimes the office picks it up"): the office says where to get it; the address comes
// from the supplier's contact (a typed address goes on that contact when it has none). The guys see "🚚 Approved to go
// get it" on the supplies QR page's Check status / Picked up with the place, address (map link), number and note.
// p.pickup = { store, address, phone, who, note, at, by }; the request stays Approved until someone picks it up.
function purSupContact(name) { return name ? (typeof contacts === 'function' ? contacts() : db.contacts || []).find(c => c.section === 'suppliers' && norm(ctTitle(c)) === norm(name)) : null; }
function pfPickupSide(bg, p, onDone) {
  pfSideClose(bg);
  const k = p.pickup || {}, store = k.store || p.supplier || '', c = purSupContact(store);
  const inp = (name, label, val, extra = '') => `<label class="pfd-f"><span>${label}</span><input name="${name}" value="${esc(val ?? '')}" ${extra}></label>`;
  const dr = document.createElement('div'); dr.className = 'pf-drawer'; dr.setAttribute('role', 'dialog');
  dr.innerHTML = `<div class="pfd-head"><b>🚚 Approved for pick up</b><button class="modal-x" data-pf-side-x>✕</button></div>
    <div class="pfd-body"><div class="pfd-sum"><b>${esc(p.item)}</b>${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''}<div class="muted small">The guys see this on the supplies QR page as “🚚 Approved to go get it”, with where to go.</div></div>
      ${inp('store', 'Where to pick it up *', store, 'list="pfdSupList" placeholder="Store or supplier"')}<datalist id="pfdSupList">${pfSuppliers().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
      ${inp('address', 'Address', k.address || c?.address || '', 'placeholder="Fills in from the contact"')}<div class="pfd-hint" data-pfd-addr></div>
      ${inp('phone', 'Their number', k.phone || c?.phone || '', 'placeholder="Optional"')}
      ${inp('who', 'Who should go get it', k.who || '', 'placeholder="Optional, anyone if empty"')}
      <label class="pfd-f"><span>Note for the guy</span><textarea name="note" rows="3" placeholder="e.g. It’s under ServPlus, order #12345. Pickup desk in the back.">${esc(k.note || '')}</textarea></label>
      ${p.pickup ? '<button type="button" class="pf-del" data-pfd-off>Take it off pick up</button>' : ''}<div class="pfd-err"></div></div>
    <div class="pfd-foot"><button class="btn" data-pf-side-x>Cancel</button><button class="btn pick" data-pfd-go>🚚 ${p.pickup ? 'Save pick-up' : 'Approve for pick up'}</button></div>`;
  bg.appendChild(dr); bg.classList.add('pf-side-on');
  const el = n => dr.querySelector(`[name="${n}"]`), hint = dr.querySelector('[data-pfd-addr]');
  let autoA = el('address').value, autoP = el('phone').value;
  const showHint = () => { const ct = purSupContact(el('store').value.trim()); hint.textContent = !ct ? (el('store').value.trim() ? 'Not in Contacts yet. Type the address here.' : '') : ct.address ? `From ${ctTitle(ct)} in Contacts` : `${ctTitle(ct)} has no address in Contacts yet. What you type here is saved there.`; };
  el('store').addEventListener('input', () => {
    const ct = purSupContact(el('store').value.trim());
    if (el('address').value === autoA) { autoA = ct?.address || ''; el('address').value = autoA; }
    if (el('phone').value === autoP) { autoP = ct?.phone || ''; el('phone').value = autoP; }
    showHint();
  });
  showHint();
  dr.querySelector('[data-pfd-off]')?.addEventListener('click', () => onDone({ off: true }));
  dr.querySelector('[data-pfd-go]').addEventListener('click', () => {
    if (!el('store').value.trim()) { dr.querySelector('.pfd-err').textContent = 'Type where to pick it up.'; return el('store').focus(); }
    onDone({ store: el('store').value.trim(), address: el('address').value.trim(), phone: el('phone').value.trim(), who: el('who').value.trim(), note: dr.querySelector('[name="note"]').value.trim() });
  });
  setTimeout(() => el(store ? 'note' : 'store')?.focus(), 60);
}
async function purSetPickup(p, v) {
  if (v.off) { delete p.pickup; await saveDb(); render(); toast('Taken off pick up'); return; }
  p.pickup = { ...v, at: Date.now(), by: window.officeCloud?.name?.() || 'Office' };
  if (!p.supplier) p.supplier = v.store;
  const c = purSupContact(v.store);
  if (c && !c.address && v.address) c.address = v.address;        // the contact learns the address once
  if (c && !c.phone && v.phone) c.phone = v.phone;
  await saveDb(); render(); toast('🚚 Approved for pick up at ' + v.store);
}

// 🔒 The CRM never gets replaced (owner 2026-12-05): ANY link to another site opens in a new tab / window, wherever it is
// (bill files, contacts, purchase requests…), even one drawn without target="_blank". mailto: / tel: are left alone.
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0) return;
  const a = e.target.closest?.('a[href]'); if (!a) return;
  let u; try { u = new URL(a.getAttribute('href'), location.href); } catch { return; }
  if (!/^https?:$/.test(u.protocol) || u.origin === location.origin) return;
  e.preventDefault();
  const w = window.open(u.href, '_blank');   // ('noopener' would make it always answer null)
  if (w) try { w.opener = null; } catch { /* other site */ }
  if (w === null && typeof toast === 'function') toast('Pop-up blocked: allow pop-ups for the CRM to open ' + u.hostname);
}, true);
