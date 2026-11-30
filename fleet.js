/* 🚚 Company Vehicles = truck TILES that open a truck FILE (owner 2026-11-30, from their two pictures: "a tile is like
   the front of a file and then you open up the file").
   db.trucks = [{ id, num, year, make, model, mileage, vin, plate, regExp, insExp, nextDate, nextMiles,
                  photo…photo4, service: [{ id, date, what, miles, cost, note }] }]
   A truck's maintenance requests stay in db.truckReqs (QR codes + "+ New truck request"), matched by number (trKey).
   A request can carry: status open / repair (In repair) / done, checklist [{ id, text, done, doneAt, by }],
   parts [{ id, name, status, eta }], cost. A number that only appears on a request shows as a tile too, and becomes a
   truck the first time its details are saved. Status on the tile is worked out, never typed:
   In Repair (a request in repair) → Needs Service (open request or service overdue) → Service Soon (14 days / 500 mi)
   → Ready. Checklist ticks save at once; everything else asks first. */

const TF_CHECK = ['Inspect full damage and take photos', 'Confirm parts and pricing', 'Receive all parts', 'Remove damaged components', 'Install new parts', 'Test and inspect for safety', 'Final clean and ready for service'];
const TF_PARTS = { stock: ['In stock', 'grn'], ordered: ['Ordered', 'grn'], back: ['Backordered', 'amb'], received: ['Received', 'grn'], need: ['Need to order', 'red'] };
const TF = { key: '', pic: 0, req: '', allHist: false };

const _tfMig = migrate;
migrate = function () {
  _tfMig();
  db.trucks ||= [];
  db.settings.truckChecklist ||= TF_CHECK.slice();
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
function tfMiles(t) {
  const all = [t.mileage, ...tfReqs(t).map(r => r.mileage), ...(t.service || []).map(s => s.miles)].map(numParse).filter(x => x !== '' && x != null && !isNaN(x));
  return all.length ? Math.max(...all) : '';
}
function tfName(t) { return [t.year, t.make, t.model].filter(Boolean).join(' '); }
function tfPhotos(t) { return [t.photo, t.photo2, t.photo3, t.photo4].filter(Boolean); }
// Next service: by date and / or mileage
function tfService(t) {
  const miles = tfMiles(t), nm = numParse(t.nextMiles);
  const overDate = t.nextDate && daysUntil(t.nextDate) < 0, overMiles = nm && miles !== '' && miles >= nm;
  const soonDate = t.nextDate && daysUntil(t.nextDate) <= 14, soonMiles = nm && miles !== '' && nm - miles <= 500;
  const what = [t.nextDate ? fmtDay(t.nextDate, true) : '', nm ? 'at ' + num(nm) + ' mi' : ''].filter(Boolean).join(' or ');
  return { over: !!(overDate || overMiles), soon: !!(soonDate || soonMiles), what };
}
function tfStatus(t) {
  const open = tfOpenReqs(t), sv = tfService(t);
  if (open.some(r => r.status === 'repair')) return ['In Repair', 'amb', '🔧'];
  if (open.length || sv.over) return ['Needs Service', 'red', '🔧'];
  if (sv.soon) return ['Service Soon', 'amb', '📅'];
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
function tfNextHtml(t) {
  const sv = tfService(t);
  if (!sv.what) return '<span class="muted">Not set</span>';
  return sv.over ? `<b class="tf-bad">OVERDUE</b> <span class="muted">(${esc(sv.what)})</span>` : `<span class="${sv.soon ? 'tf-warn' : 'tf-blue'}">${esc(sv.what)}</span>`;
}
function tfPicHtml(v, cls = '') { return v ? `<img class="${cls}" ${picAttr(v)} alt="Truck">` : `<div class="${cls} tf-nopic">🚚</div>`; }

// ---------- The page: tiles ----------
views.vehicles = {
  html() {
    const list = tfTrucks();
    const open = db.truckReqs.filter(r => r.status !== 'done').length;
    return `<div class="page-head"><h1>🚚 Company Vehicles</h1><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="tfAdd">+ Add truck</button><button class="btn pri" data-action="trNew">+ New truck request</button></div></div>
      <div class="tf-sub muted">${list.length} truck${list.length === 1 ? '' : 's'} · ${open} open issue${open === 1 ? '' : 's'}</div>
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
      <div class="tf-open ${nc}"><small>Open issues</small><b>${n}</b></div></div>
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
    { name: 'insExp', label: 'Insurance expires', type: 'date', half: true },
    { name: 'nextDate', label: 'Next service (date)', type: 'date', half: true },
    { name: 'nextMiles', label: 'Next service (mileage)', type: 'number', half: true },
    { name: 'photo', label: 'Picture (front of the tile)', type: 'photo', max: 1100 },
    { name: 'photo2', label: 'Picture 2', type: 'photo', max: 1100 },
    { name: 'photo3', label: 'Picture 3', type: 'photo', max: 1100 },
    { name: 'photo4', label: 'Picture 4', type: 'photo', max: 1100 }
  ];
}
function tfCheckNum(t) {
  return v => { const k = trKey(v.num); if (!k) return 'Type the truck number'; if (db.trucks.some(x => x !== t && trKey(x.num) === k)) return `Truck ${k} is already on the list`; return ''; };
}
async function tfAdd(pre = {}) {
  const v = await form('Add truck', tfFields(), pre, { check: tfCheckNum(null) });
  if (!v) return null;
  if (!(await sure('Add this truck?', [`Truck ${esc(v.num)}${tfName(v) ? ' · ' + esc(tfName(v)) : ''}`]))) return null;
  const t = { id: uid(), ...v, num: trKey(v.num), service: [], at: Date.now() };
  db.trucks.push(t); await saveDb(); render(); toast('✓ Truck added'); return t;
}
async function tfEdit(key) {
  const x = tfGet(key); if (!x) return;
  if (!x.real) { const t = await tfAdd({ num: x.num }); if (t && TF.key === key) TF.key = t.id; if (t) tfDraw(); return; }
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
  if (!(await sure(`Remove Truck ${esc(t.num)}?`, [`Its details and service history are removed`, ...(n ? [`Its ${n} request${n === 1 ? '' : 's'} stay (the tile comes back with just the number)`] : [])], 'Remove'))) return false;
  db.trucks = db.trucks.filter(x => x !== t); await saveDb(); render(); tfClose(); toast('Removed'); return true;
}

// ---------- The truck file ----------
function tfOpen(key, reqId = '') {
  if (!tfGet(key)) return;
  Object.assign(TF, { key, pic: 0, req: reqId, allHist: false });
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
  const open = tfOpenReqs(t);
  const cur = open.find(r => r.id === TF.req) || open[0] || null;
  if (TF.req && !open.some(r => r.id === TF.req)) { const done = tfReqs(t).find(r => r.id === TF.req); if (!done) TF.req = ''; }
  const pics = [...tfPhotos(t), ...(cur ? [cur.photo, cur.photo2, cur.photo3].filter(Boolean) : [])];
  TF.pic = Math.min(TF.pic, Math.max(0, pics.length - 1));
  const [st, cls, ico] = tfStatus(t), miles = tfMiles(t);
  bg.innerHTML = `<div class="modal tf-file" role="dialog">
    <div class="modal-head"><button class="modal-x" data-tf-x title="Back">‹</button><h3>🚚 Truck ${esc(t.num)}</h3>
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
      <div class="tf-cards">
        ${tfIssueCard(t, open, cur)}${tfCheckCard(cur)}${tfPartsCard(cur)}${tfHistCard(t)}
      </div>
    </div></div>`;
}
function tfBox(ico, title, extra, body) { return `<div class="tf-box"><div class="tf-bh"><span>${ico}</span><b>${title}</b>${extra || ''}</div><div class="tf-bb">${body}</div></div>`; }
function tfIssueCard(t, open, cur) {
  if (!cur) return tfBox('✓', 'Current issue', '', `<div class="tf-none">No open issues on this truck.<br><button class="btn sm pri" data-action="tfNewReq" style="margin-top:8px">+ New request</button></div>`);
  const tabs = open.length > 1 ? `<div class="tf-itabs">${open.map((r, i) => `<button class="tab ${r === cur ? 'on' : ''}" data-action="tfReq" data-id="${r.id}">Issue ${i + 1}</button>`).join('')}</div>` : '';
  const first = String(cur.request || '').split(/[.\n]/)[0].slice(0, 60);
  return tfBox('⚠️', 'Current issue', `<button class="btn sm tf-edit" data-action="tfReqEdit" data-id="${cur.id}">✏️ Edit</button>`, `${tabs}
    <div class="tf-ititle">${esc(first)} ${cur.status === 'repair' ? '<span class="pill amb">🔧 In repair</span>' : '<span class="pill red">Open</span>'}</div>
    <p class="tf-itext">${esc(cur.request)}</p>
    <div class="tf-kv2">👤 Reported by: <b>${esc(cur.who || '—')}</b></div>
    <div class="tf-kv2">📅 Reported: <b>${new Date(cur.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</b>${cur.viaQr ? ' · 📱 QR code' : ''}</div>
    ${cur.mileage ? `<div class="tf-kv2">⏱ Mileage then: <b>${num(cur.mileage)} mi</b></div>` : ''}
    <div class="tf-ibtns">${cur.status === 'repair' ? `<button class="btn sm" data-action="tfReqStatus" data-id="${cur.id}" data-s="open">↩ Not in repair</button>` : `<button class="btn sm" data-action="tfReqStatus" data-id="${cur.id}" data-s="repair">🔧 Start repair</button>`}
      <button class="btn sm ok" data-action="tfReqDone" data-id="${cur.id}">✓ Mark done</button></div>`);
}
function tfChecklist(r) { return r.checklist || (db.settings.truckChecklist || TF_CHECK).map((text, i) => ({ id: 'c' + i, text, done: false })); }
function tfCheckCard(cur) {
  if (!cur) return tfBox('📋', 'Diagnostic / repair checklist', '', '<div class="tf-none muted">Shows the steps once there is an open issue.</div>');
  const list = tfChecklist(cur), n = list.filter(c => c.done).length;
  return tfBox('📋', 'Diagnostic / repair checklist', `<span class="tf-cnt">${n} of ${list.length}</span>`, `<div class="tf-checks">${list.map(c => `<label class="tf-check ${c.done ? 'done' : ''}"><input type="checkbox" data-tf-tick="${cur.id}|${c.id}" ${c.done ? 'checked' : ''}><span>${esc(c.text)}</span><small>${c.done && c.doneAt ? fmtWhen(c.doneAt) : ''}</small></label>`).join('')}</div>
    <button class="tf-link" data-action="tfCheckAdd" data-id="${cur.id}">+ Add a step</button>`);
}
function tfPartsCard(cur) {
  if (!cur) return tfBox('📦', 'Parts status', '', '<div class="tf-none muted">No parts needed right now.</div>');
  const parts = cur.parts || [];
  return tfBox('📦', 'Parts status', `<button class="tf-link" data-action="tfPartAdd" data-id="${cur.id}">+ Add part</button>`, parts.length ? `<table class="tf-tbl"><tr><th>Part</th><th>Status</th></tr>${parts.map(p => { const [l, c] = TF_PARTS[p.status] || TF_PARTS.need;
    return `<tr class="click" data-action="tfPartEdit" data-id="${cur.id}" data-p="${p.id}"><td>${esc(p.name)}</td><td><span class="tf-ps ${c}">● ${l}${p.eta && ['ordered', 'back'].includes(p.status) ? (p.status === 'back' ? ' – Est. ' : ' – Arrives ') + fmtDay(p.eta) : ''}</span></td></tr>`; }).join('')}</table>` : '<div class="tf-none muted">No parts added. Tap + Add part.</div>');
}
function tfHistory(t) {
  const done = tfReqs(t).filter(r => r.status === 'done').map(r => ({ day: ymd(new Date(r.doneAt || r.at)), what: String(r.request || '').split(/[.\n]/)[0].slice(0, 50), miles: r.mileage, cost: r.cost, req: r.id }));
  const svc = (t.service || []).map(s => ({ day: s.date, what: s.what, miles: s.miles, cost: s.cost, sid: s.id }));
  return [...svc, ...done].sort((a, b) => String(b.day).localeCompare(String(a.day)));
}
function tfHistCard(t) {
  const h = tfHistory(t), shown = TF.allHist ? h : h.slice(0, 5);
  return tfBox('🔧', 'Service history', `${h.length > 5 ? `<button class="tf-link" data-action="tfHistAll">${TF.allHist ? 'Show less' : `View full history (${h.length}) →`}</button>` : ''}<button class="tf-link" data-action="tfSvcAdd">+ Add service</button>`,
    h.length ? `<table class="tf-tbl"><tr><th>Date</th><th>Service</th><th>Mileage</th><th>Cost</th></tr>${shown.map(x => `<tr class="click" ${x.sid ? `data-action="tfSvcEdit" data-s="${x.sid}"` : `data-action="tfReqView" data-id="${x.req}"`}><td>${fmtDay(x.day, true)}</td><td>${esc(x.what)}</td><td>${x.miles !== '' && x.miles != null ? num(x.miles) : '—'}</td><td>${x.cost !== '' && x.cost != null ? money(x.cost) : '—'}</td></tr>`).join('')}</table>` : '<div class="tf-none muted">Nothing yet. Finished requests and services you add show here.</div>');
}

// ---------- Requests inside the file ----------
async function tfNewReq() {
  const t = tfGet(TF.key); if (!t) return;
  const v = await form('New request · Truck ' + t.num, truckFields(), { truck: t.num, mileage: tfMiles(t) });
  if (!v) return;
  if (!(await sure('Add this truck request?', [esc(qrSummary('truck', v)), 'From ' + esc(v.who)]))) return;
  const r = { id: uid(), ...v, status: 'open', at: Date.now() };
  db.truckReqs.push(r); TF.req = r.id; TF.key = tfKeyOf(v.truck); await saveDb(); render(); tfDraw(); toast('✓ Added');
}
async function tfReqEdit(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const v = await form('Truck request', truckFields(), r, { onDelete: async () => { if (await sure('Delete this truck request?', [esc(qrSummary('truck', r))], 'Delete')) { db.truckReqs = db.truckReqs.filter(x => x !== r); await saveDb(); render(); tfDraw(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [esc(qrSummary('truck', v))]))) return;
  Object.assign(r, v); TF.key = tfKeyOf(r.truck); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
async function tfReqStatus(id, s) {
  const r = byId(db.truckReqs, id); if (!r) return;
  if (!(await sure(s === 'repair' ? 'Start the repair?' : 'Take it out of repair?', [esc(qrSummary('truck', r))], 'Yes'))) return;
  r.status = s; if (s === 'repair') r.repairAt = Date.now(); await saveDb(); render(); tfDraw();
}
async function tfReqDone(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const v = await form('Mark done · ' + qrSummary('truck', r), [
    { name: 'cost', label: 'What did it cost?', type: 'money', half: true },
    { name: 'mileage', label: 'Mileage now', type: 'number', half: true },
    { name: 'doneNote', label: 'What was done', type: 'textarea', placeholder: 'e.g. Replaced front bumper and headlight' }
  ], { mileage: r.mileage }, { saveLabel: 'Mark done' });
  if (!v) return;
  if (!(await sure('Mark this request done?', [esc(qrSummary('truck', r)), ...(v.cost !== '' ? ['Cost ' + money(v.cost)] : [])], 'Yes, done'))) return;
  Object.assign(r, { status: 'done', doneAt: Date.now(), cost: v.cost, doneNote: v.doneNote }); if (v.mileage !== '') r.mileage = v.mileage;
  TF.req = ''; await saveDb(); render(); tfDraw(); toast('✓ Done');
}
async function tfReqView(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const a = await ask('🔧 ' + qrSummary('truck', r), `<div class="ask-list"><p style="white-space:pre-wrap;margin:0 0 8px">${esc(r.request)}</p>${r.doneNote ? `<p style="white-space:pre-wrap"><b>Done:</b> ${esc(r.doneNote)}</p>` : ''}${trPicsHtml(r)}
    <div class="muted small">From ${esc(r.who)} · ${fmtWhen(r.at)} · done ${fmtWhen(r.doneAt || r.at)}${r.cost !== '' && r.cost != null ? ' · ' + money(r.cost) : ''}</div></div>`, [{ label: 'Close', value: null }, { label: '↩ Open again', value: 'reopen' }]);
  if (a !== 'reopen' || !(await sure('Open this request again?', [esc(qrSummary('truck', r))], 'Yes'))) return;
  r.status = 'open'; delete r.doneAt; TF.req = r.id; await saveDb(); render(); tfDraw();
}
// Checklist ticks save at once (like the workday list)
async function tfTick(reqId, cid, on) {
  const r = byId(db.truckReqs, reqId); if (!r) return;
  r.checklist = tfChecklist(r);
  const c = r.checklist.find(x => x.id === cid); if (!c) return;
  c.done = on; if (on) c.doneAt = Date.now(); else delete c.doneAt;
  await saveDb(); tfDraw();
}
async function tfCheckAdd(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const v = await form('Add a step', [{ name: 'text', label: 'Step', required: true }]); if (!v) return;
  if (!(await sure('Add this step?', [esc(v.text)]))) return;
  r.checklist = tfChecklist(r); r.checklist.push({ id: uid(), text: v.text, done: false }); await saveDb(); tfDraw();
}
function tfPartFields() {
  return [
    { name: 'name', label: 'Part', required: true },
    { name: 'status', label: 'Status', type: 'select', options: Object.entries(TF_PARTS).map(([k, [l]]) => [k, l]), half: true },
    { name: 'eta', label: 'Arrives / estimated', type: 'date', half: true }
  ];
}
async function tfPartAdd(id) {
  const r = byId(db.truckReqs, id); if (!r) return;
  const v = await form('Add part', tfPartFields(), { status: 'need' }); if (!v) return;
  if (!(await sure('Add this part?', [esc(v.name) + ' · ' + TF_PARTS[v.status][0]]))) return;
  (r.parts ||= []).push({ id: uid(), ...v }); await saveDb(); tfDraw(); toast('✓ Added');
}
async function tfPartEdit(id, pid) {
  const r = byId(db.truckReqs, id), p = r && (r.parts || []).find(x => x.id === pid); if (!p) return;
  const v = await form('Part', tfPartFields(), p, { onDelete: async () => { if (await sure('Remove this part?', [esc(p.name)], 'Remove')) { r.parts = r.parts.filter(x => x !== p); await saveDb(); tfDraw(); return true; } } });
  if (!v) return;
  if (!(await sure('Save this part?', [esc(v.name) + ' · ' + TF_PARTS[v.status][0]]))) return;
  Object.assign(p, v); await saveDb(); tfDraw(); toast('✓ Saved');
}
// ---------- Service history ----------
function tfSvcFields() {
  return [
    { name: 'date', label: 'Date', type: 'date', required: true, half: true },
    { name: 'miles', label: 'Mileage', type: 'number', half: true },
    { name: 'what', label: 'Service', required: true, list: ['Oil change & inspection', 'Tire rotation & balance', 'Brake inspection', 'New tires', 'Brakes replaced', 'Battery replaced', 'Transmission service', 'DEQ / emissions test'] },
    { name: 'cost', label: 'Cost', type: 'money', half: true },
    { name: 'note', label: 'Notes', type: 'textarea' }
  ];
}
async function tfRealTruck() {
  const x = tfGet(TF.key); if (!x) return null;
  if (x.real) return x.real;
  if (!(await sure(`Add Truck ${esc(x.num)} to the truck list?`, ['Service history is kept on the truck itself'], 'Add it'))) return null;
  const t = { id: uid(), num: x.num, service: [], at: Date.now() }; db.trucks.push(t); TF.key = t.id; return t;
}
async function tfSvcAdd() {
  const x = tfGet(TF.key); if (!x) return;
  const v = await form('Add service · Truck ' + x.num, tfSvcFields(), { date: today(), miles: tfMiles(x) }); if (!v) return;
  if (x.real && !(await sure('Add this service?', [`${fmtDay(v.date, true)} · ${esc(v.what)}${v.cost !== '' ? ' · ' + money(v.cost) : ''}`]))) return;
  const t = await tfRealTruck(); if (!t) return;          // a truck known only from requests asks to be added first
  (t.service ||= []).push({ id: uid(), ...v });
  if (v.miles !== '' && (numParse(t.mileage) || 0) < v.miles) t.mileage = v.miles;
  await saveDb(); render(); tfDraw(); toast('✓ Added');
}
async function tfSvcEdit(sid) {
  const t = tfGet(TF.key)?.real, s = t && (t.service || []).find(x => x.id === sid); if (!s) return;
  const v = await form('Service', tfSvcFields(), s, { onDelete: async () => { if (await sure('Delete this service?', [esc(s.what)], 'Delete')) { t.service = t.service.filter(x => x !== s); await saveDb(); tfDraw(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [`${fmtDay(v.date, true)} · ${esc(v.what)}`]))) return;
  Object.assign(s, v); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}

// ---------- ⋯ menu on a tile ----------
async function tfMore(key) {
  const t = tfGet(key); if (!t) return;
  const a = await ask('Truck ' + t.num, '', [{ label: 'Close', value: null }, { label: '✏️ Edit truck', value: 'edit' }, { label: '+ New request', value: 'req' }, { label: '+ Add service', value: 'svc' }, ...(t.real ? [{ label: '🗑 Remove truck', cls: 'red', value: 'del' }] : [])]);
  if (!a) return;
  TF.key = key;
  if (a === 'edit') return tfEdit(key);
  if (a === 'del') return tfRemove(t.real);
  tfOpen(key); if (a === 'req') tfNewReq(); else tfSvcAdd();
}

// ---------- Wiring ----------
Object.assign(actions, {
  tfOpen: el => tfOpen(el.dataset.k), tfMore: el => tfMore(el.dataset.k), tfAdd: () => tfAdd(),
  tfEdit: () => tfEdit(TF.key), tfNewReq: () => tfNewReq(),
  tfPic: el => { TF.pic += Number(el.dataset.d); const n = document.querySelectorAll('#tfFile .tf-thumbs img').length || 1; TF.pic = (TF.pic + n) % n; tfDraw(); },
  tfPicGo: el => { TF.pic = Number(el.dataset.i); tfDraw(); },
  tfReq: el => { TF.req = el.dataset.id; TF.pic = 0; tfDraw(); },
  tfReqEdit: el => tfReqEdit(el.dataset.id), tfReqStatus: el => tfReqStatus(el.dataset.id, el.dataset.s), tfReqDone: el => tfReqDone(el.dataset.id),
  tfReqView: el => tfReqView(el.dataset.id), tfCheckAdd: el => tfCheckAdd(el.dataset.id),
  tfPartAdd: el => tfPartAdd(el.dataset.id), tfPartEdit: el => tfPartEdit(el.dataset.id, el.dataset.p),
  tfSvcAdd: () => tfSvcAdd(), tfSvcEdit: el => tfSvcEdit(el.dataset.s), tfHistAll: () => { TF.allHist = !TF.allHist; tfDraw(); }
});
document.addEventListener('change', e => {
  const c = e.target.closest?.('[data-tf-tick]'); if (!c) return;
  const [rid, cid] = c.dataset.tfTick.split('|'); tfTick(rid, cid, c.checked);
});
// A truck request opened from anywhere (Employee Requests…) opens the truck's file on that request
trOpen = function (id) { const r = byId(db.truckReqs, id); if (r) tfOpen(tfKeyOf(r.truck), id); };
// The truck number box suggests the trucks on the list too
const _tfTruckFields = truckFields;
truckFields = function () {
  const f = _tfTruckFields(), box = f.find(x => x.name === 'truck');
  if (box && db?.trucks) box.list = [...new Set([...db.trucks.map(t => t.num), ...(box.list || [])])].sort(trSort);
  return f;
};
