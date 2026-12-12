/* 🚚 Trucks/Cars = truck TILES that open a truck FILE (owner 2026-11-30, from their two pictures: "a tile is like
   the front of a file and then you open up the file").
   db.trucks = [{ id, num, year, make, model, mileage, vin, plate, regExp, insExp, service: [work logged by hand] }]
   A truck's maintenance requests stay in db.truckReqs (QR codes + "+ New request"), matched by number (trKey).
   A number that only appears on a request shows as a tile too, and becomes a truck when its details are saved.
   The file = three columns (owner 2026-11-30, round 2):
     1. Open requests (status open / repair).
     2. Next service due: for each kind of service (oil change, tires…) the LAST time it was done and when it is due
        next (date and / or mileage). A newer one of the same kind replaces the older follow-up.
     3. Work done: the running log of EVERYTHING done to the truck, follow-ups or not (no follow-up shown there).
   Work done = finished requests (r.doneNote, cost, mileage, svc, nextDate, nextMiles) + work logged by hand
   (t.service [{ id, date, what, miles, cost, note, svc, nextDate, nextMiles }]).
   Tile status is worked out, never typed: In Repair → Needs Service (open request or a service overdue) →
   Service Soon (14 days / 500 mi) → Ready. Every save asks first. */

const TF = { key: '', pic: 0 };
const TF_SERVICES = ['Oil change', 'Tire rotation', 'New tires', 'Brakes', 'Transmission service', 'Coolant flush', 'Air filter', 'Inspection', 'DEQ / emissions test'];

const _tfMig = migrate;
migrate = function () {
  _tfMig();
  db.trucks ||= [];
  db.settings.truckServices ||= TF_SERVICES.slice();
  // Cost questions moved from At mechanic to Quotes (2026-11-30): carry older ones over once
  for (const r of db.truckReqs || []) {
    const m = r.mech; if (!m || r.quote) continue;
    if ((m.estCost !== '' && m.estCost != null) || m.quoteUnsure || m.approval) r.quote = { q1shop: m.estCost !== '' && m.estCost != null ? m.shop || '' : '', q1amt: m.estCost ?? '', waiting: !!m.quoteUnsure, approval: m.approval || 'waiting', at: m.at || Date.now() };
  }
};

// ---------- Data ----------
function tfTrucks() {
  const out = db.trucks.map(t => ({ ...t, key: t.id, real: t }));
  const have = new Set(db.trucks.map(t => trKey(t.num)));
  [...new Set(db.truckReqs.map(r => trKey(r.truck)).filter(Boolean))].forEach(k => { if (!have.has(k)) { have.add(k); out.push({ key: 'n:' + k, num: k, real: null }); } });
  return out.sort((a, b) => trSort(trKey(a.num), trKey(b.num)));
}
function tfGet(key) { return tfTrucks().find(t => t.key === key) || null; }
function tfKeyOf(num) { const k = trKey(num); const t = db.trucks.find(x => trKey(x.num) === k); return t ? t.id : 'n:' + k; }
function tfReqs(t) { const k = trKey(t.num); return db.truckReqs.filter(r => trKey(r.truck) === k); }
function tfOpenReqs(t) { return tfReqs(t).filter(r => r.status !== 'done').sort((a, b) => (b.status === 'repair') - (a.status === 'repair') || b.at - a.at); }   // in repair first, then newest
const tfNum = v => { const n = numParse(v); return n === '' || n == null || isNaN(n) ? '' : n; };
function tfMiles(t) {
  const all = [t.mileage, ...tfReqs(t).map(r => r.mileage), ...(t.service || []).map(s => s.miles)].map(tfNum).filter(x => x !== '');
  return all.length ? Math.max(...all) : '';
}
function tfName(t) { return [t.year, t.make, t.model].filter(Boolean).join(' '); }
function tfPhotos(t) { return [t.photo, t.photo2, t.photo3, t.photo4].filter(Boolean); }
const tfFirst = s => String(s || '').split(/[.\n]/)[0].trim().slice(0, 70);
// Everything done to the truck, newest first
function tfWork(t) {
  const reqs = tfReqs(t).filter(r => r.status === 'done' && !r.joinedTo).map(r => ({ key: 'r:' + r.id, day: ymd(new Date(r.doneAt || r.at)), at: r.doneAt || r.at,
    what: r.doneNote ? tfFirst(r.doneNote) : tfFirst(r.request), miles: tfNum(r.mileage), cost: r.cost, svc: r.svc || '', nextDate: r.nextDate || '', nextMiles: tfNum(r.nextMiles), by: r.doneBy || r.mech?.shop || '', req: r }));
  const hand = (t.service || []).map(s => ({ key: 's:' + s.id, day: s.date, at: dayOf(s.date).getTime(), what: s.what, miles: tfNum(s.miles), cost: s.cost, svc: s.svc || '', nextDate: s.nextDate || '', nextMiles: tfNum(s.nextMiles), by: s.by, s }));
  return [...reqs, ...hand].sort((a, b) => String(b.day).localeCompare(String(a.day)) || (b.miles || 0) - (a.miles || 0) || b.at - a.at);
}
// For each kind of service, the last time it was done and when it is due next
function tfDue(t) {
  const miles = tfMiles(t), seen = new Set(), out = [];
  for (const w of tfWork(t)) {
    if (!w.svc) continue;
    const k = norm(w.svc); if (seen.has(k)) continue; seen.add(k);
    if (!w.nextDate && w.nextMiles === '') continue;                     // last one had no follow-up
    const dleft = w.nextDate ? daysUntil(w.nextDate) : null, mleft = w.nextMiles !== '' && miles !== '' ? w.nextMiles - miles : null;
    const over = (dleft !== null && dleft < 0) || (mleft !== null && mleft <= 0);
    const soon = !over && ((dleft !== null && dleft <= 14) || (mleft !== null && mleft <= 500));
    const rank = over ? -1e6 + Math.min(dleft ?? 0, (mleft ?? 0) / 40) : Math.min(dleft ?? 1e5, mleft !== null ? mleft / 40 : 1e5);
    out.push({ ...w, over, soon, rank, nextText: [w.nextDate ? fmtDay(w.nextDate, true) : '', w.nextMiles !== '' ? num(w.nextMiles) + ' mi' : ''].filter(Boolean).join(' or ') });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
function tfStatus(t) {
  const open = tfOpenReqs(t), due = tfDue(t);
  if (open.some(r => r.status === 'repair') || due.some(d => (d.req || d.s).round?.status === 'repair')) return ['In Repair', 'amb', '🔧'];
  if (open.length || due.some(d => d.over)) return ['Needs Service', 'red', '🔧'];
  if (due.some(d => d.soon)) return ['Service Soon', 'amb', '📅'];
  return ['Ready', 'grn', '✓'];
}
// Registration / insurance line: ✓ Good (exp. Mar 2027)
function tfExp(day, good) {
  if (!day) return '<span class="muted">Not set</span>';
  const n = daysUntil(day), m = dayOf(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  if (n < 0) return `<b class="tf-bad">✗ Expired</b> <span class="muted">(${m})</span>`;
  if (n <= 30) return `<b class="tf-warn">⚠ Due soon</b> <span class="muted">(exp. ${m})</span>`;
  return `<b class="tf-ok">✓ ${good}</b> <span class="muted">(exp. ${m})</span>`;
}
// The most urgent follow-up, for the tile and the file's top
function tfNextHtml(t) {
  const d = tfDue(t)[0];
  if (!d) return '<span class="muted">Not set</span>';
  return d.over ? `<b class="tf-bad">OVERDUE</b> <span class="muted">(${esc(d.svc)} · ${esc(d.nextText)})</span>` : `<span class="${d.soon ? 'tf-warn' : 'tf-blue'}">${esc(d.svc)} · ${esc(d.nextText)}</span>`;
}
function tfPicHtml(v, cls = '') { return v ? `<img class="${cls}" ${picAttr(v)} alt="Truck">` : `<div class="${cls} tf-nopic">🚚</div>`; }

// ---------- The page: tiles ----------
views.vehicles = {
  html() {
    const list = tfTrucks();
    const open = db.truckReqs.filter(r => r.status !== 'done').length;
    return `<div class="page-head"><h1>🚚 Trucks/Cars</h1><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="tfAdd">+ Add truck</button><button class="btn pri" data-action="trNew">+ New truck request</button></div></div>
      ${tfShopsBarHtml()}<div class="tf-sub muted">${list.length} truck${list.length === 1 ? '' : 's'} · ${open} open request${open === 1 ? '' : 's'}</div>
      <div class="tf-grid">${list.map(tfTileHtml).join('') || '<div class="card empty">No trucks yet. Tap + Add truck.</div>'}</div>`;
  }
};
function tfTileHtml(t) {
  const [st, cls, ico] = tfStatus(t), n = tfOpenReqs(t).length, miles = tfMiles(t);
  const nc = n === 0 ? 'grn' : n === 1 ? 'amb' : 'red';
  return `<div class="tf-tile">
    <div class="tf-ph click" data-action="tfOpen" data-k="${esc(t.key)}">${tfPicHtml(tfPhotos(t)[0], 'tf-img')}
      <span class="tf-num">Truck ${esc(t.num)}</span><span class="tf-st ${cls}">${ico} ${st}</span></div>
    <div class="tf-name">${esc(tfName(t)) || `<span class="muted">${t.real ? 'Year, make and model not set' : 'Only on requests so far · add its details'}</span>`}</div>
    <div class="tf-mid"><div class="tf-facts">
      <div><span class="tf-ico">⏱</span>Mileage: <b>${miles !== '' ? num(miles) + ' mi' : '—'}</b></div>
      <div class="tf-hl"><span class="tf-ico">🔧</span>Next service: ${tfNextHtml(t)}</div>
      <div><span class="tf-ico">📄</span>Registration: ${tfExp(t.regExp, 'Good')}</div>
      <div><span class="tf-ico">🛡</span>Insurance: ${tfExp(t.insExp, 'Active')}</div></div>
      <div class="tf-open ${nc}"><small>Open requests</small><b>${n}</b></div></div>
    <div class="tf-btns"><button class="btn pri tf-view" data-action="tfOpen" data-k="${esc(t.key)}">🔧 View maintenance</button><button class="btn tf-more" data-action="tfMore" data-k="${esc(t.key)}" title="More">⋯</button></div>
  </div>`;
}

// ---------- Truck details (add / edit) ----------
function tfFields() {
  return [
    { name: 'num', label: 'Truck number', required: true, half: true },
    { name: 'year', label: 'Year', half: true },
    { name: 'make', label: 'Make', half: true, list: ['Chevrolet', 'Ford', 'Ram', 'GMC', 'Toyota', 'Isuzu'] },
    { name: 'model', label: 'Model', half: true, hint: 'e.g. Silverado 2500 HD, F-250 Super Duty, E-450 Box Truck' },
    { name: 'mileage', label: 'Mileage', type: 'number', half: true },
    { name: 'plate', label: 'Plate', half: true },
    { name: 'vin', label: 'VIN' },
    { name: 'regExp', label: 'Registration expires', type: 'date', half: true },
    { name: 'insExp', label: 'Insurance expires', type: 'date', half: true }
  ];
}
function tfCheckNum(t) {
  return v => { const k = trKey(v.num); if (!k) return 'Type the truck number'; if (db.trucks.some(x => x !== t && trKey(x.num) === k)) return `Truck ${k} is already on the list`; return ''; };
}
async function tfAdd(pre = {}, onDelete) {
  const v = await form('Add truck', tfFields(), pre, { check: tfCheckNum(null), ...(onDelete ? { onDelete } : {}) });
  if (!v) return null;
  if (!(await sure('Add this truck?', [`Truck ${esc(v.num)}${tfName(v) ? ' · ' + esc(tfName(v)) : ''}`]))) return null;
  const t = { id: uid(), ...v, num: trKey(v.num), service: [], at: Date.now() };
  db.trucks.push(t); await saveDb(); render(); toast('✓ Truck added'); return t;
}
async function tfEdit(key) {
  const x = tfGet(key); if (!x) return;
  if (!x.real) { const t = await tfAdd({ num: x.num }, () => tfRemoveGhost(x)); if (t && TF.key === key) TF.key = t.id; if (t) tfDraw(); return; }
  const t = x.real, old = trKey(t.num);
  const v = await form('Truck ' + t.num, tfFields(), t, { check: tfCheckNum(t), onDelete: () => tfRemove(t) });
  if (!v) return;
  const nk = trKey(v.num), moved = nk !== old ? tfReqs(t).length : 0;
  if (!(await sure('Save these changes?', [`Truck ${esc(nk)}${tfName(v) ? ' · ' + esc(tfName(v)) : ''}`, ...(moved ? [`Its ${moved} request${moved === 1 ? '' : 's'} move to the new number too`] : [])]))) return;
  if (moved) tfReqs(t).forEach(r => { r.truck = nk; });
  Object.assign(t, v, { num: nk }); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
async function tfRemove(t) {
  const n = tfReqs(t).length;
  if (!(await sure(`Remove Truck ${esc(t.num)}?`, [`Its details and the work logged by hand are removed`, ...(n ? [`Its ${n} request${n === 1 ? '' : 's'} stay (the tile comes back with just the number)`] : [])], 'Remove'))) return false;
  db.trucks = db.trucks.filter(x => x !== t); await saveDb(); render(); tfClose(); toast('Removed'); return true;
}

// A tile that only exists because requests / work were logged with its number (no truck was ever made): removing it deletes those
async function tfRemoveGhost(x) {
  const k = trKey(x.num), mine = db.truckReqs.filter(r => trKey(r.truck) === k), n = mine.length;
  if (!(await sure(`Remove Truck ${esc(x.num)}?`, [n ? `This truck was never added, it only shows because of ${n} request${n === 1 ? '' : 's'} / work entr${n === 1 ? 'y' : 'ies'}. ${n === 1 ? 'It is' : 'They are'} deleted too.` : 'Nothing is lost.'], 'Remove'))) return false;
  const ids = new Set(mine.map(r => r.id));
  db.truckReqs = db.truckReqs.filter(r => !ids.has(r.id));
  db.staffReqs = (db.staffReqs || []).filter(r => !ids.has(r.recId));
  await saveDb(); render(); tfClose(); toast('Removed'); return true;
}

// ---------- The truck file ----------
// Our mechanics as tabs across the top (owner 2026-12-03): ⭐ favorites first, a tab opens their contact card; ＋ adds one
function tfMechs() {
  return contacts().filter(c => c.section === 'mechanics')
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b))).slice(0, 8);
}
function tfMechTabsHtml() {
  const tabs = tfMechs().map(c => `<button class="pf-tab tf-mtab" data-action="ctOpen" data-id="${c.id}" title="${esc(ctTitle(c))}${c.name && c.company ? ' · ' + esc(c.name) : ''}${c.phone ? ' · ' + esc(ctPhoneFmt(c.phone)) : ''} · open their contact card"><span>${c.important ? '⭐' : '🔧'}</span><b>${esc(ctTitle(c))}</b></button>`).join('');
  return `<div class="pf-tabs tf-mtabs">${tabs}<button class="pf-tab pf-tab-add" data-action="tfAddMech" title="Add a mechanic (Contacts → Mechanics)">＋${tabs ? '' : ' Add a mechanic'}</button></div>`;
}
async function tfAddMech() {
  const v = await form('🔧 Add a mechanic', [
    { name: 'company', label: 'Shop / company', required: true },
    { name: 'name', label: 'Point of contact' },
    { name: 'phone', label: 'Phone' },
    { name: 'website', label: 'Website' },
    { name: 'important', label: 'Star it', type: 'check', text: '⭐ One of our favorites (shows first)', value: true }
  ], { important: true }, { saveLabel: 'Add mechanic', top: '<div class="hint">It’s saved in Contacts → Mechanics.</div>' });
  if (!v) return;
  const old = contacts().find(c => c.section === 'mechanics' && norm(ctTitle(c)) === norm(v.company));
  const vals = { company: v.company, name: v.name || '', phone: ctPhoneFmt(v.phone || ''), website: v.website || '' };
  if (old) { Object.keys(vals).forEach(k => { if (vals[k]) old[k] = vals[k]; }); old.important = !!v.important || old.important; }
  else contacts().push({ id: uid(), section: 'mechanics', email: '', notes: '', ...vals, important: !!v.important, at: Date.now(), via: 'Truck file' });
  await saveDb(); toast('✓ Mechanic added'); tfDraw();
}
function tfOpen(key) {
  if (!tfGet(key)) return;
  Object.assign(TF, { key, pic: 0 });
  document.getElementById('tfFile')?.remove();
  const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'tfFile';
  bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-tf-x]')) tfClose(); });
  modalRoot().appendChild(bg); tfDraw();
}
function tfClose() { document.getElementById('tfFile')?.remove(); render(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('tfFile') && modalRoot().lastElementChild?.id === 'tfFile') tfClose(); });
function tfDraw() {
  const bg = document.getElementById('tfFile'); if (!bg) return;
  const t = tfGet(TF.key); if (!t) return tfClose();
  const open = tfOpenReqs(t), due = tfDue(t), work = tfWork(t);
  const pics = [...tfPhotos(t), ...open.flatMap(r => [r.photo, r.photo2, r.photo3]).filter(Boolean)];
  TF.pic = Math.min(TF.pic, Math.max(0, pics.length - 1));
  const [st, cls, ico] = tfStatus(t), miles = tfMiles(t);
  const keep = bg.querySelector('.modal')?.scrollTop || 0;
  bg.innerHTML = `<div class="modal tf-file" role="dialog">
    <div class="modal-head"><button class="modal-x" data-tf-x title="Back">‹</button><h3>🚚 Truck ${esc(t.num)}</h3>${tfMechTabsHtml()}
      <button class="btn sm" data-action="tfEdit">✏️ Edit truck</button><button class="btn sm pri" data-action="tfNewReq">+ New request</button><button class="modal-x" data-tf-x>✕ Close</button></div>
    <div class="tf-body">
      <div class="tf-top">
        <div class="tf-car">
          <div class="tf-hero">${tfPicHtml(pics[TF.pic], 'tf-big')}
            ${pics.length > 1 ? `<button class="tf-arr l" data-action="tfPic" data-d="-1">‹</button><button class="tf-arr r" data-action="tfPic" data-d="1">›</button><span class="tf-count">${TF.pic + 1} / ${pics.length}</span>` : ''}</div>
          ${pics.length > 1 ? `<div class="tf-thumbs">${pics.map((p, i) => `<img ${picAttr(p)} class="${i === TF.pic ? 'on' : ''}" data-action="tfPicGo" data-i="${i}" alt="">`).join('')}</div>` : ''}
        </div>
        <div class="tf-info">
          <div class="tf-unit">Truck ${esc(t.num)} <span class="pill ${cls}">${ico} ${st}</span></div>
          <div class="tf-model">${esc(tfName(t)) || '<span class="muted">Year, make and model not set</span>'}</div>
          <div class="tf-kv"><span>⏱ Mileage</span><b>${miles !== '' ? num(miles) + ' mi' : '—'}</b></div>
          <div class="tf-kv"><span>🔑 VIN</span><b>${esc(t.vin || '—')}</b></div>
          <div class="tf-kv"><span>🪪 Plate</span><b>${esc(t.plate || '—')}</b></div>
          <div class="tf-kv"><span>🔧 Next service</span>${tfNextHtml(t)}</div>
          <div class="tf-kv"><span>📄 Registration</span>${tfExp(t.regExp, 'Good')}</div>
          <div class="tf-kv"><span>🛡 Insurance</span>${tfExp(t.insExp, 'Active')}</div>
          ${t.real ? '' : '<button class="btn sm" data-action="tfEdit" style="margin-top:8px">+ Add this truck’s details</button>'}
        </div>
      </div>
      <div class="tf-cols">${tfOpenCol(open)}${tfDueCol(due)}${tfDoneCol(work)}</div>
    </div></div>`;
  bg.querySelector('.modal').scrollTop = keep;
}
function tfBox(ico, title, extra, body, cls = '') { return `<div class="tf-box ${cls}"><div class="tf-bh"><span>${ico}</span><b>${title}</b>${extra || ''}</div><div class="tf-bb">${body}</div></div>`; }
// 1. Open requests
function tfOpenCol(open) {
  return tfBox('⚠️', `Open requests <span class="tf-cnt">${open.length}</span>`, '', open.map(r => `<div class="tf-req">
      <div class="tf-ititle tf-req-top"><span>${esc(tfFirst(r.request))}</span> ${r.status === 'repair' ? '<span class="pill amb">🔧 At the mechanic</span>' : '<span class="pill red">Open</span>'}<button class="btn sm tf-req-edit" data-action="tfReqEdit" data-id="${r.id}" title="Edit this request">✏️ Edit</button></div>
      ${String(r.request || '').trim().length > tfFirst(r.request).length + 1 ? `<p class="tf-itext">${esc(r.request)}</p>` : ''}
      <div class="tf-kv2">👤 ${esc(r.who || '—')} · ${new Date(r.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${r.viaQr ? ' · 📱 QR' : ''}${tfNum(r.mileage) !== '' ? ` · ${num(r.mileage)} mi` : ''}</div>
      ${(() => { const tt = tfGet(TF.key), m = tt && tfJoinMatch(tt, r); return m ? `<div class="tf-join">📅 <b>${esc(m.svc)}</b> is already scheduled (next ${esc(m.nextText)})<button class="btn sm" data-action="tfJoin" data-id="${r.id}" data-rk="${esc(m.key)}">🔗 Join it</button></div>` : ""; })()}
      ${r.comeback ? `<div class="tf-comeback">⚠ Came back broken${r.comebackShop ? ` · last fixed by <b>${esc(r.comebackShop)}</b>${tfShopTel(r.comebackShop)}` : ""} <a class="tf-lastdone" data-action="tfWorkOpen" data-k="${esc(r.comeback)}">see that work</a></div>` : ""}
      ${tfQuoteHtml(r.quote, tfApId(r))}
      ${r.status === 'repair' && r.mech ? tfMechHtml(r.mech) : ''}
      <div class="tf-ibtns">
        <button class="btn sm${tfQuotes(r.quote).length ? ' on' : ''}" data-action="tfQuote" data-id="${r.id}">💲 Quotes${tfQuotes(r.quote).length ? ` (${tfQuotes(r.quote).length})` : ''}</button>
        <button class="btn sm${r.status === 'repair' ? ' on' : ''}" data-action="tfMech" data-id="${r.id}">🔧 At mechanic</button>
        <button class="btn sm ok" data-action="tfReqDone" data-id="${r.id}">✓ Done</button></div></div>`).join('')
    || `<div class="tf-none">No open requests.<br><button class="btn sm pri" data-action="tfNewReq" style="margin-top:8px">+ New request</button></div>`, 'tf-c1');
}
// 2. Next service due (last done + next)
// Each card = a scheduled service: ✏️ Edit (push / fix the date or mileage) · 💲 Quotes · 🔧 At mechanic · ✓ Done
// (owner 2026-11-30: "once it's in the next service date section it now lives there… a new cycle of action, already scheduled")
function tfDueCol(due) {
  return tfBox('📅', 'Next service due', `<button class="tf-link" data-action="tfWorkAdd" data-svc="1">+ Log a service</button>`, due.map(d => {
    const src = d.req || d.s, o = src.round || {}, rk = esc(d.key), rep = o.status === 'repair', nq = tfQuotes(o.quote).length;
    return `<div class="tf-due ${d.over ? 'over' : d.soon ? 'soon' : ''}">
      <div class="tf-ititle tf-req-top"><span>${esc(d.svc)}</span> ${rep ? '<span class="pill amb">🔧 At the mechanic</span>' : `<span class="pill ${d.over ? 'red' : d.soon ? 'amb' : 'grn'}">${d.over ? 'Overdue' : d.soon ? 'Due soon' : 'Scheduled'}</span>`}<button class="btn sm tf-req-edit" data-action="tfRoundEdit" data-rk="${rk}" title="Change when it's due">✏️ Edit</button></div>
      <div class="tf-kv2"><span class="muted">Next:</span> <b class="${d.over ? 'tf-bad' : d.soon ? 'tf-warn' : 'tf-blue'}">${esc(d.nextText)}</b></div>
      <div class="tf-kv2"><span class="muted">Last done:</span> <a class="tf-lastdone" data-action="tfWorkOpen" data-k="${rk}">${fmtDay(d.day, true)}${d.miles !== '' ? ` · ${num(d.miles)} mi` : ''}</a></div>
      <div class="tf-kv2 tf-lasttime"><span class="muted">Last time:</span> ${d.by ? `🔧 <b>${esc(d.by)}</b>${tfShopTel(d.by)}` : '<span class="muted">who did it not saved</span>'} · ${d.cost !== '' && d.cost != null ? `paid <b>${money(d.cost)}</b>` : '<span class="muted">cost not saved</span>'}</div>
      ${(o.joined || []).map(j => `<div class="tf-kv2 tf-joined">🙋 ${esc(j.who || '—')} asked: ${esc(tfFirst(j.request))}</div>`).join('')}
      ${tfQuoteHtml(o.quote, 'ap_sv_' + src.id, d.over || d.soon)}
      ${rep && o.mech ? tfMechHtml(o.mech) : ''}
      <div class="tf-ibtns">
        <button class="btn sm${nq ? ' on' : ''}" data-action="tfQuote" data-rk="${rk}">💲 Quotes${nq ? ` (${nq})` : ''}</button>
        <button class="btn sm${rep ? ' on' : ''}" data-action="tfMech" data-rk="${rk}">🔧 At mechanic</button>
        <button class="btn sm ok" data-action="tfReqDone" data-rk="${rk}">✓ Done</button></div></div>`;
  }).join('')
    || '<div class="tf-none muted">Nothing scheduled. When an oil change, tires or another repeating service is done, add when the next one is due and it shows here.</div>', 'tf-c2');
}
// 3. Work done: everything, newest first
function tfDoneCol(work) {
  return tfBox('✅', `Work done <span class="tf-cnt">${work.length}</span>`, `<button class="tf-link" data-action="tfWorkAdd">+ Log work done</button>`, work.length ? `<div class="tf-log">${work.map(w => `<div class="tf-logr click" data-action="tfWorkOpen" data-k="${esc(w.key)}">
      <div class="tf-logd">${fmtDay(w.day, true)}</div><div class="tf-logw"><b>${esc(w.what)}</b><small class="muted">${[w.miles !== '' ? num(w.miles) + ' mi' : '', w.cost !== '' && w.cost != null ? money(w.cost) : '', w.by ? esc(w.by) : ''].filter(Boolean).join(' · ')}</small></div></div>`).join('')}</div>`
    : '<div class="tf-none muted">Nothing yet. Finished requests and work you log show here.</div>', 'tf-c3');
}

// ---------- Requests ----------
async function tfNewReq() {
  const t = tfGet(TF.key); if (!t) return;
  const v = await form('New request · Truck ' + t.num, truckFields(), { truck: t.num, mileage: tfMiles(t) });
  if (!v) return;
  if (!(await sure('Add this truck request?', [esc(qrSummary('truck', v)), 'From ' + esc(v.who)]))) return;
  db.truckReqs.push({ id: uid(), ...v, status: 'open', at: Date.now() }); TF.key = tfKeyOf(v.truck); await saveDb(); render(); tfDraw(); toast('✓ Added');
}
async function tfReqEdit(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const v = await form('Truck request', truckFields(), r, { onDelete: async () => { if (await sure('Delete this truck request?', [esc(qrSummary('truck', r))], 'Delete')) { db.truckReqs = db.truckReqs.filter(x => x !== r); await saveDb(); render(); tfDraw(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [esc(qrSummary('truck', v))]))) return;
  Object.assign(r, v); TF.key = tfKeyOf(r.truck); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
// ---------- 🔧 Send to Mechanic (owner 2026-11-30, from their "Schedule Truck Repair" picture) ----------
// Saved on the request as r.mech = { shop, dropOff, backDate, backUnsure, followUp, estCost, quoteUnsure, approval,
// actualCost, notes, at } and status "repair" (= at the mechanic). The follow-up date (or the expected back date passing)
// puts "Call <shop> about Truck N" on her day list (helperTasks).
const TF_APPROVAL = [['waiting', 'Waiting for approval'], ['approved', 'Approved'], ['declined', 'Declined by the owner'], ['none', 'Approval not needed']];
function tfShops() { return [...new Set([...(typeof contacts === 'function' ? contacts().filter(c => c.section === 'mechanics').map(ctTitle) : []), ...db.truckReqs.flatMap(r => [r.mech?.shop, ...tfQuotes(r.quote).map(q => q.shop)])].filter(Boolean))].sort(); }
// Our mechanics beside Quotes / At mechanic (owner 2026-11-30): Use = puts that shop in the first empty shop box
// A shop's number from Contacts, as a tap-to-call link (shown after the shop on the request card)
// The request itself, big at the top of Quotes / At mechanic (owner 2026-11-30: "it's important when doing things for the truck")
function tfReqTop(r) {
  return `<div class="tf-reqtop"><div class="tf-reqtop-h">🚚 Truck ${esc(trKey(r.truck))} · request${r.who ? ` from ${esc(r.who)}` : ''}${tfNum(r.mileage) !== '' ? ` · ${num(r.mileage)} mi` : ''}</div><div class="tf-reqtop-t">${esc(String(r.request || '').trim() || '—')}</div></div>`;
}
function tfShopTel(name) {
  const c = name && typeof contacts === 'function' ? (typeof tfShopInfo === 'function' ? tfShopInfo(name) : contacts().find(x => norm(ctTitle(x)) === norm(name))) : null;
  return c && c.phone ? ` <a class="tf-tel" href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}" data-stop>📞 ${esc(ctPhoneFmt(c.phone))}</a>` : '';
}
function tfMechSide(boxes) {
  return ctSidePanel('mechanics', { title: 'Our mechanics', pick: (c, fm) => {
    const els = boxes.map(n => fm.elements.namedItem(n)).filter(Boolean), name = ctTitle(c);
    if (els.some(el => norm(el.value) === norm(name))) return toast(name + ' is already in');
    const el = els.find(x => !x.value.trim()) || els[els.length - 1];
    el.value = name; el.dispatchEvent(new Event('input', { bubbles: true }));
    const price = el.closest('.fld-2')?.querySelector('[data-num]'); (price || el).focus();
  } });
}

// ---------- 💲 Quotes (owner 2026-11-30: the cost questions moved here out of At mechanic) ----------
// r.quote = { q1shop, q1amt, q2shop, q2amt, q3shop, q3amt, waiting, approval, notes, at }. Up to 3 shops' prices.
function tfQuotes(q) { return q ? [1, 2, 3].map(n => ({ shop: q['q' + n + 'shop'] || '', amt: q['q' + n + 'amt'] })).filter(x => x.shop || (x.amt !== '' && x.amt != null)) : []; }
function tfQuoteFields() {
  const shops = tfShops();
  return [
    { type: 'head', ico: '💲', label: 'Prices from the shops', name: '_h1' },
    ...[1, 2, 3].flatMap(n => [
      { name: `q${n}shop`, label: n === 1 ? 'Shop' : `Shop ${n} (optional)`, list: shops, half: true, placeholder: 'Choose or enter repair shop' },
      { name: `q${n}amt`, label: 'Price', type: 'money', half: true }]),
    { name: 'waiting', label: '', type: 'check', text: 'Still waiting for a quote' },
    { type: 'head', ico: '✅', label: 'Approval', name: '_h2' },
    { name: 'approval', label: 'Has the cost been approved?', type: 'radio', options: TF_APPROVAL },
    { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'What the price includes, parts, who approved it…' }
  ];
}
function tfQuoteCheck(v) {
  for (const n of [1, 2, 3]) if (v[`q${n}amt`] !== '' && !v[`q${n}shop`]) return `Type which shop gave price ${n}`;
  return '';
}
function tfQuoteLines(v, J) {
  const ap = (TF_APPROVAL.find(a => a[0] === v.approval) || [])[1];
  const qs = tfQuotes(v);
  return [...qs.map(q => `💲 ${esc(q.shop || 'Shop')}: ${q.amt !== '' && q.amt != null ? money(q.amt) : 'no price yet'}`),
    ...(v.waiting ? ['Still waiting for a quote'] : []), ...(!qs.length && !v.waiting ? ['No prices yet'] : []), ...(ap ? [ap] : []),
    ...(v.approval === 'waiting' && qs.some(q => q.amt !== '' && q.amt != null) ? [J && !J.soon ? '✅ It goes on Owner Approvals 2 weeks before it’s due' : '✅ It goes on Owner Approvals for the owner to answer'] : [])];
}
function tfQuoteHtml(q, apId, soon = true) {
  const qs = tfQuotes(q);
  if (!q || (!qs.length && !q.waiting && !q.notes)) return '';
  const ap = (TF_APPROVAL.find(a => a[0] === q.approval) || [])[1];
  return `<div class="tf-quote">
    ${qs.map(x => `<div>💲 ${esc(x.shop || 'Shop')} · <b>${x.amt !== '' && x.amt != null ? money(x.amt) : 'no price yet'}</b>${tfShopTel(x.shop)}</div>`).join('')}
    <div>${q.waiting ? '<span class="tf-warn">Waiting for a quote</span> ' : ''}${ap ? `<span class="pill ${q.approval === 'waiting' ? 'amb' : q.approval === 'declined' ? 'red' : 'grn'}">${ap}</span>${q.approval === 'waiting' && apId && byId(db.approvals, apId) ? ' <span class="small muted">· on Owner Approvals</span>' : q.approval === 'waiting' && !soon && tfQuotes(q).some(x => x.amt !== '' && x.amt != null) ? ' <span class="small muted">· goes to the owner 2 weeks before</span>' : ''}` : ''}</div>
    ${q.notes ? `<div class="muted small" style="white-space:pre-wrap">${esc(q.notes)}</div>` : ''}</div>`;
}
// The price to start Done's cost with: what the mechanic charged, else the only / cheapest quote
function tfQuotePrice(r) {
  if (r.mech?.actualCost !== '' && r.mech?.actualCost != null) return r.mech.actualCost;
  const shop = norm(r.mech?.shop || ''), qs = tfQuotes(r.quote).filter(x => x.amt !== '' && x.amt != null);
  const same = qs.find(x => shop && norm(x.shop) === shop);
  return same ? same.amt : qs.length ? Math.min(...qs.map(x => x.amt)) : '';
}
// ---------- A "job" = what Quotes / At mechanic / Done work on (owner 2026-11-30): an open request, or a SCHEDULED SERVICE
// in Next service due ("a new cycle of action, already scheduled"). J.obj holds quote / mech / status for both. ----------
function tfJobReq(r) {
  return { kind: 'req', obj: r, truck: trKey(r.truck), top: tfReqTop(r), label: tfFirst(r.request), active: r.status !== 'done', soon: true,
    repair: () => r.status === 'repair', setRepair: on => { r.status = on ? 'repair' : 'open'; },
    apId: tfApId(r), apTitle: `Truck ${trKey(r.truck)} repair: ${tfFirst(r.request)}`, apKind: 'Truck repair', apLink: { truckReqId: r.id } };
}
// A scheduled service lives on the work entry that set its next date (a finished request r, or work logged by hand s):
// src.round = { quote, mech, status ('repair' while at the mechanic, 'done' once that round is finished), joined: [requests] }
function tfJobRound(t, d) {
  const src = d.req || d.s, o = src.round || (src.round = {});
  return { kind: 'round', obj: o, t, d, src, truck: trKey(t.num), top: tfRoundTop(t, d), label: d.svc, active: o.status !== 'done',
    soon: d.over || d.soon,      // its quotes go on Owner Approvals only within 2 weeks (owner: "I don't want to see something that's 3 months away")
    repair: () => o.status === 'repair', setRepair: on => { if (on) o.status = 'repair'; else delete o.status; },
    apId: 'ap_sv_' + src.id, apTitle: `Truck ${trKey(t.num)} service: ${d.svc} (due ${d.nextText})`, apKind: 'Truck service', apLink: { roundKey: d.key } };
}
function tfRoundTop(t, d) {
  const j = (d.req || d.s).round?.joined || [], paid = d.cost !== '' && d.cost != null;
  const last = d.by || paid ? `<div class="tf-reqtop-last"><div class="tf-rl-h">Last time · ${fmtDay(d.day, true)}</div>
      ${d.by ? `<div class="tf-rl-shop">🔧 ${esc(d.by)}</div>${tfShopTel(d.by)}` : '<div class="muted">Shop not saved</div>'}
      <div class="tf-rl-paid">${paid ? `Paid <b>${money(d.cost)}</b>` : '<span class="muted">Cost not saved</span>'}</div></div>` : '';
  return `<div class="tf-reqtop sched${last ? ' has-last' : ''}"><div class="tf-reqtop-main"><div class="tf-reqtop-h">📅 Truck ${esc(trKey(t.num))} · scheduled service · next ${esc(d.nextText)}</div><div class="tf-reqtop-t">${esc(d.svc)}</div>
    ${j.map(x => `<div class="tf-reqtop-j">🙋 ${esc(x.who || '—')} asked: ${esc(String(x.request || '').trim())}</div>`).join('')}</div>${last}</div>`;
}
function tfFindRound(key) {
  for (const t of tfTrucks()) { const d = tfDue(t).find(x => x.key === key); if (d) return tfJobRound(t, d); }
  return null;
}
function tfJobOf(el) {
  if (el.dataset.rk) { const t = tfGet(TF.key), d = t && tfDue(t).find(x => x.key === el.dataset.rk); return d ? tfJobRound(t, d) : null; }
  const r = byId(db.truckReqs, el.dataset.id); return r ? tfJobReq(r) : null;
}
async function tfQuote(J) {
  if (!J) return;
  const o = J.obj, had = !!o.quote;
  const v = await form('Quotes', tfQuoteFields(), o.quote || { approval: 'waiting' }, {
    top: J.top, check: tfQuoteCheck, saveLabel: 'Save quotes', side: tfMechSide(['q1shop', 'q2shop', 'q3shop']),
    ...(had ? { delLabel: '🗑 Remove quotes', onDelete: async () => { if (!(await sure('Remove these quotes?', tfQuoteLines(o.quote, J), 'Remove'))) return false; delete o.quote; tfApSyncJ(J); await saveDb(); render(); tfDraw(); return true; } } : {})
  });
  if (!v) return;
  if (!(await sure('Save these quotes?', tfQuoteLines(v, J), 'Yes, save'))) return;
  o.quote = { ...(o.quote || {}), ...v, at: o.quote?.at || Date.now() }; tfApSyncJ(J);
  await saveDb(); render(); tfDraw(); toast('✓ Quotes saved');
}

// ---------- 🔧 At mechanic: where it is and when it's back (no cost questions, those are in Quotes) ----------
function tfMechFields() {
  return [
    { type: 'head', ico: '🔧', label: 'Repair shop', name: '_h1' },
    { name: 'shop', label: 'Who is doing the repair?', required: true, list: tfShops(), placeholder: 'Choose or enter repair shop' },
    { type: 'head', ico: '📅', label: 'Dates & reminders', name: '_h2' },
    { name: 'dropOff', label: 'When is the truck going to the shop?', type: 'date', half: true },
    { name: 'backDate', label: 'When will the truck be ready?', type: 'date', half: true },
    { name: 'backUnsure', label: '', type: 'check', text: 'Not sure yet — waiting on mechanic' },
    { type: 'head', ico: '📝', label: 'Notes', name: '_h4' },
    { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Anything the mechanic said, loaner truck…' }
  ];
}
function tfMechCheck(v) {
  if (v.backDate && v.dropOff && v.backDate < v.dropOff) return 'The ready date is before the drop-off date';
  if (v.backDate && v.backUnsure) return 'Pick a ready date OR “Not sure yet”, not both';
  return '';
}
function tfMechLines(v) {
  return [`🔧 ${esc(v.shop)}`, ...(v.dropOff ? ['Drop-off ' + fmtDay(v.dropOff, true)] : []),
    v.backDate ? 'Ready ' + fmtDay(v.backDate, true) : v.backUnsure ? 'Ready: not sure yet' : '',
    ...(v.followUp ? ['📞 Follow up ' + fmtDay(v.followUp, true)] : [])].filter(Boolean);
}
function tfMechHtml(m) {
  const fu = m.followUp ? daysUntil(m.followUp) : null, late = m.backDate && daysUntil(m.backDate) < 0;
  return `<div class="tf-mech">
    <div><b>🔧 ${esc(m.shop)}</b>${m.dropOff ? ` · dropped off ${fmtDay(m.dropOff)}` : ''}${tfShopTel(m.shop)}</div>
    <div>${m.backDate ? `<span class="${late ? 'tf-bad' : ''}">Ready ${fmtDay(m.backDate)}${late ? ' (late)' : ''}</span>` : m.backUnsure ? 'Ready: waiting on mechanic' : 'Ready: —'}
      ${m.followUp ? ` · <span class="${fu <= 0 ? 'tf-warn' : ''}">📞 Follow up ${fu === 0 ? 'today' : fu < 0 ? fmtDay(m.followUp) + ' (past)' : fmtDay(m.followUp)}</span>` : ''}</div>
    ${m.notes ? `<div class="muted small" style="white-space:pre-wrap">${esc(m.notes)}</div>` : ''}</div>`;
}
async function tfMech(J) {
  if (!J) return;
  const o = J.obj, editing = J.repair() && o.mech;
  const qs = tfQuotes(o.quote).filter(x => x.shop);
  const v = await form('At mechanic', tfMechFields(), o.mech || { dropOff: today(), shop: qs.length === 1 ? qs[0].shop : '' }, {
    top: J.top, check: tfMechCheck, saveLabel: editing ? 'Save' : 'At mechanic', side: tfMechSide(['shop']), delLabel: '↩ Not at the mechanic',
    ...(editing ? { onDelete: async () => { if (!(await sure('Not at the mechanic after all?', [esc(J.label), 'The mechanic details are removed'], 'Yes'))) return false; J.setRepair(false); delete o.mech; await saveDb(); render(); tfDraw(); return true; } } : {})
  });
  if (!v) return;
  if (!(await sure(editing ? 'Save the mechanic details?' : `Truck ${esc(J.truck)} is at the mechanic?`, tfMechLines(v), 'Yes, save'))) return;
  o.mech = { ...(o.mech || {}), ...v, at: o.mech?.at || Date.now() }; J.setRepair(true); o.repairAt ||= Date.now();
  await saveDb(); render(); tfDraw(); toast(editing ? '✓ Saved' : '🔧 At the mechanic');
}
// Her day list: follow up with the mechanic
const _tfHelperTasks = helperTasks;
helperTasks = function () {
  const t = _tfHelperTasks(), skip = (hp().notNow || {})[today()] || [];
  const add = db.truckReqs.filter(r => r.status === 'repair' && r.mech?.shop && ((r.mech.followUp && daysUntil(r.mech.followUp) <= 0) || (r.mech.backDate && daysUntil(r.mech.backDate) < 0)))
    .map(r => ({ id: 'mech:' + r.id + ':' + (r.mech.followUp || r.mech.backDate), ico: '🔧', title: `Call ${r.mech.shop} about Truck ${trKey(r.truck)}`,
      sub: `${tfFirst(r.request)} · ${r.mech.backDate && daysUntil(r.mech.backDate) < 0 ? 'was due back ' + fmtDay(r.mech.backDate) : 'follow-up ' + fmtDay(r.mech.followUp)} · Trucks/Cars`,
      act: () => tfOpen(tfKeyOf(r.truck)), help: 'Ask when it will be ready and what it will cost, then update the mechanic details.' }));
  return t.filter(x => !x.later).concat(add.filter(x => !skip.includes(x.id)), t.filter(x => x.later), add.filter(x => skip.includes(x.id)).map(x => ({ ...x, later: true })));
};
// What was done + an optional follow-up (oil change → next oil change). Used by Mark done and Log work.
const TF_NEXT_F = ['svc', 'nextDate', 'nextMiles'];
function tfWorkFields(withDate) {
  return [
    { name: 'what', label: 'What was done', type: 'textarea', required: true, placeholder: 'e.g. Oil change, replaced front bumper and headlight' },
    ...(withDate ? [{ name: 'date', label: 'Date', type: 'date', required: true, half: true }] : []),
    { name: 'miles', label: 'Mileage', type: 'number', half: true },
    { name: 'cost', label: 'How much we paid', type: 'money', half: true },
    { name: 'by', label: 'Who did the work? (shop or person)', list: tfShops(), placeholder: 'Choose or enter repair shop', hint: 'So you can always see who did it, their number and website.' },
    { name: 'svc', label: 'Repeating service? (leave empty for a one-time fix)', list: db.settings.truckServices || TF_SERVICES, hint: 'Oil change, tires, brakes… Then fill in when the next one is due, below.' },
    { name: 'nextDate', label: 'Next one due (date)', type: 'date', half: true },
    { name: 'nextMiles', label: 'Next one due (mileage)', type: 'number', half: true }
  ];
}
function tfWorkCheck(v) {
  if (v.svc && !v.nextDate && v.nextMiles === '') return 'Fill in when the next one is due (date or mileage), or empty the repeating service box';
  if (!v.svc && (v.nextDate || v.nextMiles !== '')) return 'Type which service the next date is for (e.g. Oil change)';
  if (v.date && daysUntil(v.date) > 0) return 'The date can’t be in the future';
  return '';
}
function tfWorkLines(v) {
  return [esc(v.what), ...(v.miles !== '' ? [num(v.miles) + ' mi'] : []), ...(v.cost !== '' ? ['Paid ' + money(v.cost)] : []), ...(v.by ? ['🔧 Done by ' + esc(v.by)] : []),
    ...(v.svc ? [`📅 Next ${esc(v.svc)}: ${[v.nextDate ? fmtDay(v.nextDate, true) : '', v.nextMiles !== '' ? num(v.nextMiles) + ' mi' : ''].filter(Boolean).join(' or ')}`] : ['One-time fix (no next service)'])];
}
function tfAddSvcName(v) { if (v.svc && !(db.settings.truckServices || []).some(s => norm(s) === norm(v.svc))) (db.settings.truckServices ||= []).push(v.svc); }
// ✓ Done (owner 2026-11-30, one window): what was done, mileage, cost, then "Does it need a next service?" No / Yes.
//   Yes shows Which service + next date / mileage → it shows in Next service due (and Work done); No = only Work done.
async function tfReqDone(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const yes = ['need', 'yes'];
  const fields = [...tfWorkFields(false).filter(f => !TF_NEXT_F.includes(f.name)),
    { type: 'head', ico: '📅', label: 'Next service', name: '_h1' },
    { name: 'need', label: 'Does it need a next service?', type: 'radio', options: [['no', 'No, one-time fix'], ['yes', 'Yes (oil change, tires… that come around again)']] },
    ...tfWorkFields(false).filter(f => TF_NEXT_F.includes(f.name)).map(f => ({ ...f, showIf: yes, ...(f.name === 'svc' ? { label: 'Which service? *', hint: '' } : {}) }))];
  const v = await form('Done · ' + tfFirst(r.request), fields, { what: tfFirst(r.request), miles: r.mileage, cost: tfQuotePrice(r), by: r.mech?.shop || '' }, {
    saveLabel: 'Done', check: x => !x.need ? 'Pick No or Yes for the next service' : x.need === 'yes' ? (!x.svc ? 'Type which service it is (e.g. Oil change)' : tfWorkCheck(x)) : '' });
  if (!v) return;
  if (v.need !== 'yes') { v.svc = ''; v.nextDate = ''; v.nextMiles = ''; }
  if (!(await sure('Mark this request done?', tfWorkLines(v), 'Yes, done'))) return;
  Object.assign(r, { status: 'done', doneAt: Date.now(), doneNote: v.what, cost: v.cost, doneBy: v.by, svc: v.svc, nextDate: v.nextDate, nextMiles: v.nextMiles }); tfApSync(r);
  if (v.miles !== '') r.mileage = v.miles;
  tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Done');
}

// ---------- 📅 A scheduled service: Edit and Done ----------
// ✏️ Edit = when the next one is due (a wrong date, or pushed back); "Stop this service" = no next one.
async function tfRoundEdit(J) {
  if (!J) return;
  const { d, src } = J;
  const v = await form('Edit · ' + d.svc, [
    { name: 'nextDate', label: 'Next one due (date)', type: 'date', half: true },
    { name: 'nextMiles', label: 'Next one due (mileage)', type: 'number', half: true }
  ], { nextDate: src.nextDate || '', nextMiles: src.nextMiles ?? '' }, {
    top: J.top, check: x => !x.nextDate && x.nextMiles === '' ? 'Fill in a date or a mileage (or tap “Stop this service”)' : '',
    delLabel: '⏹ Stop this service', onDelete: async () => {
      if (!(await sure(`Stop ${esc(d.svc)} on Truck ${esc(J.truck)}?`, ['It leaves Next service due', 'What was done before stays in Work done'], 'Stop it'))) return false;
      src.nextDate = ''; src.nextMiles = ''; J.active = false; tfApSyncJ(J); await saveDb(); render(); tfDraw(); return true;
    }
  });
  if (!v) return;
  const txt = [v.nextDate ? fmtDay(v.nextDate, true) : '', v.nextMiles !== '' ? num(v.nextMiles) + ' mi' : ''].filter(Boolean).join(' or ');
  if (!(await sure('Save this change?', [`📅 Next ${esc(d.svc)}: ${txt}`, `Was: ${esc(d.nextText)}`]))) return;
  src.nextDate = v.nextDate; src.nextMiles = v.nextMiles;
  tfRoundResync(d.key); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
function tfRoundResync(key) { const t = tfGet(TF.key), nd = t && tfDue(t).find(x => x.key === key); if (nd) tfApSyncJ(tfJobRound(t, nd)); }
// ✓ Done = this round is finished: logged in Work done, and the NEXT round starts, filled in with the same spacing as last time.
// The new round starts with this round's shops and prices (owner: "the old quotes can still be up", they can add new ones).
async function tfRoundDone(J) {
  if (!J) return;
  const { t, d, obj: o } = J;
  const gapD = d.nextDate && d.day ? Math.round((dayOf(d.nextDate) - dayOf(d.day)) / 864e5) : null;
  const gapM = d.nextMiles !== '' && d.miles !== '' ? d.nextMiles - d.miles : null;
  const miles = tfMiles(t);
  const gapTxt = [gapD ? gapD + ' days' : '', gapM ? num(gapM) + ' mi' : ''].filter(Boolean).join(' / ');
  const v = await form('Done · ' + d.svc, [
    ...tfWorkFields(true).filter(f => !TF_NEXT_F.includes(f.name)),
    { type: 'head', ico: '📅', label: 'Next ' + d.svc, name: '_h1' },
    { name: 'nextDate', label: 'Next one due (date)', type: 'date', half: true },
    { name: 'nextMiles', label: 'Next one due (mileage)', type: 'number', half: true },
    { name: 'stop', label: '', type: 'check', text: 'This service stops here (no next one)', hint: gapTxt ? 'Filled in with the same spacing as last time: ' + gapTxt : '' }
  ], { what: d.svc, date: today(), miles, cost: tfQuotePrice(o), by: o.mech?.shop || '',
    nextDate: gapD ? addDays(today(), gapD) : '', nextMiles: gapM && miles !== '' ? miles + gapM : '' }, {
    top: J.top, saveLabel: 'Done',
    check: x => x.date && daysUntil(x.date) > 0 ? 'The date can’t be in the future' : !x.stop && !x.nextDate && x.nextMiles === '' ? 'Fill in when the next one is due, or tick “This service stops here”' : ''
  });
  if (!v) return;
  const next = [v.nextDate ? fmtDay(v.nextDate, true) : '', v.nextMiles !== '' ? num(v.nextMiles) + ' mi' : ''].filter(Boolean).join(' or ');
  if (!(await sure(`Mark ${esc(d.svc)} done?`, [fmtDay(v.date, true), esc(v.what), ...(v.miles !== '' ? [num(v.miles) + ' mi'] : []), ...(v.cost !== '' ? ['Cost ' + money(v.cost)] : []),
    v.stop ? 'No next one: it leaves Next service due' : `📅 Next ${esc(d.svc)}: ${next}${tfQuotes(o.quote).length ? ' (the shops and prices carry over)' : ''}`], 'Yes, done'))) return;
  const tr = await tfRealTruck(); if (!tr) return;
  const carry = o.quote && !v.stop ? { ...o.quote, approval: ['approved', 'declined'].includes(o.quote.approval) ? 'waiting' : o.quote.approval, waiting: false, notes: '', at: Date.now() } : null;
  const s = { id: uid(), date: v.date, what: v.what, miles: v.miles, cost: v.cost, svc: d.svc, nextDate: v.stop ? '' : v.nextDate, nextMiles: v.stop ? '' : v.nextMiles,
    by: v.by, loggedBy: (typeof CL !== 'undefined' && CL.name) || 'Office', at: Date.now(), ...(o.quote ? { paidQuote: o.quote } : {}), ...(o.mech ? { mech: o.mech } : {}), ...(o.joined?.length ? { joined: o.joined } : {}), roundOf: d.key, ...(carry ? { round: { quote: carry } } : {}) };
  (tr.service ||= []).push(s);
  o.status = 'done'; o.doneAt = Date.now(); J.active = false; tfApSyncJ(J);
  tfRoundResync('s:' + s.id);
  await saveDb(); render(); tfDraw(); toast('✓ Done' + (v.stop ? '' : ' · next one scheduled'));
}

// ---------- 🙋 A request that is already scheduled → join it into the scheduled service (owner 2026-11-30) ----------
// Matched when every word of the service (its first 4 letters, so "tire rotation" ~ "rotate tires") is in the request.
function tfJoinMatch(t, r) {
  const txt = norm(r.request || '');
  return tfDue(t).find(d => { const w = norm(d.svc).split(/[^a-z0-9]+/).filter(x => x.length >= 3); return w.length && w.every(x => txt.includes(x.slice(0, 4))); }) || null;
}
async function tfJoin(r, J) {
  if (!r || !J) return;
  const moveQ = r.quote && !J.obj.quote, moveM = r.status === 'repair' && r.mech && !J.repair();
  if (!(await sure(`Join this request into the scheduled ${esc(J.d.svc)}?`, [esc(tfFirst(r.request)) + (r.who ? ' · ' + esc(r.who) : ''), 'It leaves Open requests and shows on the scheduled service',
    ...(moveQ ? ['Its quotes move over'] : []), ...(moveM ? ['Its mechanic details move over'] : [])], 'Yes, join'))) return;
  const o = J.obj;
  (o.joined ||= []).push({ id: r.id, who: r.who || '', request: r.request || '', at: r.at });
  if (moveQ) o.quote = r.quote;
  if (moveM) { o.mech = r.mech; o.status = 'repair'; }
  Object.assign(r, { status: 'done', doneAt: Date.now(), joinedTo: J.d.key });
  tfApSync(r); tfApSyncJ(J); await saveDb(); render(); tfDraw(); toast('✓ Joined');
}

// ---------- Work done (logged by hand, or a finished request) ----------
async function tfRealTruck() {
  const x = tfGet(TF.key); if (!x) return null;
  if (x.real) return x.real;
  const t = { id: uid(), num: x.num, service: [], at: Date.now() }; db.trucks.push(t); TF.key = t.id; return t;
}
async function tfWorkAdd(svc) {
  const x = tfGet(TF.key); if (!x) return;
  const v = await form('Log work done · Truck ' + x.num, tfWorkFields(true), { date: today(), miles: tfMiles(x) }, { check: tfWorkCheck });
  if (!v) return;
  if (!(await sure('Add this to the work done?', [fmtDay(v.date, true), ...tfWorkLines(v)]))) return;
  const t = await tfRealTruck(); if (!t) return;
  (t.service ||= []).push({ id: uid(), ...v, loggedBy: (typeof CL !== 'undefined' && CL.name) || 'Office', at: Date.now() });
  tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Added');
}
async function tfWorkOpen(key) {
  const t = tfGet(TF.key), w = t && tfWork(t).find(x => x.key === key); if (!w) return;
  const a = await ask('✅ ' + w.what, tfWorkViewHtml(w), [{ label: 'Close', value: null }, { label: '⚠ Still broken', cls: 'red', value: 'broken' },
    ...(w.req ? [{ label: '↩ Open again', value: 'reopen' }] : []), { label: '✏️ Edit', cls: 'pri', value: 'edit' }]);
  if (a === 'broken') return tfStillBroken(t, w);
  if (w.s) {                                   // logged by hand
    if (a !== 'edit') return;
    const s = w.s;
    const v = await form('Work done · ' + fmtDay(s.date, true), tfWorkFields(true), s, { check: tfWorkCheck, onDelete: async () => { if (await sure('Delete this from the work done?', [esc(s.what)], 'Delete')) { t.real.service = t.real.service.filter(x => x !== s); await saveDb(); render(); tfDraw(); return true; } } });
    if (!v) return;
    if (!(await sure('Save these changes?', [fmtDay(v.date, true), ...tfWorkLines(v)]))) return;
    Object.assign(s, v); tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Saved');
    return;
  }
  const r = w.req;                             // a finished request
  if (a === 'reopen') {
    if (!(await sure('Open this request again?', [esc(qrSummary('truck', r)), 'It leaves the work done (and its next service)'], 'Yes'))) return;
    r.status = 'open'; ['doneAt', 'doneNote', 'svc', 'nextDate', 'nextMiles'].forEach(k => delete r[k]); await saveDb(); render(); tfDraw();
  } else if (a === 'edit') {
    const v = await form('Work done · ' + tfFirst(r.request), tfWorkFields(false), { what: r.doneNote || tfFirst(r.request), miles: r.mileage, cost: r.cost ?? '', by: r.doneBy || r.mech?.shop || '', svc: r.svc || '', nextDate: r.nextDate || '', nextMiles: r.nextMiles ?? '' }, { check: tfWorkCheck });
    if (!v) return;
    if (!(await sure('Save these changes?', tfWorkLines(v)))) return;
    Object.assign(r, { doneNote: v.what, cost: v.cost, doneBy: v.by, svc: v.svc, nextDate: v.nextDate, nextMiles: v.nextMiles }); if (v.miles !== '') r.mileage = v.miles;
    tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Saved');
  }
}

// ---------- ⋯ menu on a tile ----------
async function tfMore(key) {
  const t = tfGet(key); if (!t) return;
  const a = await ask('Truck ' + t.num, '', [{ label: 'Close', value: null }, { label: '✏️ Edit truck', value: 'edit' }, { label: '+ New request', value: 'req' }, { label: '+ Log work done', value: 'work' }, { label: '🗑 Remove truck', cls: 'red', value: 'del' }]);
  if (!a) return;
  TF.key = key;
  if (a === 'edit') return tfEdit(key);
  if (a === 'del') return t.real ? tfRemove(t.real) : tfRemoveGhost(t);
  tfOpen(key); if (a === 'req') tfNewReq(); else tfWorkAdd();
}

// ---------- Wiring ----------
Object.assign(actions, {
  tfCalOpen: el => tfOpen(el.dataset.k),   // opens the truck file right on the calendar; ✕ = still on the calendar
  tfOpen: el => tfOpen(el.dataset.k), tfMore: el => tfMore(el.dataset.k), tfAdd: () => tfAdd(),
  tfEdit: () => tfEdit(TF.key), tfNewReq: () => tfNewReq(), tfAddMech: () => tfAddMech(),
  tfPic: el => { const n = document.querySelectorAll('#tfFile .tf-thumbs img').length || 1; TF.pic = (TF.pic + Number(el.dataset.d) + n) % n; tfDraw(); },
  tfPicGo: el => { TF.pic = Number(el.dataset.i); tfDraw(); },
  tfReqEdit: el => tfReqEdit(el.dataset.id), tfMech: el => tfMech(tfJobOf(el)), tfQuote: el => tfQuote(tfJobOf(el)),
  tfReqDone: el => el.dataset.rk ? tfRoundDone(tfJobOf(el)) : tfReqDone(el.dataset.id), tfRoundEdit: el => tfRoundEdit(tfJobOf(el)),
  tfJoin: el => tfJoin(byId(db.truckReqs, el.dataset.id), tfJobOf({ dataset: { rk: el.dataset.rk } })),
  tfWorkAdd: el => tfWorkAdd(!!el.dataset.svc), tfWorkOpen: el => tfWorkOpen(el.dataset.k)
});
// A truck request opened from anywhere (Employee Requests…) opens the truck's file
trOpen = function (id) { const r = byId(db.truckReqs, id); if (r) tfOpen(tfKeyOf(r.truck)); };
// The truck number box suggests the trucks on the list too
const _tfTruckFields = truckFields;
truckFields = function () {
  const f = _tfTruckFields(), box = f.find(x => x.name === 'truck');
  if (box && db?.trucks) box.list = [...new Set([...db.trucks.map(t => t.num), ...(box.list || [])])].sort(trSort);
  return f;
};

// ---------- 💲 Quotes waiting for approval → ✅ Owner Approvals (owner 2026-11-30: "waiting for approval is not showing up
// on the dashboard of owner approval") ----------
// A request whose quotes have a price and "Waiting for approval" gets ONE approval (id ap_tr_<request id>, the same on
// every computer): "Truck 1 repair: <request>", kind Truck repair, amount = the lowest price, details = each shop's price.
// The owner's Approve / Decline there sets the quote's approval back here; picking Approved / Not needed here (or Done,
// or removing the quotes) takes it off the waiting list.
// Scheduled services (round) the same way, id ap_sv_<entry id>, but only once due within 2 weeks / 500 mi (owner 2026-11-30).
function tfApId(r) { return 'ap_tr_' + r.id; }
function tfApSyncJ(J) {
  db.approvals ||= [];
  const o = J.obj, a = byId(db.approvals, J.apId);
  const qs = tfQuotes(o.quote).filter(x => x.amt !== '' && x.amt != null);
  if (o.quote?.approval === 'waiting' && qs.length && J.active && J.soon) {
    const f = { title: J.apTitle, kind: J.apKind, amount: Math.min(...qs.map(x => x.amt)),
      detail: [qs.map(x => `${x.shop || 'Shop'} ${money(x.amt)}`).join(' · '), o.quote.notes || ''].filter(Boolean).join(' · '), ...J.apLink };
    if (!a) db.approvals.push({ id: J.apId, ...f, status: 'pending', askedAt: Date.now() });
    else { Object.assign(a, f); if (a.status === 'approved' || a.status === 'declined') { a.status = 'pending'; a.askedAt = Date.now(); delete a.answeredAt; } }
  } else if (a && ['pending', 'later', 'more'].includes(a.status)) {
    if (o.quote?.approval === 'approved' || o.quote?.approval === 'declined') { a.status = o.quote.approval; a.answeredAt = Date.now(); }
    else db.approvals = db.approvals.filter(x => x !== a);
  }
}
function tfApSync(r) { tfApSyncJ(tfJobReq(r)); }
// Every scheduled service with quotes (or already on Owner Approvals): put it on / take it off by the 2-week rule
function tfRoundSweep() {
  const live = new Set();
  for (const t of tfTrucks()) for (const d of tfDue(t)) {
    const src = d.req || d.s;
    if (src.round?.quote || byId(db.approvals || [], 'ap_sv_' + src.id)) { const J = tfJobRound(t, d); live.add(J.apId); tfApSyncJ(J); }
  }
  // a service that is no longer scheduled takes its waiting approval with it
  db.approvals = (db.approvals || []).filter(a => !(a.roundKey && ['pending', 'later', 'more'].includes(a.status) && !live.has(a.id)));
}
const _tfApMig = migrate;
migrate = function () {
  _tfApMig();
  (db.truckReqs || []).forEach(r => { if (r.quote || byId(db.approvals || [], tfApId(r))) tfApSync(r); });
  // a request that was deleted takes its waiting approval with it
  db.approvals = (db.approvals || []).filter(a => !(a.truckReqId && ['pending', 'later', 'more'].includes(a.status) && !byId(db.truckReqs || [], a.truckReqId)));
  tfRoundSweep();
};
const _tfApAnswer = apAnswer;
apAnswer = async function (a, how, opt) {
  await _tfApAnswer(a, how, opt);
  if (a.status !== how) return;
  const r = a.truckReqId && byId(db.truckReqs, a.truckReqId), J = a.roundKey && tfFindRound(a.roundKey);
  const o = r || J?.obj;
  if (o?.quote) { o.quote.approval = how; await saveDb(); render(); if (document.getElementById('tfFile')) tfDraw(); }
};

// Her day list: a scheduled service at the mechanic whose ready date passed = "Call <shop> about Truck N" too
const _tfRoundHelper = helperTasks;
helperTasks = function () {
  const out = _tfRoundHelper(), skip = (hp().notNow || {})[today()] || [];
  for (const t of tfTrucks()) for (const d of tfDue(t)) {
    const o = (d.req || d.s).round, m = o?.mech;
    if (o?.status !== 'repair' || !m?.shop || !m.backDate || daysUntil(m.backDate) >= 0) continue;
    const id = 'mechsv:' + d.key + ':' + m.backDate;
    const task = { id, ico: '🔧', title: `Call ${m.shop} about Truck ${trKey(t.num)}`, sub: `${d.svc} · was due back ${fmtDay(m.backDate)} · Trucks/Cars`,
      act: () => tfOpen(t.key), help: 'Ask when it will be ready, then update At mechanic (or tap Done).' };
    if (skip.includes(id)) out.push({ ...task, later: true }); else { const i = out.findIndex(x => x.later); out.splice(i < 0 ? out.length : i, 0, task); }
  }
  return out;
};
// The 2-week rule moves with the calendar: check it every hour while the CRM is open (and on every load, in migrate)
setInterval(async () => {
  if (typeof db === 'undefined' || !db?.approvals) return;
  const before = JSON.stringify(db.approvals.map(a => [a.id, a.status]));
  tfRoundSweep();
  if (JSON.stringify(db.approvals.map(a => [a.id, a.status])) !== before) { await saveDb(); render(); }
}, 3600e3);

// ---------- ✅ Work done, opened: everything about that work on the day it was done (owner 2026-11-30: "who did the repairs,
// what their phone numbers are, their websites, how much we paid… sometimes mechanics do work and it's actually still broken") ----------
// The shop's details come from Contacts (matched by company or point of contact), so a number changed there shows here too.
function tfShopInfo(name) {
  const n = norm(name || ''); if (!n || typeof contacts !== 'function') return null;
  return contacts().find(c => norm(c.company || '') === n || norm(c.name || '') === n || norm(ctTitle(c)) === n) || null;
}
function tfShopBox(name) {
  if (!name) return `<div class="tfw-shop none">🔧 <b>Who did it:</b> <span class="muted">not written down. Tap ✏️ Edit to add the shop.</span></div>`;
  const c = tfShopInfo(name);
  return `<div class="tfw-shop">
    <div class="tfw-shop-n">🔧 ${esc(name)}${c?.important ? ' ⭐' : ''}</div>
    ${c?.name && c.company ? `<div class="muted small">Contact: ${esc(c.name)}</div>` : ''}
    ${c?.phone ? `<div>📞 <a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}" data-stop>${esc(ctPhoneFmt(c.phone))}</a></div>` : ''}
    ${c?.website ? `<div>🌐 <a href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener" data-stop>${esc(ctWebShow(c.website))}</a></div>` : ''}
    ${c?.email ? `<div>✉️ <a href="mailto:${esc(c.email)}" data-stop>${esc(c.email)}</a></div>` : ''}
    ${!c ? `<div class="muted small">Not in Contacts yet: add them under 🔧 Mechanics to keep their number and website here.</div>` : ''}</div>`;
}
function tfWorkViewHtml(w) {
  const r = w.req, s = w.s;
  const q = r ? r.quote : s.paidQuote, m = r ? r.mech : s.mech, joined = r ? [] : (s.joined || []);
  const qs = tfQuotes(q), ap = q && (TF_APPROVAL.find(a => a[0] === q.approval) || [])[1];
  const comebacks = db.truckReqs.filter(x => x.comeback === w.key);
  const row = (k, v) => v ? `<div class="tfw-row"><span>${k}</span><b>${v}</b></div>` : '';
  return `<div class="tfw">
    ${r ? `<div class="muted small">Request from ${esc(r.who || '—')} · ${fmtWhen(r.at)}${r.viaQr ? ' · 📱 QR' : ''}</div><p class="tfw-req">${esc(r.request)}</p>${trPicsHtml(r)}` : ''}
    ${joined.map(j => `<div class="muted small">🙋 ${esc(j.who || '—')} asked: ${esc(j.request)}</div>`).join('')}
    <div class="tfw-grid">
      <div>${row('📅 Done', fmtDay(w.day, true))}${row('💲 We paid', w.cost !== '' && w.cost != null ? money(w.cost) : '<span class="muted">not written down</span>')}
        ${row('⏱ Mileage', w.miles !== '' ? num(w.miles) + ' mi' : '')}${row('📝 What was done', esc(r ? (r.doneNote || w.what) : w.what))}
        ${w.svc ? row('🔁 Service', esc(w.svc)) : ''}${m?.dropOff ? row('🚚 Dropped off', fmtDay(m.dropOff, true)) : ''}${m?.backDate ? row('🏁 Ready', fmtDay(m.backDate, true)) : ''}</div>
      <div>${tfShopBox(w.by)}</div></div>
    ${qs.length ? `<div class="tfw-sec">💲 Quotes we got${ap ? ` · <span class="pill ${q.approval === 'declined' ? 'red' : q.approval === 'waiting' ? 'amb' : 'grn'}">${ap}</span>` : ''}</div>
      ${qs.map(x => `<div class="tfw-q">${esc(x.shop || 'Shop')} · <b>${x.amt !== '' && x.amt != null ? money(x.amt) : 'no price'}</b>${tfShopTel(x.shop)}</div>`).join('')}${q.notes ? `<div class="muted small">${esc(q.notes)}</div>` : ''}` : ''}
    ${m?.notes ? `<div class="tfw-sec">🔧 What the mechanic said</div><div class="small" style="white-space:pre-wrap">${esc(m.notes)}</div>` : ''}
    ${comebacks.length ? `<div class="tfw-back">⚠ Came back broken: ${comebacks.map(x => `${fmtWhen(x.at)} (${esc(x.who || '—')}${x.status === 'done' ? ', fixed' : ', still open'})`).join(' · ')}</div>` : ''}
  </div>`;
}
// ⚠ Still broken = a new open request that points back at this work (who did it, when, what we paid)
async function tfStillBroken(t, w) {
  const what = `Still broken after: ${w.what} (${w.by || 'shop not written down'}, ${fmtDay(w.day, true)}${w.cost !== '' && w.cost != null ? ', paid ' + money(w.cost) : ''})`;
  const v = await form('⚠ Still broken · Truck ' + t.num, truckFields(), { truck: t.num, mileage: tfMiles(t), request: what, who: (typeof CL !== 'undefined' && CL.name) || '' });
  if (!v) return;
  if (!(await sure('Open a new request for this?', [esc(qrSummary('truck', v)), `It points back to the work ${w.by ? 'by ' + esc(w.by) : ''} on ${fmtDay(w.day, true)}`]))) return;
  db.truckReqs.push({ id: uid(), ...v, status: 'open', at: Date.now(), comeback: w.key, comebackShop: w.by || '' });
  await saveDb(); render(); tfDraw(); toast('⚠ Request opened');
}

// ---------- Truck dates on the Calendar (owner 2026-11-30: "pull all dates we need to pay attention to into the calendar") ----------
// Next service dates, going to the shop / ready dates, registration + insurance expiring. Built once a second (dayItems runs ~50× a draw).
let tfCalMemo = { at: 0, map: null };
function tfCalMap() {
  if (tfCalMemo.map && tfCalMemo.sv === db.savedAt && Date.now() - tfCalMemo.at < 1000) return tfCalMemo.map;
  const map = {}, add = (day, it) => { if (day) (map[day] ||= []).push(it); }, t0 = today();
  for (const t of tfTrucks()) {
    const n = 'Truck ' + trKey(t.num), k = esc(t.key), act = `tfCalOpen" data-k="${k}`;
    for (const d of tfDue(t)) {
      const o = (d.req || d.s).round || {};
      if (d.nextDate) add(d.nextDate, { ico: '🔧', text: `${n}: ${d.svc} due`, cls: d.nextDate < t0 ? 'late' : 'bill', act });   // worked out from the last service: change it in the truck file
      if (o.status !== 'done' && o.mech) {
        if (o.mech.dropOff) add(o.mech.dropOff, { ico: '🚚', text: `${n} to ${o.mech.shop || 'the shop'} (${d.svc})`, cls: '', act, mv: [o.mech, 'dropOff'] });
        if (o.mech.backDate && o.status === 'repair') add(o.mech.backDate, { ico: '🏁', text: `${n} ready? (${d.svc})`, cls: o.mech.backDate < t0 ? 'late' : '', act, mv: [o.mech, 'backDate'] });
      }
    }
    for (const r of tfOpenReqs(t)) {
      if (!r.mech || r.joinedTo) continue;
      const what = tfFirst(r.request);
      if (r.mech.dropOff) add(r.mech.dropOff, { ico: '🚚', text: `${n} to ${r.mech.shop || 'the shop'}: ${what}`, cls: '', act, mv: [r.mech, 'dropOff'] });
      if (r.mech.backDate && r.status === 'repair') add(r.mech.backDate, { ico: '🏁', text: `${n} ready? ${what}`, cls: r.mech.backDate < t0 ? 'late' : '', act, mv: [r.mech, 'backDate'] });
    }
    if (t.regExp) add(t.regExp, { ico: '🪪', text: `${n} registration expires`, cls: 'late', act, mv: t.real && [t.real, 'regExp'] });
    if (t.insExp) add(t.insExp, { ico: '🛡️', text: `${n} insurance expires`, cls: 'late', act, mv: t.real && [t.real, 'insExp'] });
  }
  return (tfCalMemo = { at: Date.now(), sv: db.savedAt, map }).map;
}
function tfCalItems(day) { return tfCalMap()[day] || []; }

// ---------- 🔧 Our shops bar (owner 2026-12-01: "do the same thing for the trucks but have the shop's name… a contact card
// that pulls up this card like in the contacts… it all should be connected") ----------
// The Contacts page's 🔧 Mechanics, ⭐ starred first. Tap a shop = its contact card (ctOpen), the same one as on Contacts.
// "🚚 N there now" = trucks at that shop right now (requests / scheduled services set to At mechanic). Nothing stored here.
function tfShopNow() {
  const at = {};
  const put = (shop, t) => { const n = norm(shop || ''); if (n) (at[n] ||= new Set()).add(trKey(t)); };
  db.truckReqs.forEach(r => { if (r.status === 'repair') put(r.mech?.shop, r.truck); });
  tfTrucks().forEach(t => tfDue(t).forEach(d => { const o = (d.req || d.s).round; if (o?.status === 'repair') put(o.mech?.shop, t.num); }));
  return at;
}
function tfShopsBarHtml() {
  if (typeof contacts !== 'function') return '';
  const at = tfShopNow();
  const list = contacts().filter(c => c.section === 'mechanics')
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b)));
  const chip = c => {
    const here = [norm(c.company || ''), norm(c.name || ''), norm(ctTitle(c))].reduce((s, k) => { (at[k] || []).forEach(x => s.add(x)); return s; }, new Set());
    return `<a href="#" class="eqs-chip${c.important ? ' star' : ''}" data-action="ctOpen" data-id="${c.id}" title="Open their contact card">${c.important ? '⭐ ' : '🔧 '}${esc(ctTitle(c))}${here.size ? ` <span class="tfs-now" title="At this shop now: Truck ${[...here].join(', Truck ')}">🚚 ${here.size} there now</span>` : ''}</a>`;
  };
  return `<div class="eq-sites"><b>🔧 Our shops</b>${list.map(chip).join('') || '<span class="muted small">None yet. Add the mechanics and shops you take the trucks to.</span>'}<button class="eqs-add" data-tf-shop-add>+ Add shop</button></div>`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-tf-shop-add]')) return;
  e.preventDefault();
  if (await ctNew({ section: 'mechanics' })) render();
});
