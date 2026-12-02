/* 🔧 Equipment repair (owner 2026-11-30: "easy and trackable for everyone, less back and forth").
   One machine = one record in db.equipment { id, name, kind, serial, brand, model, photo, status }.
   status 'repair' = broken (open repair), 'working' = fine. The open repair lives on the machine:
     repairId, brokeAt, brokeBy, note (what's wrong), notes [{ at, by, text, photo }], review (made from a QR report,
     the office should check the name / serial). Marking it fixed copies the repair into e.repairs (history:
     { id, brokeAt, brokeBy, note, notes, fixedAt, fixedBy, fixedWhat, tested, days, cost, partIds }) and keeps
     fixedAt / fixedBy / fixedWhat on the machine for the Fixed column.
   PARTS are db.purchases with equipId + repairId (owner 2026-12-02: kept OFF the Purchase Requests page, purShop), so they still count in the $500 shop
   budget; the office manager orders them in the machine file. Ordering one asks the expected delivery
   date (p.eta). Arrived = received (receivedBy); wrong / damaged = p.problem.
   Which column a machine is in is WORKED OUT, never typed: Broken = no part ordered yet, Waiting on parts = a part
   ordered or here, Fixed = fixed in the last 30 days. "Late" = ordered and past its date, worked out when looked at.
   The shop's ONE QR code (type "shop") opens the shop page (no login, name typed once): Report broken, Request a
   part, Check status (Part arrived), Mark fixed. What they send waits in db.qrIn and an office computer files it
   (qrShopFile); the shop page reads the board straight from the server (office-request action "shop"). */

const EQ_KINDS = ['Air mover', 'Dehumidifier', 'Air scrubber', 'Extractor', 'Generator', 'Pressure washer', 'Trailer', 'Other'];
const EQ_FIXED_DAYS = 30;
function eqIsOpen(e) { return ['repair', 'schedule', 'shop'].includes(e.status); }
function eqDay(s) { return s ? fmtDay(s, dayOf(s).getFullYear() !== new Date().getFullYear()) : '—'; }
function eqDaysOut(from, to) { if (!from) return 0; return Math.max(0, Math.round((dayOf(to || today()) - dayOf(from)) / 864e5)); }
function eqDaysTxt(n) { return n === 1 ? '1 day' : n + ' days'; }
function eqIdLine(e) { return [e.kind, e.serial ? 'S/N ' + e.serial : ''].filter(Boolean).join(' · '); }

// ---------- The board: the same math for the office page and the shop's QR page ----------
// d = { equipment, purchases } (db, or what the server sent)
function eqBoardParts(d, e, rid = e.repairId) { return (d.purchases || []).filter(p => p.equipId === e.id && p.repairId === rid && p.status !== 'declined'); }
// One part's state: asked (waiting on the office) / ordered / late / nodate / here / problem
function eqPartState(p) {
  if (p.sent) return { k: 'sent', label: 'Sent · the office will see it', cls: 'gry' };
  if (p.problem) return { k: 'problem', label: p.problem === 'damaged' ? 'Came damaged' : 'Wrong part', cls: 'red' };
  if (p.status === 'received') return { k: 'here', label: 'Here' + (p.receivedAt ? ' · ' + fmtWhen(p.receivedAt) : ''), cls: 'grn' };
  if (p.status === 'ordered') {
    if (!p.eta) return { k: 'nodate', label: 'Ordered · no date yet', cls: 'amb' };
    if (p.eta < today()) return { k: 'late', label: 'Late · was ' + fmtDay(p.eta), cls: 'red' };
    return { k: 'ordered', label: 'Ordered · coming ' + fmtDay(p.eta), cls: '' };
  }
  if (p.status === 'owner') return { k: 'asked', label: 'Waiting on the owner', cls: 'amb' };
  if (p.status === 'approved') return { k: 'asked', label: 'Approved · to order', cls: 'amb' };
  return { k: 'asked', label: 'Asked for · not ordered yet', cls: 'amb' };
}
function eqCol(d, e) {
  if (!eqIsOpen(e)) return e.fixedAt && eqDaysOut(e.fixedAt) <= EQ_FIXED_DAYS ? 'fixed' : '';
  const ps = eqBoardParts(d, e);
  if (ps.some(p => ['ordered', 'received'].includes(p.status) || p.problem)) return 'waiting';
  // owner 2026-12-01: 4 sections. Parts asked for but not bought yet = their own "Needs parts bought" column
  return ps.some(p => !p.sent && ['pending', 'approved', 'owner'].includes(p.status)) ? 'buy' : 'broken';
}
function eqReady(d, e) { const ps = eqBoardParts(d, e).filter(p => !p.sent); return ps.length > 0 && ps.every(p => p.status === 'received' && !p.problem); }
function eqCost(d, e, rid) { return eqBoardParts(d, e, rid).reduce((a, p) => a + purTotal(p), 0); }

// ---------- Office: the Equipment page ----------
function eqNeeds() {
  const ps = db.purchases.filter(p => p.equipId && p.status !== 'declined');
  const mOf = p => byId(db.equipment, p.equipId);
  const out = [];
  const add = (n, txt, list) => n && out.push({ txt: `${n} ${txt}`, list });
  const order = ps.filter(p => ['pending', 'approved'].includes(p.status) && mOf(p) && eqIsOpen(mOf(p)));
  add(order.length, order.length === 1 ? 'part to order' : 'parts to order', order.map(p => [mOf(p), p]));
  const late = ps.filter(p => !p.problem && eqPartState(p).k === 'late');
  add(late.length, late.length === 1 ? 'delivery late' : 'deliveries late', late.map(p => [mOf(p), p]));
  const nod = ps.filter(p => !p.problem && eqPartState(p).k === 'nodate');
  add(nod.length, nod.length === 1 ? 'order has no date' : 'orders have no date', nod.map(p => [mOf(p), p]));
  const bad = ps.filter(p => p.problem && p.status !== 'received');
  add(bad.length, bad.length === 1 ? 'wrong / damaged part' : 'wrong / damaged parts', bad.map(p => [mOf(p), p]));
  const use = db.purchases.filter(p => p.equipId && eqUseTodo(p));
  add(use.length, use.length === 1 ? 'part to send back or cancel' : 'parts to send back or cancel', use.map(p => [mOf(p), p]));
  const rev = db.equipment.filter(e => e.review && eqIsOpen(e));
  add(rev.length, rev.length === 1 ? 'new machine to check' : 'new machines to check', rev.map(e => [e, null]));
  return out;
}
// 👀 Watching: good to know, nothing to do (owner 2026-11-30: "act" vs "just know")
function eqWatching() {
  const ps = db.purchases.filter(p => p.equipId && p.status !== 'declined' && !p.problem);
  const mOf = p => byId(db.equipment, p.equipId);
  const out = [];
  const add = (n, txt, list) => n && out.push({ txt: `${n} ${txt}`, list });
  const own = ps.filter(p => p.status === 'owner');
  add(own.length, own.length === 1 ? 'part waiting on the owner' : 'parts waiting on the owner', own.map(p => [mOf(p), p]));
  const week = addDays(today(), 7);
  const soon = ps.filter(p => p.status === 'ordered' && p.eta && p.eta >= today() && p.eta <= week).sort((a, b) => a.eta.localeCompare(b.eta));
  add(soon.length, soon.length === 1 ? 'part arriving this week' : 'parts arriving this week', soon.map(p => [mOf(p), p]));
  const ready = db.equipment.filter(e => eqIsOpen(e) && eqReady(db, e));
  add(ready.length, ready.length === 1 ? 'machine ready for the shop to fix' : 'machines ready for the shop to fix', ready.map(e => [e, null]));
  return out;
}
function eqPartLine(p, office) {
  const st = eqPartState(p);
  return `<div class="eqp ${st.k === 'late' || st.k === 'problem' ? 'eqp-bad' : ''}"><span class="eqp-t">📦 ${esc(p.item)}${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''}</span>
    <span class="pill ${st.cls}">${esc(st.label)}</span>${office && purTotal(p) ? ` <span class="muted small">${money(purTotal(p))}</span>` : ''}</div>`;
}
// A tile on the Equipment page (owner 2026-12-01, from their mock-up: small picture, status, problem, stage box)
const EQ_KIND_ICO = { 'Air mover': '🌀', 'Dehumidifier': '💧', 'Air scrubber': '🌬', 'Extractor': '🧽', 'Generator': '⚡', 'Pressure washer': '🚿', 'Trailer': '🚚' };
function eqPicHtml(e, cls) { return e.photo ? `<img class="${cls}" ${picAttr(e.photo)} alt="">` : `<div class="${cls} eqk-ico">${EQ_KIND_ICO[e.kind] || '🔧'}</div>`; }
// Where the repair stands, in words: { k, stage, title, sub }
function eqStage(e) {
  const ps = eqBoardParts(db, e).filter(p => !p.sent), names = l => l.map(p => p.item).join(', ');
  const n = (l, w) => `${l.length} part${l.length > 1 ? 's' : ''} ${w} (${names(l)})`;
  const bad = ps.filter(p => p.problem), late = ps.filter(p => !p.problem && eqPartState(p).k === 'late');
  const own = ps.filter(p => p.status === 'owner'), ask = ps.filter(p => ['pending', 'approved'].includes(p.status));
  const ord = ps.filter(p => p.status === 'ordered' && !p.problem);
  if (!ps.length) return { k: 'gry', stage: 'Waiting for inspection', title: 'Waiting for inspection', sub: 'The shop services it or asks for a part' };
  if (bad.length) return { k: 'red', stage: 'Part came wrong or damaged', title: 'Wrong or damaged part', sub: n(bad, 'to replace') };
  if (late.length) return { k: 'red', stage: 'Waiting for delivery', title: 'Delivery late', sub: n(late, 'late') };
  if (ask.length) return { k: 'amb', stage: 'Needs part ordered', title: 'Needs ordering', sub: n(ask, 'requested') };
  if (own.length) return { k: 'amb', stage: 'Waiting on the owner', title: 'Waiting on the owner', sub: n(own, 'to approve') };
  if (ord.length) { const eta = ord.map(p => p.eta).filter(Boolean).sort().pop(); return { k: 'blu', stage: 'Waiting for delivery', title: eta ? 'Coming ' + fmtDay(eta) : 'Ordered · no date yet', sub: n(ord, 'ordered') }; }
  return { k: 'grn', stage: 'Ready to fix', title: 'All parts here', sub: 'Ready for the shop to fix' };
}
const EQ_STAGE_ICO = { gry: '🔍', red: '⚠', amb: '🛒', blu: '🚚', grn: '✓' };
function eqTile(e, col) {
  const id = e.serial ? `<div class="eqk-sn">▥ Serial #: ${esc(e.serial)}</div>` : `<div class="eqk-sn">${esc(e.kind || '')}</div>`;
  const top = (badge) => `<div class="eqk-top">${eqPicHtml(e, 'eqk-pic')}<div class="eqk-main"><div class="eqk-name">${esc(e.name)}</div>${id}${e.review ? '<span class="pill amb">Check name</span>' : ''}</div>${badge}</div>`;
  if (col === 'fixed') {
    const reps = e.repairs || [], r = reps[reps.length - 1] || {}, n = reps.length;
    return `<div class="eqk eqk-fixed click" data-action="eqOpen" data-id="${e.id}">${top(`<div class="eqk-badge grn"><b>✓ Fixed</b><span>${eqDay(e.fixedAt)}</span></div>`)}
      <div class="eqk-line"><b>Fixed:</b> ${esc(e.fixedWhat || '—')}</div>
      <div class="eqk-line"><b>By:</b> ${esc(e.fixedBy || '—')}${r.tested || e.tested ? ' · tested ✓' : ''}</div>
      <div class="eqk-line muted">${r.cost ? money(r.cost) + ' · ' : ''}${eqDaysTxt(r.days || 0)} out${n >= 2 ? ` · <b>${n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th'} repair</b>` : ''}</div>
      <button class="eqk-btn">📄 View file</button></div>`;
  }
  const s = eqStage(e), days = eqDaysOut(e.brokeAt);
  return `<div class="eqk eqk-${col} click" data-action="eqOpen" data-id="${e.id}">${top(`<div class="eqk-badge ${col === 'broken' ? 'red' : 'amb'}"><b>${col === 'broken' ? '🔧 Broken' : col === 'buy' ? '🛒 Buy parts' : '📦 Parts'}</b><span>${eqDaysTxt(days)} out</span></div>`)}
${eqAgainHtml(e)}    <div class="eqk-line"><b>Problem:</b> ${esc(e.note || '—')}</div>
    <div class="eqk-line"><b>Repair stage:</b> ${esc(s.stage)}</div>
    <div class="eqk-stage ${s.k}"><span class="eqk-si">${EQ_STAGE_ICO[s.k]}</span><div><b>${esc(s.title)}</b><span>${esc(s.sub)}</span></div><span class="eqk-ar">›</span></div>
    <button class="eqk-btn">📄 ${eqBoardParts(db, e).length ? 'View request' : 'View file'}</button></div>`;
}
views.shop = {
  html() {
    const cols = { broken: [], buy: [], waiting: [], fixed: [] };
    // The 4th column (2026-12-01) goes right after Broken in a box order saved before it existed
    const lo = db.settings?.layout?.shop?.order;
    if (lo?.length && !lo.includes('Needs parts bought')) { const i = lo.indexOf('Broken'); lo.splice(i < 0 ? 0 : i + 1, 0, 'Needs parts bought'); }
    db.equipment.forEach(e => { const c = eqCol(db, e); if (c) cols[c].push(e); });
    cols.buy.sort((a, b) => (a.brokeAt || '').localeCompare(b.brokeAt || ''));
    cols.broken.sort((a, b) => (a.brokeAt || '').localeCompare(b.brokeAt || ''));
    const lateOf = e => eqBoardParts(db, e).some(p => eqPartState(p).k === 'late') ? 1 : 0;
    cols.waiting.sort((a, b) => eqReady(db, b) - eqReady(db, a) || lateOf(b) - lateOf(a) || (a.brokeAt || '').localeCompare(b.brokeAt || ''));
    cols.fixed.sort((a, b) => (b.fixedAt || '').localeCompare(a.fixedAt || ''));
    const needs = eqNeeds();
    const bar = needs.length ? `<button class="eq-needs" data-action="eqNeeds">⚠ <b>Needs you:</b> ${needs.map(n => esc(n.txt)).join(' · ')} <span>›</span></button>`
      : '<div class="eq-needs ok">✓ Nothing waiting on you</div>';
    const watch = eqWatching();
    const wline = watch.length ? `<button class="eq-watch" data-action="eqWatch">👀 <b>Watching</b> (nothing to do): ${watch.map(n => esc(n.txt)).join(' · ')} <span>›</span></button>` : '';
    const col = (k, ico, name, cls, empty) => `<div class="card eq-col">${cardHead(ico, name, `<span class="pill ${cls}">${cols[k].length}</span>`)}
      ${cols[k].map(e => eqTile(e, k)).join('') || `<div class="empty">${empty}</div>`}</div>`;
    return `<div class="page-head"><h1>🔧 Equipment</h1><span style="flex:1"></span><button class="btn" data-action="eqFind">🔎 Find a machine</button><button class="btn" data-action="manWin">📘 Owner manuals</button><button class="btn" data-action="eqQr">🖨 Print QR code</button><button class="btn pri" data-action="eqNew">+ Broken equipment</button></div>
      <div class="eq-toprow">${bar}${wline}</div>${eqSitesHtml()}
      <div class="eq-cols">${col('broken', '🔴', 'Broken', 'red', 'Nothing broken.')}${col('buy', '🛒', 'Needs parts bought', 'amb', 'No parts to buy.')}${col('waiting', '📦', 'Waiting on parts', 'amb', 'No parts bought and on the way.')}${col('fixed', '🟢', `Fixed (last ${EQ_FIXED_DAYS} days)`, 'grn', 'Nothing fixed lately.')}</div>
      <div class="small muted" style="margin-top:8px">Parts are ordered right here in each machine’s file (not on Purchase Requests); they still count in the weekly shop budget. The shop uses one QR code to report broken equipment, ask for parts, say a part arrived and mark it fixed.</div>`;
  }
};

// A plain window that redraws itself (the machine file, lists)
function eqWin(title, draw, cls = '', side) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal eq-win ${cls}${side ? ' has-side' : ''}" role="dialog"><div class="modal-head"><button class="modal-x" data-x title="Back">‹</button><h3>${esc(title)}</h3><button class="modal-x" data-x>✕ Close</button></div>${side ? '<div class="modal-split"><div class="modal-body"></div><aside class="modal-side"></aside></div>' : '<div class="modal-body"></div>'}</div>`;
  const body = bg.querySelector('.modal-body');
  const close = () => { bg.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape' && modalRoot().lastElementChild === bg) close(); };
  document.addEventListener('keydown', key);
  bg.addEventListener('click', e => { if (e.target.closest('[data-x]') || e.target === bg) close(); });
  const w = { bg, close, redraw: () => { if (bg.isConnected) { body.innerHTML = draw(w); window.fillDocPreviews?.(bg); } } };
  if (side) { const box = bg.querySelector('.modal-side'); const sd = () => { box.innerHTML = side.html(); side.wire?.(box, null, sd); }; sd(); }
  modalRoot().appendChild(bg); w.redraw();
  return w;
}
function eqNeedsWin(watch) {
  eqWin(watch ? '👀 Watching (nothing to do)' : 'Needs you', () => {
    const needs = watch ? eqWatching() : eqNeeds();
    if (!needs.length) return `<div class="empty">${watch ? 'Nothing to watch right now.' : '✓ Nothing waiting on you.'}</div>`;
    const sub = (e, p) => p ? esc(eqPartState(p).label) + (purTotal(p) ? ' · ' + money(purTotal(p)) : '')
      : watch ? 'All parts are here. The shop fixes it and marks it fixed.' : 'Reported from the shop as “' + esc(e.name) + '”: check the name and serial';
    return needs.map(n => `<div class="eq-nh">${esc(n.txt)}</div>${n.list.map(([e, p]) => `<div class="row click" data-action="${p ? 'purOpenEq' : 'eqOpen'}" data-id="${p ? p.id : e.id}">
      <div class="row-main"><div class="row-t">${esc(e?.name || p?.equipment || '')}${p ? ' · 📦 ' + esc(p.item) : ''}</div><div class="row-s">${sub(e, p)}</div></div><span class="muted">›</span></div>`).join('')}`).join('');
  });
}

// ---------- The machine file ----------
const eqWins = new Set();
function eqRedrawAll() { eqWins.forEach(w => w.bg.isConnected ? w.redraw() : eqWins.delete(w)); }
// The machine file, laid out as cards (owner 2026-12-01, from their mock-up: "this looks like data entry"):
// left = the machine, its status, the repair timeline; right = parts (each with its own buttons), notes, history.
const eqMenus = new Set();   // part cards with their ⋯ menu open
function eqWhen(t) { return t ? (typeof t === 'number' ? fmtWhen(t) : eqDay(t)) : ''; }
// The repair as steps, worked out from what happened (nothing typed)
function eqSteps(src) {
  const ps = src.parts.filter(p => !p.sent && p.status !== 'declined');
  const has = ps.length > 0, fixed = !!src.fixedAt;
  const all = f => has && ps.every(f);
  const by = (when, who) => [when, who].filter(Boolean).join(' · ');
  const first = (k) => ps.map(p => p[k]).filter(Boolean).sort()[0];
  const orderedAll = all(p => ['ordered', 'received'].includes(p.status));
  const hereAll = all(p => p.status === 'received' && !p.problem);
  const owner = ps.some(p => p.status === 'owner');
  const late = ps.some(p => eqPartState(p).k === 'late'), bad = ps.some(p => p.problem);
  const eta = ps.filter(p => p.status === 'ordered' && p.eta).map(p => p.eta).sort().pop();
  // Two paths (owner 2026-12-01): reported → waiting for inspection → either just serviced → fixed,
  // or it needs a part → part requested → purchase → ordered → arrived → fixed.
  const rep = { t: 'Broken equipment reported', s: 'Someone scans the QR code and says what’s wrong.', done: true, who: by(eqDay(src.brokeAt), src.brokeBy) };
  const insp = { t: has || fixed ? 'Inspected' : 'Waiting for inspection', s: has ? 'The shop looked at it: it needs a part.' : fixed ? 'The shop looked at it: no part needed.' : 'The shop looks at it, then services it or asks for a part.', done: has || fixed };
  const fix = { t: 'Fixed · back in service', s: has ? 'The shop fixes it, tests it and marks it fixed.' : 'Serviced, tested and marked fixed.', done: fixed, who: fixed ? by(eqDay(src.fixedAt), src.fixedBy) + (src.tested ? ' · tested ✓' : '') : '' };
  const steps = has ? [rep, insp,
    { t: 'Part requested', s: 'The shop asks for the part it needs.', done: true, who: by(eqWhen(first('at')), ps[0].by) },
    { t: 'Waiting for purchase', s: owner ? 'Waiting on the owner to say yes.' : 'The office manager approves and buys the part.', done: orderedAll, who: orderedAll ? by(eqWhen(first('orderedAt')), '') : '' },
    { t: 'Part ordered · waiting for delivery', s: bad ? '⚠ A part came wrong or damaged.' : late ? '⚠ The delivery is late.' : eta ? 'Coming ' + fmtDay(eta) + '.' : 'Tracking the order and the delivery date.', done: hereAll, warn: bad || late, who: hereAll ? by(eqWhen(first('receivedAt')), ps.find(p => p.receivedBy)?.receivedBy) : '' },
    { t: 'Part arrived · ready to fix', s: 'The shop is told the part is here.', done: fixed, who: '' },
    fix]
    : [rep, insp, { fork: true, done: fixed, t: fixed ? 'Serviced · no parts needed' : 'No part needed? It goes straight to fixed.', s: fixed ? '' : 'Needs a part? Request one and the part steps show up here.' }, fix];
  const cur = steps.findIndex(x => !x.done && !x.fork);
  steps.forEach((x, i) => { x.cur = i === cur; });
  return steps;
}
function eqTimelineHtml(src) {
  let n = 0;
  return `<div class="eqt">${eqSteps(src).map(x => {
    if (x.fork) return `<div class="eqt-step eqt-fork${x.done ? ' done' : ''}"><div class="eqt-dot">↓</div><div class="eqt-txt"><div class="eqt-t">${esc(x.t)}</div>${x.s ? `<div class="eqt-s">${esc(x.s)}</div>` : ''}</div></div>`;
    n++;
    return `<div class="eqt-step ${x.done ? 'done' : x.cur ? 'cur' : ''}${x.warn ? ' warn' : ''}">
    <div class="eqt-dot">${x.done ? '✓' : n}</div>
    <div class="eqt-txt"><div class="eqt-t">${n}. ${esc(x.t)}${x.cur ? ' <span class="eqt-now">Current step</span>' : ''}</div>
      <div class="eqt-s">${esc(x.s)}</div>${x.who ? `<div class="eqt-who">${esc(x.who)}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
}
// A tracking number as a tap-to-track link (owner 2026-12-01: "the shop guy can track it himself from the QR code")
function trackUrl(n) {
  const t = String(n || '').replace(/s+/g, '');
  if (/^1Z[0-9A-Z]{16}$/i.test(t)) return 'https://www.ups.com/track?tracknum=' + t;
  if (/^TBA/i.test(t)) return 'https://track.amazon.com/tracking/' + t;
  if (/^9d{19,21}$/.test(t)) return 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + t;
  if (/^(d{12}|d{15})$/.test(t)) return 'https://www.fedex.com/fedextrack/?trknbr=' + t;
  return 'https://www.google.com/search?q=' + encodeURIComponent('track package ' + t);
}
function trackLink(n) { return n ? `<a href="${esc(trackUrl(n))}" target="_blank" rel="noopener">${esc(n)} ↗</a>` : ''; }
function eqPartCard(e, p) {
  const st = eqPartState(p);
  const toOrder = ['pending', 'approved'].includes(p.status) && !p.sent;
  const pill = p.sent ? st.label : toOrder ? 'Needs ordering' : st.label;
  const cls = toOrder ? 'amb' : st.cls || 'blu';
  let main = '';
  if (toOrder) main = `<button class="btn pri" data-eqf="p-order" data-id="${p.id}">🛒 Order part</button>`;
  else if (p.status === 'ordered' && p.problem) main = `<button class="btn pri" data-eqf="p-order" data-id="${p.id}">🛒 Ordered a new one</button>`;
  else if (p.status === 'ordered') main = `<button class="btn pri" data-eqf="arrived" data-id="${p.id}">📦 Part arrived</button>`;
  const link = p.link ? `<a class="btn" href="${esc(p.link)}" target="_blank" rel="noopener">↗ Open purchase link</a>` : '';
  const menu = [['p-edit', '✏️ Edit the request']];
  if (p.status === 'ordered' && !p.problem) menu.push(['p-order', '📅 Change date / tracking #']);
  if (['ordered', 'received'].includes(p.status)) menu.push(['p-bad', '⚠ Wrong or damaged']);
  if (p.status === 'pending') menu.push(['p-owner', '👤 Send to owner']);
  if (toOrder) menu.push(['p-store', '🏪 Bought it at the store'], ['p-decline', '✗ Decline']);
  if (eqUseTodo(p)) menu.unshift(['p-usedone', p.shopUse === 'notneeded' ? '✓ Done · it was cancelled' : '✓ Done · it was sent back']);
  const cost = purTotal(p);
  const extra = [p.partNo ? 'Part # ' + esc(p.partNo) : '', p.supplier ? 'From ' + ctFileLink(p.supplier) : '', p.eta && p.status === 'ordered' ? '📅 Coming ' + fmtDay(p.eta, true) : '', p.tracking && p.status === 'ordered' ? '🚚 Tracking ' + trackLink(p.tracking) : '',
    p.status === 'received' ? '✓ Here ' + eqWhen(p.receivedAt) + (p.receivedBy ? ' · ' + esc(p.receivedBy) : '') : ''].filter(Boolean).join(' · ');
  return `<div class="eqpc st-${st.k}${eqMenus.has(p.id) ? ' menu-on' : ''}${toOrder ? ' st-order' : ''}">
    <div class="eqpc-top">${p.photo ? `<img class="eqpc-pic" ${picAttr(p.photo)}>` : '<div class="eqpc-pic eqpc-ico">📦</div>'}
      <div class="eqpc-main"><div class="eqpc-name">${esc(p.item)}</div><div class="eqpc-for">🔧 For: ${esc(e.name)}</div>${p.note ? `<div class="eqpc-note">${esc(p.note)}</div>` : ''}</div>
      <span class="pill ${cls}">${esc(pill)}</span></div>
    ${p.problem ? `<div class="eqpc-warn">⚠ ${p.problem === 'damaged' ? 'Came damaged' : 'Wrong part'}${p.problemBy ? ' · ' + esc(p.problemBy) : ''}${p.problemNote ? ': ' + esc(p.problemNote) : ''}</div>` : ''}
    <div class="eqpc-grid"><div><span>Quantity</span><b>${num(p.qty || 1)}</b></div>
      <div><span>Requested</span><b>📅 ${eqWhen(p.at) || '—'}</b>${p.by ? `<small>by ${esc(p.by)}</small>` : ''}</div>
      <div><span>${['ordered', 'received'].includes(p.status) ? 'Cost' : 'Estimated cost'}</span><b>${cost ? money(cost) : '—'}</b>${Number(p.qty) > 1 && p.price ? `<small>${money(p.price)} each</small>` : ''}</div></div>
    ${p.shopUse ? `<div class="eqpc-use${eqUseTodo(p) ? ' todo' : ''}">🔧 Shop: ${esc(EQ_USE_TXT[p.shopUse] || '')}${p.shopUseBy ? ' · ' + esc(p.shopUseBy) : ''}${p.useDone ? ' · ✓ done' : ''}</div>` : ''}
    ${extra ? `<div class="eqpc-extra">${extra}</div>` : ''}
    <div class="eqpc-btns">${main}${link}<button class="btn eqpc-more" data-eqf="p-menu" data-id="${p.id}" title="More">⋯</button></div>
    <div class="eqpc-menu">${menu.map(([k, l]) => `<button data-eqf="${k}" data-id="${p.id}">${l}</button>`).join('')}</div>
  </div>`;
}
function eqFileHtml(e) {
  const open = eqIsOpen(e), ps = open ? eqBoardParts(db, e) : [];
  const hist = (e.repairs || []).slice().reverse(), last = hist[0];
  const tot = hist.reduce((a, r) => a + (Number(r.cost) || 0), 0), days = hist.reduce((a, r) => a + (Number(r.days) || 0), 0);
  const out = eqDaysOut(e.brokeAt), ready = open && eqReady(db, e), waiting = open && eqCol(db, e) === 'waiting';
  const status = !open ? `<div class="eqf-status ok"><b>✓ Working</b>${e.fixedAt ? `<span>Fixed ${eqDay(e.fixedAt)}</span>` : '<span>In service</span>'}</div>`
    : ready ? `<div class="eqf-status ready"><b>✓ Ready to fix</b><span>All parts are here</span><span>📅 ${eqDaysTxt(out)} out of service</span></div>`
    : `<div class="eqf-status ${waiting ? 'wait' : 'bad'}"><b>${waiting ? '📦 Waiting on parts' : '🔧 Broken'}</b><span>📅 ${eqDaysTxt(out)} out of service</span></div>`;
  const facts = open
    ? [['📅', 'Reported', eqDay(e.brokeAt) + (e.brokeBy ? ' by ' + esc(e.brokeBy) : '')], ['⚠', 'Problem', esc(e.note || '—')], ['🏷', 'Repair cost (est.)', money(eqCost(db, e))], ['💰', 'Spent in all', money(tot + eqCost(db, e)) + (hist.length ? `<small>${hist.length} past repair${hist.length > 1 ? 's' : ''} + this one</small>` : '')]]
    : [['🔁', 'Repairs', String(hist.length)], ['⏱', 'Days out in all', String(days)], ['💰', 'Spent in all', money(tot)]];
  const src = open ? { brokeAt: e.brokeAt, brokeBy: e.brokeBy, parts: ps }
    : last ? { brokeAt: last.brokeAt, brokeBy: last.brokeBy, parts: (last.partIds || []).map(id => byId(db.purchases, id)).filter(Boolean), fixedAt: last.fixedAt, fixedBy: last.fixedBy, tested: last.tested } : null;
  const notes = (open ? e.notes || [] : []).slice().reverse();
  const ini = s => esc(String(s || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
  const card = (ico, title, btn, body) => `<div class="eqf-card"><div class="eqf-h"><span>${ico} ${title}</span>${btn || ''}</div>${body}</div>`;
  const left = `<div class="eqf-card eqf-top">
      <div class="eqf-head">${e.photo ? `<img class="eqf-pic" ${picAttr(e.photo)}>` : '<div class="eqf-pic eqf-ico">🔧</div>'}
        <div class="eqf-id"><div class="eqf-name">${esc(e.name)}</div><div class="eqf-kind">${esc(e.kind || 'Type not set')}</div>
          <div class="eqf-serial">Serial #: <span class="eqf-chip${e.serial ? ' has' : ''}">${esc(e.serial || 'Not on file')}</span></div>
          ${e.brand || e.model ? `<div class="eqf-kind">${esc([e.brand, e.model].filter(Boolean).join(' · '))}</div>` : ''}</div>
        ${status}</div>
      <div class="eqf-facts">${facts.map(([i, l, v]) => `<div><span>${i} ${l}</span><b>${v}</b></div>`).join('')}</div>
      <div class="eqf-acts">${open ? `<button class="btn ok" data-eqf="fixed">✓ Mark fixed / Serviced</button>` : '<button class="btn red" data-eqf="broken">🔴 Report broken</button>'}<button class="btn" data-eqf="details">✏️ Edit details</button></div></div>
    ${e.review ? `<div class="alert amb">Reported from the shop as “${esc(e.name)}”. Check the name and serial #, then <button class="btn sm" data-eqf="details">✏️ Fix the details</button> or <button class="btn sm" data-eqf="reviewed">✓ It's right</button></div>` : ''}
    ${card('🛠', open ? 'Repair timeline' : last ? 'Last repair' : 'Repair timeline', '', src ? eqTimelineHtml(src) : '<div class="eqf-empty">No repairs yet.</div>')}`;
  const todo = db.purchases.filter(p => p.equipId === e.id && eqUseTodo(p) && !(open && ps.includes(p)));
  const right = (todo.length ? card('↩️', 'Parts to send back or cancel', '', todo.map(p => eqPartCard(e, p)).join('')) : '') + (open ? card('📦', 'Parts requested', '<button class="btn pri sm" data-eqf="part-new">+ Request a part</button>', ps.map(p => eqPartCard(e, p)).join('') || '<div class="eqf-empty">No parts asked for.</div>')
      + card('💬', 'Notes', '<button class="btn sm" data-eqf="note">+ Add note</button>', notes.map(n => `<div class="eqf-note"><div class="eqf-av">${ini(n.by)}</div><div><div class="eqf-note-h"><b>${esc(n.by || '—')}</b> <span>${n.at ? fmtWhen(n.at) : ''}</span></div><div>${esc(n.text)}</div>${n.photo ? `<img class="thumb" ${picAttr(n.photo)}>` : ''}</div></div>`).join('') || '<div class="eqf-empty">No notes yet.</div>') : '')
    + card('🕘', 'Repair history', '', hist.length ? `<div class="eqf-sum">${hist.length} repair${hist.length > 1 ? 's' : ''} · ${money(tot)} in parts · ${days} days out in all</div>` + hist.map(r => `<div class="eqf-hist">
        <div class="eqf-hist-h"><b>${eqDay(r.brokeAt)} → ${eqDay(r.fixedAt)}</b><span>${eqDaysTxt(r.days || 0)} out${r.cost ? ' · ' + money(r.cost) : ''}</span></div>
        <div>❌ ${esc(r.note || '—')}${r.brokeBy ? ` <span class="muted small">(${esc(r.brokeBy)})</span>` : ''}</div>
        <div>✓ ${esc(r.fixedWhat || '—')}${r.fixedBy ? ` <span class="muted small">(fixed by ${esc(r.fixedBy)}${r.tested ? ', tested' : ''})</span>` : ''}</div>
        ${(r.partIds || []).map(id => byId(db.purchases, id)).filter(Boolean).map(p => `<div class="small muted">📦 ${esc(p.item)}${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''}${purTotal(p) ? ' · ' + money(purTotal(p)) : ''}</div>`).join('')}
        ${(r.notes || []).map(n => `<div class="small muted">📝 ${esc(n.text)} · ${esc(n.by || '')}</div>`).join('')}</div>`).join('') : '<div class="eqf-empty">📄 No repairs yet.</div>');
  return `<div class="eqf"><div class="eqf-col">${left}</div><div class="eqf-col">${right}</div></div>`;
}
async function eqOpen(id, partId) {
  const e = byId(db.equipment, id); if (!e) return;
  const w = eqWin('🔧 ' + e.name, () => byId(db.equipment, id) ? eqFileHtml(e) : '<div class="empty">This machine was deleted.</div>', 'eq-win-file', ctSidePanel('repair', { title: 'Our repair contacts' }));
  eqWins.add(w);
  if (partId) setTimeout(() => { const c = w.bg.querySelector(`[data-id="${partId}"]`)?.closest('.eqpc'); if (c) { c.scrollIntoView({ block: 'center' }); c.classList.add('eqpc-flash'); } }, 30);
  w.bg.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-eqf]');
    if (!b) { if (eqMenus.size && !ev.target.closest('.eqpc-menu')) { eqMenus.clear(); w.redraw(); } return; }
    ev.stopPropagation();
    const k = b.dataset.eqf, p = b.dataset.id && byId(db.purchases, b.dataset.id);
    if (k === 'p-menu') { const on = eqMenus.has(p.id); eqMenus.clear(); if (!on) eqMenus.add(p.id); return w.redraw(); }
    eqMenus.clear(); w.redraw();
    if (k === 'arrived' && p) await eqArrived(p);
    if (k === 'p-bad' && p) await eqArrived(p);
    if (k === 'p-usedone' && p) { if (await sure(p.shopUse === 'notneeded' ? 'Was it cancelled?' : 'Was it sent back?', [esc(p.item) + ' · ' + esc(p.equipment || '')], 'Yes, done')) { p.useDone = Date.now(); if (p.shopUse === 'notneeded' && p.status !== 'received') p.status = 'declined'; await saveDb(); render(); } }
    if (k === 'p-order' && p) await purOpen(p.id, 'order');
    if (k === 'p-edit' && p) await purOpen(p.id, 'edit');
    if (k === 'p-owner' && p) await purOpen(p.id, 'owner');
    if (k === 'p-decline' && p) await purOpen(p.id, 'decline');
    if (k === 'p-store' && p) await purOpen(p.id, 'store');
    if (k === 'part-new') await eqPartNew(e);
    if (k === 'note') await eqNote(e);
    if (k === 'fixed') await eqFixed(e.id);
    if (k === 'broken') await eqNew({ name: e.name });
    if (k === 'details') { if (await eqEdit(e) === 'deleted') return w.close(); }
    if (k === 'reviewed' && await sure('The name and serial are right?', [esc(e.name) + (e.serial ? ' · S/N ' + esc(e.serial) : '')], 'Yes, it’s right')) { delete e.review; await saveDb(); render(); }
    eqRedrawAll();
  });
}

// ---------- Office actions ----------
function eqFields() {
  return [
    { name: 'name', label: 'Name or number', required: true, hint: 'e.g. Dehu #12 or Pressure washer #3' },
    { name: 'kind', label: 'Type of equipment', list: EQ_KINDS, half: true },
    { name: 'serial', label: 'Serial number', half: true },
    { name: 'brand', label: 'Brand', half: true },
    { name: 'model', label: 'Model', half: true },
    { name: 'note', label: 'What’s wrong with it' },
    { name: 'photo', label: 'Picture (the label helps when ordering parts)', type: 'photo' }
  ];
}
// Find a machine from what someone typed: its name / number or its serial #
function eqFind(text, list = db.equipment) {
  const k = norm(text); if (!k) return null;
  const strip = s => norm(s).replace(/[^a-z0-9]/g, '');
  return list.find(e => norm(e.name) === k) || list.find(e => e.serial && strip(e.serial) === strip(text)) || list.find(e => strip(e.name) === strip(text)) || null;
}
function eqOpenMachines() { return db.equipment.filter(eqIsOpen); }
// A machine breaks: a new open repair starts on it
function eqMarkBroken(e, note, day, by) {
  if (e.fixedAt && !(e.repairs || []).some(r => r.id && r.id === e.repairId))     // older data: keep the last repair
    (e.repairs ||= []).push({ brokeAt: e.brokeAt || '', note: e.note || '', fixedAt: e.fixedAt, fixedWhat: e.fixedWhat || '', fixedBy: e.fixedBy || '' });
  Object.assign(e, { status: 'repair', repairId: uid(), brokeAt: day || today(), brokeBy: by || '', note: note || '', notes: [], fixedAt: '', fixedBy: '', fixedWhat: '', tested: false });
}
async function eqNew(pre = {}) {
  const v = await form('Broken equipment', [
    { name: 'name', label: 'Name, number or serial #', required: true, hint: 'e.g. Dehu #12. Pick from the list when it’s there.', list: db.equipment.flatMap(e => [e.name, e.serial].filter(Boolean)) },
    { name: 'note', label: 'What’s wrong with it', type: 'textarea', required: true },
    { name: 'by', label: 'Reported by', half: true, list: ['Shop', 'Office Manager', 'Owner'] },
    { name: 'brokeAt', label: 'Broken since', type: 'date', required: true, half: true },
    { name: 'photo', label: 'Picture', type: 'photo' }
  ], { brokeAt: today(), by: 'Office Manager', ...pre }, { saveLabel: 'Put on Broken' });
  if (!v) return;
  let e = eqFind(v.name);
  if (e && eqIsOpen(e)) {
    const a = await ask('Already reported', `<p><b>${esc(e.name)}</b> was reported ${eqDay(e.brokeAt)}${e.brokeBy ? ' by ' + esc(e.brokeBy) : ''}:</p><p>“${esc(e.note || '')}”</p><p>Add what you typed as a note instead?</p>`, [{ label: 'Go back', value: null }, { label: '📝 Add as a note', cls: 'pri', value: 'note' }]);
    if (a !== 'note') return;
    (e.notes ||= []).push({ at: Date.now(), by: v.by, text: v.note, photo: v.photo || '' });
    await saveDb(); render(); eqRedrawAll(); toast('✓ Note added'); return;
  }
  if (!(await sure('Put this on the Broken list?', [`<b>${esc(e ? e.name : v.name)}</b>${e?.serial ? ' · S/N ' + esc(e.serial) : ''}${e ? '' : ' <span class="muted">(new machine)</span>'}`, esc(v.note), 'Broken since ' + eqDay(v.brokeAt)]))) return;
  if (!e) { e = { id: uid(), name: v.name, at: Date.now() }; db.equipment.push(e); }
  if (v.photo && !e.photo) e.photo = v.photo;
  eqMarkBroken(e, v.note, v.brokeAt, v.by);
  await saveDb(); render(); eqRedrawAll(); toast('✓ On the Broken list');
}
async function eqNote(e) {
  const v = await form('Add a note · ' + e.name, [{ name: 'text', label: 'Note', type: 'textarea', required: true }, { name: 'by', label: 'From', list: ['Shop', 'Office Manager', 'Owner'] }, { name: 'photo', label: 'Picture', type: 'photo' }], { by: 'Office Manager' });
  if (!v) return;
  if (!(await sure('Add this note?', [esc(e.name), esc(v.text)]))) return;
  (e.notes ||= []).push({ at: Date.now(), by: v.by, text: v.text, photo: v.photo || '' });
  await saveDb(); render(); toast('✓ Note added');
}
async function eqPartNew(e, pre = {}) {
  const v = await form('Request a part · ' + e.name, [
    { name: 'item', label: 'Which part', required: true, list: [...new Set(db.purchases.filter(p => p.equipId).map(p => p.item))] },
    { name: 'qty', label: 'How many', type: 'number', value: 1, half: true },
    { name: 'price', label: 'Price each (if known)', type: 'money', half: true },
    { name: 'link', label: 'Website link', hint: 'Paste the page where it can be bought.' },
    { name: 'supplier', label: 'Supplier', half: true, list: [...new Set(db.purchases.map(p => p.supplier).filter(Boolean))] },
    { name: 'partNo', label: 'Part number', half: true },
    { name: 'note', label: 'Notes', type: 'textarea' },
    { name: 'by', label: 'Asked by', list: ['Shop', 'Office Manager', 'Owner'] },
    { name: 'photo', label: 'Picture', type: 'photo' }
  ], { qty: 1, by: 'Office Manager', ...pre }, { saveLabel: 'Add part request' });
  if (!v) return;
  v.qty = Number(v.qty) || 1;
  const w = shopWeek(), cost = (v.price || 0) * v.qty;
  const lines = [`📦 <b>${esc(v.item)}</b>${v.qty > 1 ? ' × ' + v.qty : ''}${cost ? ' · ' + money(cost) : ''}`, 'For ' + esc(e.name) + (e.serial ? ' · S/N ' + esc(e.serial) : ''), 'It shows in this machine’s file to be ordered (it counts in the weekly shop budget).'];
  if (cost && w.left - cost < 0) lines.push(`⚠️ This puts this week over the ${money(w.budget)} shop budget.`);
  if (!(await sure('Ask for this part?', lines, 'Yes, send it'))) return;
  db.purchases.push({ id: uid(), ...v, equipment: e.name, equipId: e.id, repairId: e.repairId, status: 'pending', at: Date.now() });
  await saveDb(); render(); toast('✓ Part request added to the machine');
}
// Part arrived (or came wrong / damaged)
async function eqArrived(p, who = 'Office') {
  const a = await ask('Did the part come?', `<p>📦 <b>${esc(p.item)}</b>${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''} for ${esc(p.equipment || '')}</p>`, [{ label: 'Go back', value: null }, { label: '⚠ Wrong or damaged', cls: 'red', value: 'bad' }, { label: '✓ Yes, it’s here', cls: 'ok', value: 'here' }]);
  if (!a) return;
  if (a === 'bad') {
    const v = await form('Wrong or damaged part', [{ name: 'problem', label: 'What happened', type: 'radio', options: [['wrong', 'Wrong part'], ['damaged', 'Came damaged']], value: 'wrong' }, { name: 'note', label: 'Notes', type: 'textarea' }]);
    if (!v) return;
    Object.assign(p, { problem: v.problem, problemNote: v.note || '', problemBy: who, problemAt: Date.now() });
  } else {
    Object.assign(p, { status: 'received', receivedAt: Date.now(), receivedBy: who });
    delete p.problem;
  }
  await saveDb(); render(); toast('✓ Saved');
}
// Close the open repair: it goes into the machine's history
function eqCloseRepair(e, v) {
  const ps = eqBoardParts(db, e);
  (e.repairs ||= []).push({ id: e.repairId || uid(), brokeAt: e.brokeAt || '', brokeBy: e.brokeBy || '', note: e.note || '', notes: e.notes || [],
    fixedAt: v.fixedAt, fixedBy: v.fixedBy || '', fixedWhat: v.fixedWhat, tested: !!v.tested, days: eqDaysOut(e.brokeAt, v.fixedAt), cost: ps.reduce((a, p) => a + purTotal(p), 0), partIds: ps.map(p => p.id) });
  Object.assign(e, { status: 'working', fixedAt: v.fixedAt, fixedBy: v.fixedBy || '', fixedWhat: v.fixedWhat, tested: !!v.tested });
  delete e.review;
}
async function eqFixed(id) {
  const e = byId(db.equipment, id); if (!e) return;
  const v = await form('Mark fixed / Serviced · ' + e.name, [
    { name: 'fixedWhat', label: 'What was fixed', type: 'textarea', required: true, placeholder: 'e.g. Replaced the pump and cleaned the coils' },
    { name: 'fixedBy', label: 'Fixed by', half: true, required: true, list: [...new Set(db.equipment.flatMap(x => [x.fixedBy, ...(x.repairs || []).map(r => r.fixedBy)]).filter(Boolean))] },
    { name: 'fixedAt', label: 'Fixed on', type: 'date', required: true, half: true },
    { name: 'tested', label: 'Tested', type: 'check', text: 'It was tested and it works' }
  ], { fixedAt: today() }, { saveLabel: 'Mark fixed / Serviced', check: o => o.tested ? '' : 'Tick “It was tested and it works” first' });
  if (!v) return;
  const open = eqBoardParts(db, e).filter(p => p.status !== 'received');
  const lines = [esc(e.name), 'Fixed ' + eqDay(v.fixedAt) + ' by ' + esc(v.fixedBy), esc(v.fixedWhat)];
  if (open.length) lines.push(`⚠️ ${open.length} part${open.length > 1 ? 's are' : ' is'} not here yet (${open.map(p => esc(p.item)).join(', ')}). ${open.length > 1 ? 'They stay' : 'It stays'} on this machine’s file: decline ${open.length > 1 ? 'them' : 'it'} there if not needed.`);
  if (!(await sure('Mark it fixed?', lines, 'Yes, it’s fixed'))) return;
  eqCloseRepair(e, v);
  await saveDb(); render(); toast('✓ Fixed and kept in its history');
}
async function eqEdit(e) {
  const v = await form('Machine details', eqFields().filter(f => f.name !== 'note'), e, { onDelete: async () => {
    if (!(await sure('Delete this machine?', [esc(e.name), 'Its repair history is deleted too. Its part requests are kept for the records.'], 'Delete'))) return false;
    db.equipment = db.equipment.filter(x => x !== e); await saveDb(); render(); return true; } });
  if (!byId(db.equipment, e.id)) return 'deleted';
  if (!v) return;
  if (!(await sure('Save these changes?', [esc(v.name) + (v.serial ? ' · S/N ' + esc(v.serial) : '')]))) return;
  if (v.name !== e.name) db.purchases.filter(p => p.equipId === e.id).forEach(p => { p.equipment = v.name; });
  Object.assign(e, v); delete e.review;
  await saveDb(); render(); toast('✓ Saved');
}
function eqFindWin() {
  let q = '';
  const w = eqWin('Find a machine', () => {
    const k = norm(q);
    const list = db.equipment.filter(e => !k || [e.name, e.serial, e.kind, e.brand, e.model].some(x => norm(x).includes(k))).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    return `<input class="eq-find" placeholder="Name, number or serial #" value="${esc(q)}" autocomplete="off">
      <div class="rows">${list.map(e => `<div class="row click" data-action="eqOpen" data-id="${e.id}"><div class="row-main"><div class="row-t">${esc(e.name)}</div><div class="row-s">${esc(eqIdLine(e) || '—')} · ${(e.repairs || []).length} repair${(e.repairs || []).length === 1 ? '' : 's'}</div></div>
        <span class="pill ${eqIsOpen(e) ? 'red' : 'grn'}">${eqIsOpen(e) ? 'Broken' : 'Working'}</span></div>`).join('') || '<div class="empty">No machine found.</div>'}</div>`;
  });
  w.bg.addEventListener('input', ev => { if (!ev.target.matches('.eq-find')) return; q = ev.target.value; const pos = ev.target.selectionStart; w.redraw(); const i = w.bg.querySelector('.eq-find'); i.focus(); i.setSelectionRange(pos, pos); });
  setTimeout(() => w.bg.querySelector('.eq-find')?.focus(), 30);
}

// A part ordered by email / the scratch pad (x = { equip, text, amount, date, website, email })
function eqSetPart(x, docId) {
  const e = byId(db.equipment, x.equip); if (!e) return;
  const name = x.text || x.partName || 'Part';
  let p = db.purchases.find(p => p.equipId === e.id && docId && p.docId === docId)
    || db.purchases.find(p => p.equipId === e.id && p.repairId === e.repairId && p.status !== 'received' && p.status !== 'declined' && norm(p.item) === norm(name));
  if (!p) { p = { id: uid(), item: name, qty: 1, by: 'Email', equipment: e.name, equipId: e.id, repairId: e.repairId, at: Date.now() }; db.purchases.push(p); }
  if (p.status !== 'received') Object.assign(p, { status: 'ordered', orderedAt: p.orderedAt || Date.now() });
  const amt = x.amount ?? x.partCost;
  if (amt !== '' && amt != null && !isNaN(Number(amt))) p.price = Number(amt) / (Number(p.qty) || 1);
  if (x.date || x.partEta) p.eta = x.date || x.partEta;
  if (x.website || x.partSite) p.link = x.website || x.partSite;
  if (x.email || x.partEmail) p.supplierEmail = x.email || x.partEmail;
  if (docId) p.docId = docId;
}
function eqCalItems(day) {
  return db.purchases.filter(p => p.equipId && p.status === 'ordered' && p.eta === day).map(p => ({ ico: '📦', text: `Part for ${p.equipment || ''}: ${p.item}`, act: `eqOpen" data-id="${p.equipId}` }));
}

// Purchasing knows the machine: its rows show it, ordering asks the delivery date
function eqPurNote(p) {
  if (!p.equipId) return '';
  const e = byId(db.equipment, p.equipId), st = eqPartState(p);
  return `<div class="small muted">🔧 For ${esc(e?.name || p.equipment || '')}${e?.serial ? ' · S/N ' + esc(e.serial) : ''}${['ordered'].includes(p.status) || p.problem ? ` · <span class="pill ${st.cls}">${esc(st.label)}</span>` : ''}</div>`;
}

// ---------- Filing what the shop sent by QR code ----------
function qrShopFile(r) {
  if (db.staffReqs.some(x => x.id === r.id)) return;
  const v = r.values || {}, at = r.at || Date.now(), who = r.name;
  // A machine the shop reported a moment ago (not filed when they picked it): find what that report became
  const fromShop = id => { const sr = String(id || '').startsWith('p_') && db.staffReqs.find(x => x.id === id.slice(2)); return sr ? byId(db.equipment, sr.recId) : null; };
  let e = v.equip ? byId(db.equipment, v.equip) || fromShop(v.equip) : null, sum = '';
  if (v.act === 'broken') {
    e ||= eqFind(v.text);
    if (e && eqIsOpen(e)) { (e.notes ||= []).push({ at, by: who, text: 'Also reported: ' + (v.wrong || ''), photo: v.photo || '' }); }
    else {
      if (!e) { e = { id: 'qr_' + r.id, name: String(v.text || 'Unknown machine'), at, review: true }; db.equipment.push(e); }
      eqMarkBroken(e, v.wrong || '', ymd(at), who);
      if (v.photo) e.notes.push({ at, by: who, text: 'Picture', photo: v.photo });
    }
    sum = `🔴 Broken: ${e.name}: ${v.wrong || ''}`;
  } else if (v.act === 'note') {
    if (e) (e.notes ||= []).push({ at, by: who, text: v.text || '', photo: v.photo || '' });
    sum = `📝 Note on ${e?.name || 'a machine'}: ${v.text || ''}`;
  } else if (v.act === 'part') {
    const id = 'qr_' + r.id;
    if (!db.purchases.some(p => p.id === id)) db.purchases.push({ id, item: v.item || 'Part', qty: Number(v.qty) || 1, price: moneyParse(v.cost) ?? '', link: v.link || '', note: v.why || '', photo: v.photo || '', by: who,
      equipment: e?.name || '', equipId: e?.id || '', repairId: e?.repairId || '', status: 'pending', at, viaQr: true });
    sum = `📦 Part for ${e?.name || 'a machine'}: ${v.item || ''}${Number(v.qty) > 1 ? ' × ' + v.qty : ''}`;
  } else if (v.act === 'arrived') {
    const p = byId(db.purchases, v.part);
    if (p) {
      e = byId(db.equipment, p.equipId);
      if (v.problem) Object.assign(p, { problem: v.problem === 'damaged' ? 'damaged' : 'wrong', problemNote: v.note || '', problemBy: who, problemAt: at });
      else if (p.status !== 'received') { Object.assign(p, { status: 'received', receivedAt: at, receivedBy: who }); delete p.problem; }
    }
    sum = v.problem ? `⚠ ${v.problem === 'damaged' ? 'Damaged' : 'Wrong'} part: ${p?.item || ''}` : `📦 Part arrived: ${p?.item || ''} (${p?.equipment || ''})`;
  } else if (v.act === 'fixed') {
    const use = eqApplyUse(v.parts, who, at);
    if (e && eqIsOpen(e)) eqCloseRepair(e, { fixedAt: ymd(at), fixedBy: who, fixedWhat: v.what || '', tested: !!v.tested });
    sum = `✓ Fixed: ${e?.name || ''}: ${v.what || ''}${use.length ? ' · ' + use.join(' · ') : ''}`;
  }
  db.staffReqs.push({ id: r.id, type: 'shop', name: who, at, values: { summary: sum }, recId: e?.id || '' });
}

// The office's view of the board, the same shape the server sends the shop page
function shopBoard(d) {
  const mOpen = new Set();
  const machines = (d.equipment || []).map(e => {
    const open = eqIsOpen(e); if (open) mOpen.add(e.id);
    return { id: e.id, name: e.name, kind: e.kind || '', serial: e.serial || '', status: open ? 'repair' : 'working', repairId: e.repairId || '', brokeAt: e.brokeAt || '', brokeBy: e.brokeBy || '', note: e.note || '',
      notes: (e.notes || []).map(n => ({ at: n.at, by: n.by, text: n.text })), fixedAt: e.fixedAt || '', fixedBy: e.fixedBy || '', fixedWhat: e.fixedWhat || '',
      repairs: (e.repairs || []).map(r => ({ brokeAt: r.brokeAt, fixedAt: r.fixedAt, note: r.note, fixedWhat: r.fixedWhat, fixedBy: r.fixedBy })) };
  });
  const parts = (d.purchases || []).filter(p => p.equipId).map(p => ({ id: p.id, equipId: p.equipId, repairId: p.repairId || '', item: p.item, qty: p.qty, status: p.status, at: p.at, by: p.by || '',
    orderedAt: p.orderedAt || 0, eta: p.eta || '', receivedAt: p.receivedAt || 0, receivedBy: p.receivedBy || '', problem: p.problem || '', tracking: p.tracking || '' }));
  const pending = (d.qrIn || []).filter(r => r.type === 'shop').map(r => ({ id: r.id, name: r.name, at: r.at, values: r.values }));
  const names = [...new Set((d.staffReqs || []).map(r => r.name).filter(Boolean))];
  const manuals = (d.manuals || []).filter(m => m.type !== 'file' && m.url).map(m => ({ id: m.id, title: m.title, for: m.for || '', type: m.type, url: m.url }));   // this computer only: files open from the live server
  const manPics = (d.manualPics || []).filter(p => String(p.photo || '').startsWith('data:')).map(p => ({ for: p.for, url: p.photo }));
  return { machines, parts, pending, names, manuals, manPics, today: ymd(Date.now()) };
}

// ---------- The shop's page (QR code, no login) ----------
const SH = { board: null, scr: 'home', m: null, pic: '', msg: '' };
// No sign-in and nothing remembered on the phone (owner 2026-11-30: phones get passed around; the QR code is in a
// locked employees-only area). Each screen has a "Your name" box that suggests names typed before (shNames).
function shName() { return SH.who || ''; }
function shNames() {
  const b = SH.board || {}, s = new Set(b.names || []);
  (b.pending || []).forEach(r => s.add(r.name));
  (b.machines || []).forEach(m => { [m.brokeBy, m.fixedBy, ...(m.notes || []).map(n => n.by), ...(m.repairs || []).map(r => r.fixedBy)].forEach(x => s.add(x)); });
  (b.parts || []).forEach(p => { s.add(p.by); s.add(p.receivedBy); });
  ['', 'Email', 'Office', 'Office Manager', 'Owner', 'Shop'].forEach(x => s.delete(x));
  return [...s].filter(Boolean).sort((a, b) => a.localeCompare(b));
}
function shWhoHtml(label = 'Your name *') {
  return `<div class="fld"><label>${label}</label><input name="who" value="${esc(SH.who || '')}" placeholder="First and last name" autocomplete="off"><div class="sh-sug" id="shWho"></div></div>`;
}
function shWhoWire(fm) {
  const inp = shEl(fm, 'who'), box = document.getElementById('shWho'); if (!inp || !box) return;
  const draw = () => {
    const k = norm(inp.value);
    const list = k ? shNames().filter(n => norm(n).includes(k) && norm(n) !== k).slice(0, 5) : [];
    box.innerHTML = list.map(n => `<button type="button" data-who="${esc(n)}">👤 ${esc(n)}</button>`).join('');
  };
  inp.addEventListener('input', () => { SH.who = inp.value.trim(); draw(); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-who]'); if (!b) return; inp.value = b.dataset.who; SH.who = b.dataset.who; box.innerHTML = ''; inp.classList.remove('need'); });
}
// The board as the shop should see it: what they sent but the office hasn't filed yet already shows ("Sent")
function shView() {
  const b = SH.board, d = { equipment: b.machines.map(m => ({ ...m })), purchases: b.parts.map(p => ({ ...p })) };
  for (const r of b.pending) {
    const v = r.values || {}, m = d.equipment.find(x => x.id === v.equip) || (v.act === 'broken' && eqFind(v.text, d.equipment));
    if (v.act === 'broken') {
      if (m && eqIsOpen(m)) continue;
      const x = m || { id: 'p_' + r.id, name: v.text, kind: '', serial: '' };
      Object.assign(x, { status: 'repair', repairId: 'p_' + r.id, brokeAt: ymd(r.at), brokeBy: r.name, note: v.wrong, notes: [], sent: true });
      if (!m) d.equipment.push(x);
    } else if (v.act === 'part') d.purchases.push({ id: 'p_' + r.id, equipId: v.equip, repairId: m?.repairId, item: v.item, qty: v.qty, status: 'pending', sent: true });
    else if (v.act === 'arrived') { const p = d.purchases.find(x => x.id === v.part); if (p) { p.sentArrived = v.problem || 'here'; } }
    else if (v.act === 'fixed' && m && !eqFixFiled(m, r)) m.sentFixed = r;
  }
  return d;
}
async function shopPageStart() {
  document.title = 'SERVPLUS shop';
  SH.seen = Number(localStorage.getItem('office-shop-seen') || 0); localStorage.setItem('office-shop-seen', Date.now());
  rqBox().innerHTML = '<div class="rq"><div class="rq-brand">SERVPLUS</div><div class="rq-msg">Opening…</div></div>';
  await shLoad();
  // A code made for one machine (e.g. "Dehu #12") opens on Report broken for that machine
  if (RQ.f && SH.board) { const m = eqFind(RQ.f, shView().equipment); SH.scr = 'broken'; SH.text = m?.name || RQ.f; SH.m = m?.id || null; }
  shDraw();
}
async function shLoad() {
  const r = await rqCall({ action: 'shop', type: 'shop', k: RQ.k });
  if (r.error) { SH.err = r.error; SH.offline = r.offline; return; }
  SH.err = ''; SH.board = r.board;
}
function shPartHtml(p, look) {
  if (p.sentArrived) return `<div class="eqp"><span class="eqp-t">📦 ${esc(p.item)}</span><span class="pill gry">${p.sentArrived === 'here' ? 'Arrived · sent' : 'Problem · sent'}</span></div>`;
  const st = eqPartState(p);
  const go = !look && p.status === 'received' && !p.problem ? ` data-sh="pickfixed" data-id="${p.equipId}" style="cursor:pointer" title="Mark it fixed"` : '';
  return `<div class="eqp ${st.k === 'late' || st.k === 'problem' ? 'eqp-bad' : ''}"${go}><span class="eqp-t">📦 ${esc(p.item)}${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''}</span><span class="pill ${st.cls}">${esc(st.label)}</span>
    ${!look && p.status === 'ordered' && !p.problem ? `<button type="button" class="btn sm ok" data-sh="arrived" data-id="${p.id}">📦 Part arrived</button>` : ''}${p.tracking && p.status === 'ordered' ? `<div class="sh-track">🚚 Track it: ${trackLink(p.tracking)}</div>` : ''}</div>`;
}
function shMachineCard(d, m, pick) {
  const ps = eqBoardParts(d, m);
  return `<div class="sh-m ${pick ? 'click' : ''}" ${pick ? `data-sh="${pick}" data-id="${m.id}"` : ''}>
    <div class="sh-m-n">${esc(m.name)}${m.sent ? ' <span class="pill gry">Sent · the office will see it</span>' : ''}${m.sentFixed ? ' <span class="pill grn">Fixed · sent</span>' : ''}</div>${eqAgainHtml(m)}
    <div class="muted small">${esc(eqIdLine(m))}${eqIdLine(m) ? ' · ' : ''}${eqDaysTxt(eqDaysOut(m.brokeAt))} out · reported ${eqDay(m.brokeAt)}${m.brokeBy ? ' by ' + esc(m.brokeBy) : ''}</div>
    <div>${esc(m.note || '')}</div>${ps.map(p => shPartHtml(p, !!pick)).join('')}${eqReady(d, m) ? '<div class="eq-ready">All parts here · Ready to fix</div>' : ''}${!pick && ps.some(p => p.status === 'received' && !p.problem) ? `<button type="button" class="btn ok wide sh-fixbtn" data-sh="pickfixed" data-id="${m.id}">✅ Part is here · Mark fixed / Serviced</button>` : ''}</div>`;
}
// What changed since this phone last looked (parts ordered / here, machines fixed)
function shNews(d) {
  const seen = SH.seen; if (!seen) return [];
  const out = [];
  d.purchases.forEach(p => {
    const m = d.equipment.find(x => x.id === p.equipId)?.name || '';
    if (p.orderedAt > seen && p.status === 'ordered') out.push(`🛒 ${p.item} for ${m} was ordered${p.eta ? ', coming ' + fmtDay(p.eta) : ''}`);
    if (p.receivedAt > seen) out.push(`📦 ${p.item} for ${m} is here`);
  });
  d.equipment.forEach(m => { if (!eqIsOpen(m) && m.fixedAt && dayOf(m.fixedAt).getTime() + 864e5 > seen) out.push(`✓ ${m.name} was fixed${m.fixedBy ? ' by ' + m.fixedBy : ''}`); });
  return out.slice(0, 8);
}
function shOpenList(d) { return d.equipment.filter(eqIsOpen).sort((a, b) => (a.brokeAt || '').localeCompare(b.brokeAt || '')); }
function shPicker(d, k) {
  let list = shOpenList(d);
  // Mark fixed: machines whose parts are here first, then ones that only need servicing, then ones still waiting on parts (owner 2026-12-01)
  if (k === 'pickfixed') {
    const here = p => p.status === 'received' && !p.problem || p.sentArrived === 'here';
    const rank = m => { const ps = eqBoardParts(d, m).filter(p => !p.sent); return !ps.length ? 2 : ps.every(here) ? 0 : ps.some(here) ? 1 : 3; };
    list = list.map((m, i) => [rank(m), i, m]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  }
  return list.length ? `<div class="sh-lbl">Which machine?</div>${list.map(m => shMachineCard(d, m, k)).join('')}` : '<div class="empty">Nothing is on the broken list. Report it broken first.</div>';
}
function shPicHtml() {
  return `<div class="fld"><label>Picture</label>${SH.pic ? `<div class="rq-thumb"><img src="${SH.pic}"><button type="button" data-sh="picdel">✕</button></div>` : `<div class="rq-pick">
    <label class="btn">📷 Camera<input type="file" accept="image/*" capture="environment" hidden data-sh-pic></label><label class="btn">🖼 Photo library<input type="file" accept="image/*" hidden data-sh-pic></label></div>`}</div>`;
}
function shDraw() {
  const top = `<div class="rq-brand">SERVPLUS · SHOP</div>`;
  if (SH.err) { rqBox().innerHTML = `<div class="rq">${top}<div class="rq-msg">${esc(SH.err)}</div>${SH.offline ? '<button class="btn pri wide" data-sh="retry">Try again</button>' : ''}</div>`; return shWire(); }
  const d = shView();
  const back = '<button type="button" class="btn sh-back" data-sh="home">‹ Back</button>';
  let h = '';
  if (SH.scr === 'home') {
    const news = shNews(d), open = shOpenList(d);
    const late = d.purchases.filter(p => eqPartState(p).k === 'late').length;
    h = `<h1>🔧 Shop equipment</h1><div class="rq-sub">Report it, ask for a part, check on it, mark it fixed</div>
      ${SH.msg ? `<div class="sh-ok">${SH.msg}</div>` : ''}
      ${news.length ? `<div class="sh-news"><b>New since your last visit</b>${news.map(x => `<div>${esc(x)}</div>`).join('')}</div>` : ''}
      <div class="sh-big">
        <button type="button" class="sh-b red" data-sh="broken"><b>🔴 Report broken</b><span>Something isn’t working</span></button>
        <button type="button" class="sh-b" data-sh="part"><b>📦 Request a part</b><span>Ask the office to order one</span></button>
        <button type="button" class="sh-b" data-sh="status"><b>🔎 Check status</b><span>${open.length} broken${late ? ` · <em>${late} late</em>` : ''} · part arrived</span></button>
        <button type="button" class="sh-b grn" data-sh="fixed"><b>✅ Mark fixed / Serviced</b><span>It works again</span></button>
        <button type="button" class="sh-b man" data-sh="manuals"><b>📘 Owner manuals</b><span>Instructions, manuals and how-to videos</span></button></div>`;
  } else if (SH.scr === 'broken') {
    const m = SH.m && d.equipment.find(x => x.id === SH.m);
    const already = m && eqIsOpen(m);
    h = `${back}<h1>🔴 Report broken</h1>
      ${shWhoHtml()}<div class="fld"><label>Name, number or serial # *</label><input name="text" value="${esc(SH.text || '')}" placeholder="e.g. Dehu #12" autocomplete="off"><div class="sh-sug" id="shSug"></div></div>
      ${already ? `<div class="sh-already"><b>${esc(m.name)}</b> was already reported ${eqDay(m.brokeAt)}${m.brokeBy ? ' by ' + esc(m.brokeBy) : ''}:<br>“${esc(m.note)}”<br><button type="button" class="btn pri" data-sh="tonote">📝 Add a note to it instead</button></div>`
        : `<div class="fld"><label>What’s wrong *</label><textarea name="wrong" placeholder="What is it doing or not doing?"></textarea></div>${shPicHtml()}
      <div class="rq-err" id="rqErr"></div><button type="button" class="btn pri wide" data-sh="send-broken">Send</button>`}`;
  } else if (SH.scr === 'note') {
    const m = d.equipment.find(x => x.id === SH.m);
    h = `${back}<h1>📝 Note on ${esc(m?.name || '')}</h1>${shWhoHtml()}<div class="fld"><label>Note *</label><textarea name="text"></textarea></div>${shPicHtml()}<div class="rq-err" id="rqErr"></div><button type="button" class="btn pri wide" data-sh="send-note">Send</button>`;
  } else if (SH.scr === 'part') {
    const m = SH.m && d.equipment.find(x => x.id === SH.m);
    h = `${back}<h1>📦 Request a part</h1>${!m ? shPicker(d, 'pickpart') : `<div class="sh-for">For <b>${esc(m.name)}</b>${m.serial ? ' · S/N ' + esc(m.serial) : ''} <a href="#" data-sh="part">change</a></div>${(() => { const ps = eqBoardParts(d, m); return ps.length ? `<div class="sh-lbl">Already asked for</div>${ps.map(p => shPartHtml(p, true)).join('')}` : ''; })()}
      ${shWhoHtml()}
      <div class="fld"><label>Part number / description of part *</label><input name="item" autocomplete="off" placeholder="e.g. 0410 condensate pump"></div>
      <div class="fld-2"><div class="fld"><label>Cost $</label><input name="cost" inputmode="decimal" placeholder="0.00" autocomplete="off"></div><div class="fld"><label>How many</label><input name="qty" type="number" inputmode="numeric" value="1"></div></div>
      <div class="fld"><label>Website link</label><input name="link" type="url" placeholder="Paste the page where it can be bought" autocomplete="off"></div>
      <div class="fld"><label>Notes</label><textarea name="why"></textarea></div>${shPicHtml()}
      <div class="rq-err" id="rqErr"></div><button type="button" class="btn pri wide" data-sh="send-part">Send to the office</button>`}`;
  } else if (SH.scr === 'status') {
    const open = shOpenList(d);
    h = `${back}<h1>🔎 Status</h1>${SH.msg ? `<div class="sh-ok">${SH.msg}</div>` : ''}${shWhoHtml('Your name (for “Part arrived”)')}<div class="rq-err" id="rqErr"></div>${open.map(m => shMachineCard(d, m)).join('') || '<div class="empty">Nothing broken right now. 👍</div>'}
      <div class="sh-lbl">Look up a machine</div><div class="fld"><input name="look" placeholder="Name, number or serial #" autocomplete="off"><div class="sh-sug" id="shSug"></div></div><div id="shLook"></div>`;
  } else if (SH.scr === 'manuals') {
    h = `${back}<h1>📘 Owner manuals</h1>${shManualsHtml()}`;
  } else if (SH.scr === 'fixed') {
    const m = SH.m && d.equipment.find(x => x.id === SH.m);
    h = `${back}<h1>✅ Mark fixed / Serviced</h1>${!m ? shPicker(d, 'pickfixed') : `<div class="sh-for"><b>${esc(m.name)}</b> <a href="#" data-sh="fixed">change</a></div>
      ${shWhoHtml()}
      ${shFixPartsHtml(d, m)}
      <div class="sh-fixfields">
      <div class="fld"><label>What did you fix? *</label><textarea name="what" placeholder="e.g. Replaced the pump and cleaned the coils"></textarea></div>
      <label class="sh-tick"><input type="checkbox" name="tested"> I tested it and it works *</label>
      <div class="rq-err" id="rqErr"></div><button type="button" class="btn ok wide" data-sh="send-fixed">Mark fixed / Serviced</button></div>${shRightHtml()}`}`;
  }
  rqBox().innerHTML = `<form class="rq sh" autocomplete="off" onsubmit="return false">${top}${h}</form>`;
  shWire();
  if (SH.scr === 'fixed') shFixWire();
}
function shSugWire(inp, d, onPick) {
  const box = document.getElementById('shSug'); if (!inp || !box) return;
  const draw = () => {
    if (SH.m && SH.scr === 'broken') { box.innerHTML = ''; return; }
    const k = norm(inp.value).replace(/[^a-z0-9]/g, '');
    const list = k ? d.equipment.filter(m => [m.name, m.serial].some(x => norm(x).replace(/[^a-z0-9]/g, '').includes(k))).slice(0, 6) : [];
    box.innerHTML = list.map(m => `<button type="button" data-pick="${m.id}"><b>${esc(m.name)}</b> <span class="muted">${esc(eqIdLine(m))}${eqIsOpen(m) ? ' · broken' : ''}</span></button>`).join('');
  };
  inp.addEventListener('input', () => { SH.m = null; draw(); onPick(null, true); });
  box.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (!b) return; const m = d.equipment.find(x => x.id === b.dataset.pick); inp.value = m.name; box.innerHTML = ''; onPick(m); });
  draw();
}
function shWire() {
  const fm = rqBox().querySelector('.rq'), d = SH.board ? shView() : null;
  fm.addEventListener('click', e => { const b = e.target.closest('[data-sh]'); if (b) { e.preventDefault(); shAct(b.dataset.sh, b.dataset.id, fm); } });
  shWhoWire(fm);
  fm.querySelectorAll('[data-sh-pic]').forEach(inp => inp.addEventListener('change', async () => { const f = inp.files[0]; if (!f) return; SH.pic = await rqShrink(f); shKeep(fm); shDraw(); }));
  if (SH.scr === 'broken') shSugWire(shEl(fm, "text"), d, (m, typing) => { SH.text = shEl(fm, "text").value; if (typing) { if (fm.querySelector('.sh-already')) { shKeep(fm); shDraw(); const i = rqBox().querySelector('[name=text]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } return; } SH.m = m?.id || null; shKeep(fm); shDraw(); });
  if (SH.scr === 'status') shSugWire(shEl(fm, "look"), d, m => { const out = document.getElementById('shLook'); if (!m || !out) return;
    out.innerHTML = `<div class="sh-m"><div class="sh-m-n">${esc(m.name)}</div><div class="muted small">${esc(eqIdLine(m))}</div><div>${eqIsOpen(m) ? '🔴 Broken: ' + esc(m.note) : '✓ Working'}</div>
      ${(m.repairs || []).slice().reverse().map(r => `<div class="small">${eqDay(r.brokeAt)} → ${eqDay(r.fixedAt)}: ${esc(r.fixedWhat || r.note || '')}${r.fixedBy ? ' (' + esc(r.fixedBy) + ')' : ''}</div>`).join('') || '<div class="small muted">No repairs yet.</div>'}</div>`; });
  if (SH.scr === 'manuals') shEl(fm, 'manq')?.addEventListener('input', e => { SH.manQ = e.target.value; const box = document.getElementById('shMans'), t = document.createElement('div'); t.innerHTML = shManualsHtml(); box.replaceWith(t.querySelector('#shMans')); });
  if (SH.keep) { Object.entries(SH.keep).forEach(([k, v]) => { const el = shEl(fm, k); if (el && el.type !== 'checkbox') el.value = v; }); SH.keep = null; }
}
// Keep what was typed across a redraw (picking a picture, picking a machine)
function shKeep(fm) { SH.keep = {}; ['wrong', 'text', 'item', 'cost', 'qty', 'link', 'why', 'what', 'who'].forEach(k => { const el = shEl(fm, k); if (el && k !== 'text') SH.keep[k] = el.value; }); if (SH.scr === 'note' && shEl(fm, "text")) SH.keep.text = shEl(fm, "text").value; }
function shEl(fm, n) { return fm.querySelector(`[name="${n}"]`); }
function shGo(scr, m = null) { SH.scr = scr; SH.m = m; SH.pic = ''; SH.text = ''; SH.msg = ''; shDraw(); window.scrollTo(0, 0); }
async function shSend(values, okMsg, fm) {
  const err = document.getElementById('rqErr'); if (err) err.textContent = '';
  const btn = fm.querySelector('.btn.wide'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
  const r = await rqCall({ action: 'send', type: 'shop', k: RQ.k, name: shName(), values });
  if (r.error) { if (btn) { btn.disabled = false; btn.textContent = 'Send'; } if (err) err.textContent = r.error; return; }
  await shLoad(); SH.scr = 'home'; SH.m = null; SH.pic = ''; SH.text = ''; shDraw(); SH.msg = '';
  rqBox().querySelector('.rq .rq-sub')?.insertAdjacentHTML('afterend', `<div class="sh-ok">✓ ${esc(okMsg)} The office will see it.</div>`);
  window.scrollTo(0, 0);
}
async function shAct(k, id, fm) {
  const v = n => (shEl(fm, n)?.value || '').trim();
  const need = (n, msg) => { const el = shEl(fm, n); if (el && !el.value.trim()) { el.classList.add('need'); document.getElementById('rqErr').textContent = msg; el.focus(); return true; } };
  const d = SH.board && shView();
  const needWho = () => need('who', 'Type your name.');
  if (k === 'retry') { await shLoad(); return shDraw(); }
  if (k === 'home') { await shLoad(); return shGo('home'); }
  if (k === 'mang') { SH.manG = id || ''; shDraw(); return window.scrollTo(0, 0); }
  if (k === 'manuals') { SH.manG = ''; SH.manQ = ''; }
  if (k === 'picdel') { shKeep(fm); SH.pic = ''; return shDraw(); }
  if (['broken', 'part', 'status', 'fixed', 'manuals'].includes(k)) { if (k === 'status' || k === 'manuals') await shLoad(); return shGo(k); }
  if (k === 'pickpart') return shGo('part', id);
  if (k === 'pickfixed') return shGo('fixed', id);
  if (k === 'tonote') return shGo('note', SH.m);
  if (k === 'arrived') {
    const p = d.purchases.find(x => x.id === id); if (!p) return;
    if (needWho()) return;
    const a = await ask('Did the part come?', `<p>📦 <b>${esc(p.item)}</b></p>`, [{ label: 'Go back', value: null }, { label: '⚠ Wrong or damaged', cls: 'red', value: 'bad' }, { label: '✓ Yes, it’s here', cls: 'ok', value: 'here' }]);
    if (!a) return;
    let problem = '', note = '';
    if (a === 'bad') {
      const keep = ev => { if (ev.target.id === 'shBad') note = ev.target.value; };
      document.addEventListener('input', keep);
      const b = await ask('What happened?', '<textarea id="shBad" placeholder="What is wrong with it?" style="width:100%;min-height:80px"></textarea>', [{ label: 'Go back', value: null }, { label: 'Came damaged', cls: 'red', value: 'damaged' }, { label: 'Wrong part', cls: 'red', value: 'wrong' }]);
      document.removeEventListener('input', keep);
      if (!b) return; problem = b;
    }
    const r = await rqCall({ action: 'send', type: 'shop', k: RQ.k, name: shName(), values: { act: 'arrived', part: id, problem, note } });
    if (r.error) return ask('Not sent', `<p>${esc(r.error)}</p>`, [{ label: 'OK', value: null }]);
    await shLoad(); SH.msg = `${problem ? '⚠ Problem with ' : '✓ '}${esc(p.item)}${problem ? '' : ' marked here'}. The office will see it.`; SH.scr = 'status'; return shDraw();
  }
  if (k === 'send-broken') {
    if (needWho() || need('text', 'Type the name, number or serial #.') || need('wrong', 'Say what’s wrong.')) return;
    const m = SH.m ? d.equipment.find(x => x.id === SH.m) : eqFind(v('text'), d.equipment);
    if (m && eqIsOpen(m)) { SH.m = m.id; shKeep(fm); return shDraw(); }
    return shSend({ act: 'broken', equip: m?.id || '', text: m?.name || v('text'), wrong: v('wrong'), photo: SH.pic }, 'Reported.', fm);
  }
  if (k === 'send-note') {
    if (needWho() || need('text', 'Type the note.')) return;
    return shSend({ act: 'note', equip: SH.m, text: v('text'), photo: SH.pic }, 'Note sent.', fm);
  }
  if (k === 'send-part') {
    if (needWho() || need('item', 'Type the part.')) return;
    const m = d.equipment.find(x => x.id === SH.m);
    if (!(await ask('Send this part request?', `<ul class="ask-list"><li>📦 <b>${esc(v('item'))}</b>${Number(v('qty')) > 1 ? ' × ' + esc(v('qty')) : ''}</li>${v('cost') ? `<li>Cost ${esc(money(moneyParse(v('cost')) || 0))}${Number(v('qty')) > 1 ? ' each' : ''}</li>` : ''}<li>For ${esc(m?.name || '')}</li>${v('link') ? '<li>With a website link</li>' : ''}</ul>`, [{ label: 'Go back', value: false }, { label: 'Send', cls: 'pri', value: true }]))) return;
    return shSend({ act: 'part', equip: SH.m, item: v('item'), qty: v('qty') || '1', cost: v('cost'), link: v('link'), why: v('why'), photo: SH.pic }, 'Part request sent.', fm);
  }
  if (k === 'send-right') return shSendRight(fm, d);
  if (k === 'send-fixed') {
    if (shFixPartsMissing(fm)) return;
    if (needWho() || need('what', 'Say what you fixed.')) return;
    if (!shEl(fm, "tested").checked) { document.getElementById('rqErr').textContent = 'Tick “I tested it and it works” first.'; return; }
    const m = d.equipment.find(x => x.id === SH.m);
    if (!(await ask('Mark it fixed?', `<ul class="ask-list"><li>✅ <b>${esc(m?.name || '')}</b></li><li>${esc(v('what'))}</li><li>Tested and working</li></ul>`, [{ label: 'Go back', value: false }, { label: 'Mark fixed', cls: 'ok', value: true }]))) return;
    return shSend({ act: 'fixed', equip: SH.m, what: v('what'), tested: true, parts: shFixParts(fm) }, 'Marked fixed.', fm);
  }
}

// ---------- Older data moves over (nothing is lost) ----------
const _eqMigrate = migrate;
migrate = function () {
  _eqMigrate();
  if (window.OFFICE_REQ_PAGE) return;
  db.equipment.forEach(e => {
    if (e.status === 'schedule' || e.status === 'shop') e.status = 'repair';
    if (e.status === 'service') e.status = 'working';
    if (eqIsOpen(e) && !e.repairId) { e.repairId = uid(); e.brokeAt ||= e.at ? ymd(e.at) : today(); }
    e.notes ||= [];
    // "Part ordered" typed on the machine (before 2026-11-30 evening) becomes a Purchasing part
    if (e.partName && eqIsOpen(e)) {
      db.purchases.push({ id: 'eqp_' + e.id + '_' + e.repairId, item: e.partName, qty: 1, price: Number(e.partCost) || '', link: e.partSite || '', supplierEmail: e.partEmail || '', eta: e.partEta || '', docId: e.partDocId || '',
        by: 'Office Manager', equipment: e.name, equipId: e.id, repairId: e.repairId, status: 'ordered', at: Date.now(), orderedAt: Date.now() });
    }
    if (e.parts && eqIsOpen(e)) e.notes.push({ at: Date.now(), by: '', text: 'Parts: ' + e.parts });
    ['partName', 'partSite', 'partCost', 'partEta', 'partEmail', 'partDocId', 'parts', 'fixStart'].forEach(k => delete e[k]);
  });
  // (Purchase Requests typed "for" a machine used to be tied to its repair here; stopped 2026-12-02: the two are separate.
  // A part for a machine is asked from the machine file / shop QR code.)
  db.purchases.forEach(p => {
    if (p.delivery && !p.eta) p.eta = p.delivery;                  // Smart Scan used to keep the date as "delivery"
    if (p.equipId || !p.equipment || ['received', 'declined'].includes(p.status)) return;
    return;
  });
};

// The shop QR code
QR_TYPES.shop = { ico: '🔧', label: 'Shop equipment', list: 'equipment', page: 'shop', fields: () => [], staff: [], prefill: null, words: 'Scan to report broken equipment, ask for a part or mark it fixed' };

Object.assign(actions, {
  eqNeeds: () => eqNeedsWin(),
  eqWatch: () => eqNeedsWin(true),
  eqFind: () => eqFindWin(),
  manWin: () => manWin(),
  eqQr: () => qrPrintCodes([{ type: 'shop', fill: '', words: QR_TYPES.shop.words }]),
  purOpenEq: async el => { await purOpen(el.dataset.id); eqRedrawAll(); }
});

// 🛠️ Repair sites (owner 2026-12-01): the Contacts page's "Equipment repair" contacts, as quick links on the Equipment
// page, ⭐ starred first. A chip with a website opens it in a new tab; one without opens their contact file (add it there).
// "+ Add site" = a new Equipment repair contact. Nothing is stored here: Contacts is the one list.
function eqSitesHtml() {
  if (typeof contacts !== 'function') return '';
  const list = contacts().filter(c => c.section === 'repair')
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b)));
  const chip = c => c.website
    ? `<a class="eqs-chip${c.important ? ' star' : ''}" href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener" title="${esc(ctWebShow(c.website))}">${c.important ? '⭐ ' : '🌐 '}${esc(ctTitle(c))} <span>↗</span></a>`
    : `<a href="#" class="eqs-chip none" data-action="ctOpen" data-id="${c.id}" title="No website yet: open their contact file to add one">${esc(ctTitle(c))} <span>+ site</span></a>`;
  return `<div class="eq-sites"><b>🛠️ Repair sites</b>${list.map(chip).join('') || '<span class="muted small">None yet. Add the websites you order repair parts from.</span>'}<button class="eqs-add" data-eq-site-add>+ Add site</button></div>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-eq-site-add]')) return;
  e.preventDefault();
  if (await ctNew({ section: 'repair' })) render();
});

// 🔁 Back again (owner 2026-12-01): a machine marked fixed, then found still not working and put back on Broken.
// The last repair was closed in the last 30 days and the machine is broken again = "Needs fixing again".
function eqAgain(m) {
  if (!m || !eqIsOpen(m)) return null;
  const r = (m.repairs || []).filter(x => x.fixedAt).slice(-1)[0];
  if (!r || (Date.parse(m.brokeAt || today()) - Date.parse(r.fixedAt)) > 30 * 864e5) return null;
  return r;
}
function eqAgainHtml(m) {
  const r = eqAgain(m); if (!r) return '';
  return `<div class="eq-again">🔁 <b>Needs fixing again</b> · marked fixed ${eqDay(r.fixedAt)}${r.fixedBy ? ' by ' + esc(r.fixedBy) : ''}, but it still wasn’t working</div>`;
}
// A "fixed" the shop sent that the office already filed (it closed a repair that day) is not waiting any more
function eqFixFiled(m, r) { return (m.repairs || []).some(x => x.fixedAt === ymd(r.at) && (!x.fixedBy || x.fixedBy === r.name)); }

// ---------- ✅ Mark fixed: what happened to each part (owner 2026-12-01: "did you use this part? was it wrong? do we
// need to order a different one?") ----------
// Every part on the repair gets a pick. Here: ✓ Used it / ✗ Didn't use it (send it back) / ⚠ Wrong part.
// Not here yet: Don't need it any more / Still need it. A wrong part opens "Still need the right part?": Yes = it is
// NOT marked fixed; the wrong part is reported and the right part is asked for instead (stays on Broken).
const SH_USE = {
  here: [['used', '✓ Used it'], ['unused', '✗ Didn’t use it · send it back'], ['wrong', '⚠ Wrong part']],
  wait: [['notneeded', 'Don’t need it any more'], ['still', 'Still need it']]
};
function shFixPartsHtml(d, m) {
  const ps = eqBoardParts(d, m).filter(p => !p.sent && p.status !== 'declined');
  if (!ps.length) return '';
  return `<div class="sh-lbl">Parts for this repair</div>${ps.map(p => {
    const here = p.status === 'received', st = eqPartState(p);
    return `<div class="sh-use" data-use="${p.id}"><div class="sh-use-t">📦 <b>${esc(p.item)}</b>${Number(p.qty) > 1 ? ' × ' + num(p.qty) : ''} <span class="pill ${st.cls}">${esc(st.label)}</span></div>
      <div class="sh-use-q">${here ? 'Did you use this part?' : 'It isn’t here yet. Do you still need it?'}</div>
      <div class="sh-use-opts">${SH_USE[here ? 'here' : 'wait'].map(([k, l]) => `<label class="sh-opt ${k}"><input type="radio" name="use_${p.id}" value="${k}"> ${l}</label>`).join('')}</div></div>`;
  }).join('')}
  <div class="sh-wrongbox"><div class="sh-use-q">⚠ A part was wrong. Do you still need the right part to fix it?</div>
    <div class="sh-use-opts"><label class="sh-opt"><input type="radio" name="right" value="no"> No, it works without it</label><label class="sh-opt wrong"><input type="radio" name="right" value="yes"> Yes, order the right part</label></div></div>`;
}
function shRightHtml() {
  return `<div class="sh-rightfields"><div class="sh-already">It won’t be marked fixed. The office is told the part was wrong, and the right part is asked for. It stays on Broken.</div>
    <div class="fld"><label>What part do we need? *</label><input name="ritem" autocomplete="off" placeholder="Part number / description of the right part"></div>
    <div class="fld"><label>Website link</label><input name="rlink" type="url" placeholder="Paste the page where it can be bought" autocomplete="off"></div>
    <div class="fld"><label>What was wrong with the one that came</label><textarea name="rwhy" placeholder="e.g. Wrong size, wrong model"></textarea></div>
    <div class="rq-err" id="rqErr2"></div><button type="button" class="btn pri wide" data-sh="send-right">Send: wrong part + ask for the right one</button></div>`;
}
function shFixWire() {
  const fm = rqBox().querySelector('.rq'); if (!fm) return;
  const sync = () => {
    const wrong = [...fm.querySelectorAll('.sh-use input:checked')].some(i => i.value === 'wrong');
    const right = wrong && fm.querySelector('input[name="right"]:checked')?.value === 'yes';
    fm.classList.toggle('sh-wrongon', wrong); fm.classList.toggle('sh-rightneed', right);
    fm.querySelectorAll('.sh-use').forEach(b => b.classList.toggle('picked', !!b.querySelector('input:checked')));
  };
  fm.addEventListener('change', e => { if (e.target.matches('.sh-use input, input[name="right"]')) sync(); });
  sync();
}
function shFixPicks(fm) { return [...fm.querySelectorAll('.sh-use')].map(b => [b.dataset.use, b.querySelector('input:checked')?.value || '']); }
function shFixParts(fm) { return shFixPicks(fm).map(([id, k]) => id + ':' + k).join(','); }
function shFixPartsMissing(fm) {
  const miss = shFixPicks(fm).filter(([, k]) => !k);
  const err = document.getElementById('rqErr');
  fm.querySelectorAll('.sh-use').forEach(b => b.classList.toggle('need', !b.querySelector('input:checked')));
  if (miss.length) { if (err) err.textContent = 'Pick what happened to each part first.'; fm.querySelector('.sh-use.need')?.scrollIntoView({ block: 'center' }); return true; }
  if (fm.classList.contains('sh-wrongon') && !fm.querySelector('input[name="right"]:checked')) { if (err) err.textContent = 'Say if you still need the right part.'; return true; }
  return false;
}
async function shSendRight(fm, d) {
  const err = document.getElementById('rqErr2'), v = n => (shEl(fm, n)?.value || '').trim();
  const who = shEl(fm, 'who'); if (!who?.value.trim()) { who?.classList.add('need'); err.textContent = 'Type your name.'; return who?.focus(); }
  if (!v('ritem')) { shEl(fm, 'ritem').classList.add('need'); err.textContent = 'Say what part we need.'; return; }
  const m = d.equipment.find(x => x.id === SH.m);
  const wrong = shFixPicks(fm).filter(([, k]) => k === 'wrong').map(([id]) => d.purchases.find(p => p.id === id)).filter(Boolean);
  if (!(await ask('Ask for the right part?', `<ul class="ask-list"><li>🔧 <b>${esc(m?.name || '')}</b> stays on Broken</li>${wrong.map(p => `<li>⚠ Wrong part: ${esc(p.item)}</li>`).join('')}<li>📦 Ask for: <b>${esc(v('ritem'))}</b></li></ul>`, [{ label: 'Go back', value: false }, { label: 'Send', cls: 'pri', value: true }]))) return;
  const btn = fm.querySelector('[data-sh="send-right"]'); btn.disabled = true; btn.textContent = 'Sending…';
  for (const p of wrong) {
    const r = await rqCall({ action: 'send', type: 'shop', k: RQ.k, name: shName(), values: { act: 'arrived', part: p.id, problem: 'wrong', note: v('rwhy') || 'Found out while fixing it' } });
    if (r.error) { btn.disabled = false; btn.textContent = 'Send: wrong part + ask for the right one'; err.textContent = r.error; return; }
  }
  return shSend({ act: 'part', equip: SH.m, item: v('ritem'), qty: '1', link: v('rlink'), why: 'The right part (the one that came was wrong' + (v('rwhy') ? ': ' + v('rwhy') : '') + ')' }, 'Wrong part reported and the right part asked for.', fm);
}
// Office side: what the shop said about each part when it marked the machine fixed (`p.shopUse`)
const EQ_USE_TXT = { used: '✓ Used', unused: '✗ Not used · send it back', wrong: '⚠ Wrong part · send it back', notneeded: 'Not needed any more · cancel it', still: 'Still needed' };
function eqApplyUse(parts, who, at) {
  const out = [];
  String(parts || '').split(',').forEach(x => {
    const [id, k] = x.split(':'); const p = id && byId(db.purchases, id); if (!p || !EQ_USE_TXT[k]) return;
    Object.assign(p, { shopUse: k, shopUseBy: who, shopUseAt: at });
    if (k === 'wrong' && !p.problem) Object.assign(p, { problem: 'wrong', problemNote: 'Found out while fixing it', problemBy: who, problemAt: at });
    out.push(`${p.item}: ${EQ_USE_TXT[k]}`);
  });
  return out;
}
// Parts the office still has to do something about: not used / wrong (send back), not needed any more (cancel)
function eqUseTodo(p) { return ['unused', 'wrong', 'notneeded'].includes(p.shopUse) && !p.useDone && p.status !== 'declined'; }

// ---------- 📘 Owner manuals (owner 2026-12-01: "files and video links for instruction manuals and YouTube links… without
// taking up all of our storage") ----------
// db.manuals = [{ id, title, for (machine type or name, free text), type 'file' | 'video' | 'link', url, fileId, size, mime, at, by }].
// YouTube videos and website links are just the address (no storage). A PDF / file goes into private file storage
// "office-files" (fileSave, like scans; max 50 MB each). The shop's QR page lists them (office-request "shop" sends them
// with a 1-hour link for files). Office: Equipment page → 📘 Owner manuals.
const MAN_KIND = { file: ['📄', 'PDF / file'], video: ['▶️', 'YouTube video'], link: ['🌐', 'Website'] };
const MAN_MAX_MB = 50;
function manList() { return (db.manuals ||= []); }
function manFors() { return [...new Set([...db.equipment.flatMap(e => [e.kind, e.name]), ...manList().map(m => m.for)].filter(Boolean))].sort(); }
function manUrl(u) { u = String(u || '').trim(); return !u ? '' : /^(https?:|blob:)/i.test(u) ? u : 'https://' + u; }
async function manOpen(id) {
  const m = byId(manList(), id); if (!m) return;
  if (m.type !== 'file') return window.open(manUrl(m.url), '_blank', 'noopener');
  toast('📄 Opening…');
  const f = await fileGet(m.fileId); if (!f?.blob) return toast('⚠ Couldn’t open the file. Check the signal and try again.');
  window.open(URL.createObjectURL(f.blob), '_blank', 'noopener');
}
function manRowHtml(m) {
  const [ico, lbl] = MAN_KIND[m.type] || MAN_KIND.link;
  return `<div class="man-row"><button type="button" class="man-open" data-man="open" data-id="${m.id}"><span class="man-ico">${ico}</span><span><b>${esc(m.title)}</b><small>${esc(lbl)}${m.size ? ' · ' + (m.size / 1048576).toFixed(1) + ' MB' : ''}${m.by ? ' · added by ' + esc(m.by) : ''}</small></span></button>
    <button type="button" class="btn sm" data-man="edit" data-id="${m.id}" title="Edit">✏️</button><button type="button" class="btn sm" data-man="del" data-id="${m.id}" title="Delete">🗑</button></div>`;
}
// 📘 Owner manuals = a board of machine FILES (owner 2026-12-01: "the picture is the file, you open it and paste all the
// links in it… then go back and add another piece of equipment, it starts a new file… like all our other boards").
// A machine = its picture record in db.manualPics { id, for, photo } (made by + Add machine, so a new file can be empty)
// + every db.manuals entry with the same "for". Board → tap a tile = that machine's file (picture, links, add more).
function manMachines() {
  const names = new Map();
  manPics().forEach(p => p.for && names.set(norm(p.for), p.for));
  manList().forEach(m => { const g = m.for || 'Other'; if (!names.has(norm(g))) names.set(norm(g), g); });
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}
function manOf(g) { return manList().filter(m => norm(m.for || 'Other') === norm(g)); }
function manWin() {
  let q = '', open = '';
  const w = eqWin('📘 Owner manuals', () => {
    const used = manList().reduce((a, m) => a + (m.size || 0), 0);
    const foot = `<div class="hint" style="margin-top:12px">The shop sees these on the QR page under 📘 Owner manuals. YouTube videos and website links take no storage. Files use ${(used / 1048576).toFixed(1)} MB so far (the plan includes 100 GB; a manual is usually 1–10 MB).</div>`;
    if (open) {
      const p = manPicOf(open), list = manOf(open).sort((a, b) => a.title.localeCompare(b.title));
      return `<button type="button" class="btn sm" data-man="board">‹ All machines</button>
        <div class="manf-head">${p?.photo ? `<img class="manf-pic" ${picAttr(p.photo)} alt="">` : '<div class="manf-pic none">🖼<small>No picture yet</small></div>'}
          <div class="manf-info"><h2>${esc(open)}</h2><div class="muted small">${list.length} video${list.length === 1 ? '' : 's'} / manual${list.length === 1 ? '' : 's'}</div>
            <div class="manf-btns"><button type="button" class="btn sm" data-man="pic" data-g="${esc(open)}">🖼 ${p?.photo ? 'Change picture' : 'Add picture'}</button><button type="button" class="btn sm" data-man="rename">✏️ Rename</button><button type="button" class="btn sm red" data-man="delmachine">🗑 Delete machine</button></div></div></div>
        <div class="man-add"><button type="button" class="btn pri" data-man="add-file">📄 Add a PDF / file</button><button type="button" class="btn" data-man="add-video">▶️ Add a YouTube video</button><button type="button" class="btn" data-man="add-link">🌐 Add a website link</button></div>
        ${list.map(manRowHtml).join('') || '<div class="empty">Nothing in this file yet. Add a PDF, a YouTube video or a website link above.</div>'}${foot}`;
    }
    const all = manMachines().filter(g => !q || norm(g + ' ' + manOf(g).map(m => m.title).join(' ')).includes(norm(q)));
    return `<input class="man-q" data-man-q placeholder="🔎 Search machines or manuals" value="${esc(q)}">
      <div class="man-board"><button type="button" class="man-tile man-new" data-man="newmachine"><span class="man-tile-pic">＋</span><b>Add machine</b><small>Starts a new file</small></button>
      ${all.map(g => { const p = manPicOf(g), n = manOf(g).length;
        return `<button type="button" class="man-tile" data-man="openmachine" data-g="${esc(g)}">${p?.photo ? `<img class="man-tile-pic" ${picAttr(p.photo)} alt="">` : '<span class="man-tile-pic">📘</span>'}<b>${esc(g)}</b><small>${n} video${n === 1 ? '' : 's'} / manual${n === 1 ? '' : 's'}</small></button>`; }).join('')}</div>
      ${!all.length && q ? '<div class="empty">Nothing matches.</div>' : ''}${foot}`;
  });
  w.bg.addEventListener('input', e => { if (e.target.matches('[data-man-q]')) { q = e.target.value; w.redraw(); const i = w.bg.querySelector('[data-man-q]'); i.focus(); i.setSelectionRange(q.length, q.length); } });
  w.bg.addEventListener('click', async e => {
    const b = e.target.closest('[data-man]'); if (!b) return;
    const k = b.dataset.man, m = b.dataset.id && byId(manList(), b.dataset.id);
    if (k === 'board') { open = ''; return w.redraw(); }
    if (k === 'openmachine') { open = b.dataset.g; return w.redraw(); }
    if (k === 'newmachine') {
      const v = await form('＋ Add machine', [{ name: 'name', label: 'Machine name', required: true, placeholder: 'e.g. Dehu 1200, Phoenix 200 Max, Air mover', list: manFors(), hint: 'Then add its picture and paste in its videos, manuals and links.' }], { saveLabel: 'Start the file' });
      if (!v) return;
      const name = v.name.trim(), have = manMachines().find(g => norm(g) === norm(name));
      if (!have) { manPics().push({ id: uid(), for: name, photo: '', at: Date.now() }); await saveDb(); }
      open = have || name; w.redraw();
      if (!have) { if (await manSetPic(open)) w.redraw(); }
      return;
    }
    if (k === 'open') return manOpen(m.id);
    if (k === 'pic') { if (await manSetPic(b.dataset.g)) w.redraw(); return; }
    if (k === 'rename') {
      const v = await form('✏️ Rename machine', [{ name: 'name', label: 'Machine name', required: true, value: open }]);
      if (!v || !v.name.trim() || v.name.trim() === open) return;
      const to = v.name.trim();
      if (manMachines().some(g => norm(g) === norm(to) && norm(g) !== norm(open))) return ask('Already a machine with that name', `There is already a file called <b>${esc(to)}</b>. Pick another name.`, [{ label: 'OK', value: 1 }]);
      manOf(open).forEach(x => { x.for = to; }); const p = manPicOf(open); if (p) p.for = to; else manPics().push({ id: uid(), for: to, photo: '', at: Date.now() });
      await saveDb(); open = to; w.redraw(); return toast('Renamed');
    }
    if (k === 'delmachine') {
      const list = manOf(open);
      if (!(await ask('Delete this machine?', `<b>${esc(open)}</b> and everything in its file (${list.length} video${list.length === 1 ? '' : 's'} / manual${list.length === 1 ? '' : 's'}) come off the list. The shop won’t see it any more. The machines on the Equipment page are not touched.`, [{ label: 'Go back', value: false }, { label: '🗑 Delete machine', cls: 'red', value: true }]))) return;
      list.forEach(x => { if (x.fileId) fileDel(x.fileId); });
      db.manuals = manList().filter(x => !list.includes(x)); db.manualPics = manPics().filter(p => norm(p.for) !== norm(open));
      await saveDb(); open = ''; w.redraw(); return toast('Deleted');
    }
    if (k === 'add-video' || k === 'add-link') { if (await manEdit({ type: k === 'add-video' ? 'video' : 'link', for: open })) w.redraw(); }
    if (k === 'add-file') {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.pdf,application/pdf,image/*,.doc,.docx';
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return;
        if (f.size > MAN_MAX_MB * 1048576) return ask('File too big', `This file is ${(f.size / 1048576).toFixed(0)} MB. Files can be up to ${MAN_MAX_MB} MB. Most manuals are on the maker’s website: add it as a 🌐 website link instead.`, [{ label: 'OK', value: 1 }]);
        if (await manEdit({ type: 'file', for: open, title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') }, f)) w.redraw();
      };
      inp.click();
    }
    if (k === 'edit' && m) { if (await manEdit(m)) w.redraw(); }
    if (k === 'del' && m) {
      if (!(await ask('Delete this?', `<b>${esc(m.title)}</b> comes out of the file${m.type === 'file' ? ' and the file is deleted' : ''}. The shop won’t see it any more.`, [{ label: 'Go back', value: false }, { label: '🗑 Delete', cls: 'red', value: true }]))) return;
      db.manuals = manList().filter(x => x.id !== m.id); await saveDb(); if (m.fileId) fileDel(m.fileId); w.redraw(); toast('Deleted');
    }
  });
}
async function manEdit(m, file) {
  const isNew = !m.id, link = m.type !== 'file';
  const v = await form(isNew ? `${MAN_KIND[m.type][0]} Add ${MAN_KIND[m.type][1].toLowerCase()}` : '✏️ Edit manual', [
    { name: 'title', label: 'Title', required: true, value: m.title || '', placeholder: 'e.g. LGR 3500i owner manual' },
    ...(m.for ? [] : [{ name: 'for', label: 'Which machine or type', value: '', list: manFors(), hint: 'e.g. Dehumidifier, or one machine like Dehu #12. Manuals are grouped by this.' }]),
    ...(link ? [{ name: 'url', label: m.type === 'video' ? 'YouTube link' : 'Website link', required: true, value: m.url || '', placeholder: 'Paste the link' }] : [])
  ], { saveLabel: isNew ? 'Add it' : 'Save' });
  if (!v) return false;
  if (link && !/\./.test(v.url)) { toast('⚠ That link doesn’t look right'); return false; }
  const who = typeof whoAmI === 'function' ? whoAmI() : '';
  if (isNew) {
    const rec = { id: uid(), type: m.type, title: v.title.trim(), for: (v.for || m.for || '').trim(), url: link ? v.url.trim() : '', at: Date.now(), by: who };
    if (file) { rec.fileId = 'man_' + rec.id; rec.size = file.size; rec.mime = file.type; await fileSave({ id: rec.fileId, blob: file, name: file.name, type: file.type, at: Date.now() }); }
    manList().push(rec);
  } else Object.assign(m, { title: v.title.trim(), for: (v.for || m.for || '').trim(), ...(link ? { url: v.url.trim() } : {}) });
  await saveDb(); toast(isNew ? '📘 Added' : 'Saved'); return true;
}
// Shop QR page: 📘 Owner manuals (board.manuals from office-request: { id, title, for, type, url })
function shManualsHtml() {
  return `<div class="fld"><input name="manq" value="${esc(SH.manQ || '')}" placeholder="🔎 Search a machine or manual" autocomplete="off"></div><div id="shMans">${shManBody()}</div>`;
}

// ---------- 📘 Owner manuals: a picture per machine (owner 2026-12-01: "picture first, then you click on the picture to see
// all the videos and PDFs") ----------
// db.manualPics = [{ id, for, photo }] (photo = 'pic:<file id>' once picSweep moved it to file storage). Matched to a
// manual group by its "Which machine or type" words (norm). Office: 🖼 Picture on each group header in 📘 Owner manuals.
// Shop page: the manuals screen starts with one picture tile per machine; tap = that machine's videos / PDFs / links.
function manPics() { return (db.manualPics ||= []); }
function manPicOf(g) { return manPics().find(p => norm(p.for) === norm(g)); }
function manGroupHead(g) {
  const p = manPicOf(g);
  return `<div class="man-g">${p?.photo ? `<img class="man-gpic" ${picAttr(p.photo)} alt="">` : '<span class="man-gpic none">🖼</span>'}<span>${esc(g)}</span>
    ${g === 'Other' ? '' : `<button type="button" class="btn sm" data-man="pic" data-g="${esc(g)}">🖼 ${p?.photo ? 'Change picture' : 'Add picture'}</button>`}</div>`;
}
async function manSetPic(g) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  return new Promise(res => {
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return res(false);
      const photo = await shrinkPhoto(f, 900);
      const p = manPicOf(g);
      if (p) Object.assign(p, { photo, at: Date.now() }); else manPics().push({ id: uid(), for: g, photo, at: Date.now() });
      await saveDb(); toast('🖼 Picture saved'); res(true);
    };
    inp.click();
  });
}
// Shop page: the machine tiles, or one machine's manuals (SH.manG), or search results across all of them
function shManGroups() {
  const groups = {};
  (SH.board?.manuals || []).forEach(m => (groups[m.for || 'Other'] ||= []).push(m));
  return groups;
}
function shManPic(g) { return (SH.board?.manPics || []).find(p => norm(p.for) === norm(g))?.url || ''; }
function shManItem(m) {
  return `<a class="sh-man" href="${esc(manUrl(m.url))}" target="_blank" rel="noopener"><span>${(MAN_KIND[m.type] || MAN_KIND.link)[0]}</span><b>${esc(m.title)}</b><small>${m.type === 'video' ? 'Watch' : m.type === 'file' ? 'Open' : 'Open site'} ›</small></a>`;
}
function shManBody() {
  const groups = shManGroups(), names = Object.keys(groups).sort();
  if (SH.manQ) {
    const hit = m => norm([m.title, m.for].join(' ')).includes(norm(SH.manQ));
    const found = names.filter(g => groups[g].some(hit));
    return found.map(g => `<div class="sh-lbl">${esc(g)}</div>${groups[g].filter(hit).map(shManItem).join('')}`).join('') || '<div class="empty">Nothing matches.</div>';
  }
  if (SH.manG && groups[SH.manG]) {
    const pic = shManPic(SH.manG);
    return `<button type="button" class="btn sh-back" data-sh="mang" data-id="">‹ All machines</button>
      <div class="sh-manhead">${pic ? `<img src="${esc(pic)}" alt="">` : ''}<b>${esc(SH.manG)}</b></div>${groups[SH.manG].map(shManItem).join('')}`;
  }
  return names.length ? `<div class="sh-mangrid">${names.map(g => { const pic = shManPic(g), n = groups[g].length;
    return `<button type="button" class="sh-mantile" data-sh="mang" data-id="${esc(g)}">${pic ? `<img src="${esc(pic)}" alt="">` : '<span class="sh-mantile-ico">📘</span>'}<b>${esc(g)}</b><small>${n} video${n === 1 ? '' : 's'} / manual${n === 1 ? '' : 's'}</small></button>`; }).join('')}</div>`
    : '<div class="empty">No manuals yet. Ask the office to add them.</div>';
}
