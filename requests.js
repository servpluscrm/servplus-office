/* 📱 QR codes for staff requests (owner 2026-11-30).
   Codes hang on the office wall, one for each kind of request. A staff member scans one with their phone camera and a
   short form opens (no login): Supplies → Purchasing, Equipment broken → Shop & Equipment, Truck maintenance → Company
   Vehicles, Time off → Time Off. Every request is also listed on 🙋 Employee Requests (db.staffReqs), New until opened.
   - ONE list of boxes per section: the form a staff member sees is built from that section's own fields (purFields,
     eqFields, truckFields, toFields) minus the office-only ones. Management → QR code maker picks which boxes staff see
     (db.settings.qrShow[type]); required boxes always show. Change a section and its QR form changes with it.
   - Printed codes only hold the kind + a hidden company code (db.settings.qrKey) + anything filled in ahead ("f"), so
     codes never need reprinting when the boxes change. 🔑 New company code = every printed code stops working.
   - The office publishes the forms as db.qrForms (on every save). The Edge Function "office-request" (Verify JWT OFF)
     checks the company code, hands out the form and puts what was sent in db.qrIn as its own row "qrIn|<id>". An office
     computer files it into its section (qrIntake, every 5 s); the record id is "qr_<id>", so two computers filing the
     same request make one record.
   - On this computer only (localhost, not online) the scan page reads / writes this browser's data directly, for testing. */

window.OFFICE_REQ_PAGE = /[?&]req=/.test(location.search);
const QR_SITE = 'https://servplus-office.servpluscrm.workers.dev';
// The server helper's web address (Edge Function office-request on ServPlus Office)
const QR_FN = 'office-request';
const QR_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';

// ---------- Truck maintenance (Trucks/Cars) ----------
// The trucks that are really made on the Trucks/Cars page (owner 2026-12-11: the QR form only PICKS one of these)
function qrTruckNums() {
  const k = x => String(x ?? '').replace(/truck|#/gi, '').trim().toUpperCase();
  return [...new Set((db.trucks || []).map(t => k(t.num)).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
function truckFields() {
  return [
    { name: 'who', label: 'Technician name', required: true },
    { name: 'truck', label: 'Truck number', required: true, half: true, list: qrTruckNums() },
    { name: 'mileage', label: 'Mileage', type: 'number', half: true },
    { name: 'request', label: 'Request', type: 'textarea', required: true, placeholder: 'What does the truck need?' },
    { name: 'photo', label: 'Picture', type: 'photo' },
    { name: 'photo2', label: 'Picture 2', type: 'photo' },
    { name: 'photo3', label: 'Picture 3', type: 'photo' }
  ];
}

// ---------- The four kinds of request ----------
const QR_TYPES = {
  supplies: { ico: '🛒', label: 'Supplies / restock', list: 'purchases', page: 'purchasing', fields: () => purFields(), nameField: 'by',
    staff: ['item', 'price', 'qty', 'note', 'photo'], prefill: 'item', words: 'Scan to ask for supplies',
    adjust: { price: { label: 'Estimated cost (each)', hint: 'About how much one costs, if you know.' } } },
  equipment: { ico: '🔧', label: 'Shop equipment', list: 'equipment', page: 'shop', fields: () => eqFields(),
    staff: ['name', 'note', 'photo'], prefill: 'name', words: 'Scan to report broken equipment, ask for a part or mark it fixed',
    adjust: { name: { label: 'Which machine', hint: 'e.g. Dehu #12', list: () => db.equipment.map(e => e.name) }, note: { label: 'What is wrong' }, photo: { label: 'Picture' } } },
  truck: { ico: '🚚', label: 'Truck maintenance', list: 'truckReqs', page: 'vehicles', fields: () => truckFields(), nameField: 'who',
    staff: ['truck', 'mileage', 'request', 'photo', 'photo2', 'photo3'], prefill: 'truck', words: 'Scan to report a truck problem',
    adjust: { truck: { pick: () => qrTruckNums(), pickWord: 'Pick your truck' } } },
  timeoff: { ico: '🏖️', label: 'Time off', list: 'timeOff', page: 'calendar', fields: () => toFields(), nameField: 'who',
    staff: ['kind', 'from', 'to', 'note'], prefill: null, words: 'Scan to ask for time off' }
};
function qrShow(type) { return db.settings.qrShow?.[type] || QR_TYPES[type].staff; }
function qrStaffFields(type) { const T = QR_TYPES[type]; return T.fields().filter(f => f.name !== T.nameField); }
// What the staff form shows, built from the section's own boxes
function qrFormFor(type) {
  const T = QR_TYPES[type], show = qrShow(type);
  const fields = qrStaffFields(type).filter(f => f.required || show.includes(f.name)).map(f => {
    const a = T.adjust?.[f.name] || {};
    const o = { name: f.name, label: a.label || f.label, type: f.type || 'text' };
    if (f.required) o.required = true;
    const hint = 'hint' in a ? a.hint : f.hint; if (hint) o.hint = hint;
    const list = a.list ? a.list() : f.list; if (list?.length) o.list = [...new Set(list)].slice(0, 200);
    if (f.options) o.options = f.options;
    if (a.pick) {   // a drop-down of what already exists: people on the QR form can only choose, never make one
      o.type = 'select'; delete o.list;
      o.options = [['', a.pickWord || 'Pick one'], ...a.pick().map(x => [x, 'Truck ' + x])];
    }
    if (f.half) o.half = true;
    if (f.placeholder) o.placeholder = f.placeholder;
    if (f.value != null && f.name !== T.nameField) o.value = f.value;
    return o;
  });
  return { type, title: T.label, ico: T.ico, prefill: T.prefill, fields };
}
function qrForms() { return Object.fromEntries(Object.keys(QR_TYPES).map(k => [k, qrFormFor(k)])); }

const _qrMigrate = migrate;
migrate = function () {
  _qrMigrate();
  // Estimated cost added to the supplies form (owner 2026-12-02): a saved box list gets it once
  if (db.settings.qrShow?.supplies && !db.settings.qrPriceAdded && !db.settings.qrShow.supplies.includes('price')) db.settings.qrShow.supplies.splice(1, 0, 'price');
  db.settings.qrPriceAdded = true;
  db.truckReqs ||= []; db.staffReqs ||= []; db.qrCodes ||= []; db.qrIn ||= [];
  db.settings.qrShow ||= {};
};
// Keep the published forms up to date on every save
const _qrSave = saveDb;
saveDb = async function () {
  if (db && !window.OFFICE_REQ_PAGE && db.settings) {
    try { const f = qrForms(); if (JSON.stringify(f) !== JSON.stringify(db.qrForms)) db.qrForms = f; } catch (e) { console.warn('Office CRM: QR forms', e); }
  }
  return _qrSave.apply(this, arguments);
};
function qrKey() {
  if (!db.settings.qrKey) { db.settings.qrKey = Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); saveDb(); }
  return db.settings.qrKey;
}
function qrUrl(type, fill) { return `${QR_SITE}/?req=${type}&k=${qrKey()}${fill ? '&f=' + encodeURIComponent(fill) : ''}`; }

// ---------- Filing what staff sent ----------
function qrSummary(type, v) {
  if (type === 'shop') return v.summary || '';
  if (type === 'supplies') return `${v.item || ''}${Number(v.qty) > 1 ? ' × ' + num(v.qty) : ''}`;
  if (type === 'equipment') return `${v.name || ''}${v.note ? ': ' + v.note : ''}`;
  if (type === 'truck') return `Truck ${v.truck || ''}${v.mileage ? ' · ' + num(v.mileage) + ' mi' : ''}: ${v.request || ''}`;
  if (type === 'timeoff') return `${v.from ? fmtDay(v.from) : ''} – ${v.to ? fmtDay(v.to, true) : ''}${v.note ? ' · ' + v.note : ''}`;
  return '';
}
function qrFile(r) {
  if (r.type === 'shop') return qrShopFile(r);                          // equipment.js
  if (r.type === 'supplies' && r.values?.act === 'pickup') return qrPickupFile(r);
  const T = QR_TYPES[r.type]; if (!T) return;
  if (db.staffReqs.some(x => x.id === r.id)) return;                  // already filed (the other computer did it)
  const names = new Set(T.fields().map(f => f.name)), v = {};
  const numBox = new Set(T.fields().filter(f => f.type === 'number' || f.type === 'money').map(f => f.name));
  Object.entries(r.values || {}).forEach(([k, x]) => { if (names.has(k)) v[k] = numBox.has(k) ? numParse(x) : x; });
  const recId = 'qr_' + r.id, at = r.at || Date.now();
  if (r.type === 'equipment') {
    let e = db.equipment.find(x => norm(x.name) === norm(v.name));
    if (e) {
      e.qrLog ||= [];
      if (!e.qrLog.some(x => x.id === r.id)) e.qrLog.push({ id: r.id, at, by: r.name, what: v.note || '' });
      if (['repair', 'schedule', 'shop'].includes(e.status)) { if (v.note) e.note = v.note; } else eqMarkBroken(e, v.note || '', ymd(at), r.name); if (v.photo && !e.photo) e.photo = v.photo;
    } else {
      e = { id: recId, name: v.name, status: 'repair', brokeAt: ymd(at), brokeBy: r.name, note: v.note || '', photo: v.photo || '', at, qrLog: [{ id: r.id, at, by: r.name, what: v.note || '' }] };
      db.equipment.push(e);
    }
    db.staffReqs.push({ id: r.id, type: r.type, name: r.name, at, values: { name: v.name, note: v.note }, recId: e.id });
    return;
  }
  const list = db[T.list];
  if (!list.some(x => x.id === recId)) {
    const rec = { id: recId, ...v, [T.nameField]: r.name, at, viaQr: true };
    if (r.type === 'supplies') { rec.qty = Number(v.qty) || 1; rec.status = 'pending'; }
    if (r.type === 'truck') rec.status = 'open';
    list.push(rec);
  }
  const keep = { ...v }; T.fields().filter(f => f.type === 'photo').forEach(f => delete keep[f.name]);
  db.staffReqs.push({ id: r.id, type: r.type, name: r.name, at, values: keep, recId });
}
async function qrIntake() {
  if (!db || window.OFFICE_REQ_PAGE || !db.qrIn?.length) return;
  let n = 0;
  for (const r of db.qrIn.slice()) {
    try { const had = db.staffReqs.some(x => x.id === r.id); qrFile(r); if (!had) n++; }
    catch (e) { console.warn('Office CRM: could not file a staff request', e); continue; }
    db.qrIn = db.qrIn.filter(x => x.id !== r.id);
  }
  await saveDb();
  if (typeof clRedraw === 'function') clRedraw(); else render();
  if (n) toast(`📱 ${n} new staff request${n > 1 ? 's' : ''}`);
}
setInterval(qrIntake, 5000);

// ---------- 🙋 Employee Requests (the inbox) ----------
let srTab = 'new';
function srOpenRec(r) {
  if (r.type === 'supplies') return purOpen(r.recId);
  if (r.type === 'equipment') return eqOpen(r.recId);
  if (r.type === 'shop') return r.recId ? eqOpen(r.recId) : (location.hash = '#/shop');
  if (r.type === 'truck') return trOpen(r.recId);
  location.hash = '#/calendar';
}
views.requests = {
  html() {
    const all = db.staffReqs.slice().sort((a, b) => b.at - a.at);
    const list = srTab === 'new' ? all.filter(r => !r.seen) : all;
    const tabs = [['new', `New (${all.filter(r => !r.seen).length})`], ['all', 'All']];
    return `<div class="page-head"><h1>🙋 Employee Requests</h1><a class="btn" href="#/management">📱 QR codes</a></div>
      <div class="card">${cardHead('📥', 'Requests from staff')}
      <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${srTab === k ? 'on' : ''}" data-action="srTab" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="rows">${list.map(r => { const T = QR_TYPES[r.type] || { ico: '📝', label: r.type };
        return `<div class="row click" data-action="srOpen" data-id="${r.id}"><span class="thumb">${T.ico}</span><div class="row-main"><div class="row-t">${esc(qrSummary(r.type, r.values || {}))}</div>
          <div class="row-s">${esc(T.label)} · from <b>${esc(r.name)}</b> · ${new Date(r.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div></div>
          ${r.seen ? '<span class="pill gry">Seen</span>' : `<span class="pill amb">New</span><button class="btn sm" data-action="srSeen" data-id="${r.id}">✓ Seen</button>`}</div>`; }).join('') || `<div class="empty">${srTab === 'new' ? 'No new requests.' : 'No requests yet.'} Staff send them by scanning a QR code on the office wall.</div>`}</div></div>
      <div class="small muted" style="margin-top:8px">Each request is also filed in its own section: supplies in Purchase Requests, broken equipment in Equipment, trucks in Trucks/Cars, time off in Time Off.</div>`;
  }
};

// ---------- 🚚 Trucks/Cars: truck maintenance requests ----------
let trTab = 'open', trTruck = '';
// "14", "Truck 14", "truck #14" = the same truck
function trKey(t) { return String(t ?? '').replace(/truck|#/gi, '').trim().toUpperCase(); }
function trSort(a, b) { return a.localeCompare(b, 'en', { numeric: true }); }
views.vehicles = {
  html() {
    const f = { open: t => t.status !== 'done', done: t => t.status === 'done', all: () => true }[trTab];
    const mine = db.truckReqs.filter(t => !trTruck || trKey(t.truck) === trTruck);
    // By truck number, then newest first, so each truck's requests sit together (owner 2026-11-30)
    const list = mine.filter(f).sort((a, b) => trSort(trKey(a.truck), trKey(b.truck)) || b.at - a.at);
    const tabs = [['open', `Open (${mine.filter(t => t.status !== 'done').length})`], ['done', `Done (${mine.filter(t => t.status === 'done').length})`], ['all', `All (${mine.length})`]];
    const trucks = [...new Set(db.truckReqs.map(t => trKey(t.truck)).filter(Boolean))].sort(trSort);
    const openOf = k => db.truckReqs.filter(t => trKey(t.truck) === k && t.status !== 'done').length;
    const chips = `<div class="tr-chips"><button class="tab ${trTruck ? '' : 'on'}" data-action="trTruck" data-k="">All trucks</button>${trucks.map(k => { const n = openOf(k);
      return `<button class="tab ${trTruck === k ? 'on' : ''}" data-action="trTruck" data-k="${esc(k)}">Truck ${esc(k)}${n ? ` <span class="tr-n">${n}</span>` : ''}</button>`; }).join('')}</div>`;
    let sum = '';
    if (trTruck) {
      const miles = mine.map(t => numParse(t.mileage)).filter(x => x !== '');
      const last = mine.slice().sort((a, b) => b.at - a.at)[0];
      sum = `<div class="tr-sum">🚚 <b>Truck ${esc(trTruck)}</b> · ${mine.length} request${mine.length === 1 ? '' : 's'} · ${openOf(trTruck)} open${miles.length ? ` · highest mileage <b>${num(Math.max(...miles))}</b>` : ''}${last ? ` · last ${fmtWhen(last.at)}` : ''}</div>`;
    }
    return `<div class="page-head"><h1>🚚 Trucks/Cars</h1><button class="btn pri" data-action="trNew">+ New truck request</button></div>
      <div class="card">${cardHead('🛠️', 'Truck maintenance requests', chips)}${sum}
      <div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${trTab === k ? 'on' : ''}" data-action="trTab" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="rows">${list.map(t => `<div class="row click" data-action="trOpen" data-id="${t.id}">${t.photo ? `<img class="thumb" ${picAttr(t.photo)}>` : '<span class="thumb">🚚</span>'}<div class="row-main">
        <div class="row-t">Truck ${esc(t.truck)}${t.mileage ? ` <span class="muted">· ${num(t.mileage)} mi</span>` : ''}</div>
        <div class="row-s">${esc(t.request)} · ${esc(t.who)} · ${fmtWhen(t.at)}${t.viaQr ? ' · 📱 QR' : ''}</div></div>
        ${t.status === 'done' ? `<span class="pill gry">Done ${t.doneAt ? fmtWhen(t.doneAt) : ''}</span>` : '<span class="pill amb">Open</span>'}</div>`).join('') || '<div class="empty">Nothing here.</div>'}</div></div>
      <div class="small muted" style="margin-top:8px">Coming next: DMV registration dates, insurance and maintenance reminders.</div>`;
  }
};
function trPicsHtml(t) {
  const pics = [t.photo, t.photo2, t.photo3].filter(Boolean);
  return pics.length ? `<div class="tr-pics">${pics.map(p => `<img ${picAttr(p)} alt="Picture" data-action="trPicBig" title="See it bigger">`).join('')}</div>` : '';
}
async function trNew() {
  const v = await form('New truck request', truckFields());
  if (!v) return;
  if (!(await sure('Add this truck request?', [esc(qrSummary('truck', v)), 'From ' + esc(v.who)]))) return;
  db.truckReqs.push({ id: uid(), ...v, status: 'open', at: Date.now() }); await saveDb(); render(); toast('✓ Added');
}
async function trOpen(id) {
  const t = byId(db.truckReqs, id); if (!t) return;
  const btns = [{ label: 'Close', value: null }, { label: '✏️ Edit', value: 'edit' }];
  btns.push(t.status === 'done' ? { label: '↩ Open again', value: 'reopen' } : { label: '✓ Mark done', cls: 'ok', value: 'done' });
  const html = `<div class="ask-list"><b>Truck ${esc(t.truck)}</b>${t.mileage ? ' · ' + num(t.mileage) + ' miles' : ''}
    <p style="margin:8px 0;white-space:pre-wrap">${esc(t.request)}</p>${trPicsHtml(t)}<div class="muted small">From ${esc(t.who)} · ${new Date(t.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${t.viaQr ? ' · sent by QR code' : ''}${t.status === 'done' ? ' · done ' + fmtWhen(t.doneAt) : ''}</div></div>`;
  const a = await ask('🚚 Truck request', html, btns);
  if (a === 'edit') {
    const v = await form('Truck request', truckFields(), t, { onDelete: async () => { if (await sure('Delete this truck request?', [esc(qrSummary('truck', t))], 'Delete')) { db.truckReqs = db.truckReqs.filter(x => x !== t); await saveDb(); render(); return true; } } });
    if (!v) return;
    if (!(await sure('Save these changes?', [esc(qrSummary('truck', v))]))) return;
    Object.assign(t, v); await saveDb(); render(); toast('✓ Saved');
  } else if (a === 'done' || a === 'reopen') {
    if (!(await sure(a === 'done' ? 'Mark this truck request done?' : 'Open this request again?', [esc(qrSummary('truck', t))], 'Yes'))) return;
    if (a === 'done') { t.status = 'done'; t.doneAt = Date.now(); } else { t.status = 'open'; delete t.doneAt; }
    await saveDb(); render();
  }
}

// ---------- ⚙️ Management: QR code maker (owner picked Option 1) ----------
const qrMk = { type: 'supplies', fill: '', words: '' };
function qrWordsFor(t) { return qrMk.words || QR_TYPES[t].words; }
function qrCardHtml() {
  const t = qrMk.type, T = QR_TYPES[t], show = qrShow(t);
  const pf = T.prefill && qrFormFor(t).fields.find(f => f.name === T.prefill);
  return `<div class="card qrm-card">${cardHead('📱', 'QR codes for staff requests')}
    <div class="qrm">
      <div class="qrm-l">
        <div class="fld"><label>What is this code for?</label><select id="qrType">${Object.entries(QR_TYPES).filter(([k]) => k !== 'shop').map(([k, x]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${x.ico} ${esc(x.label)}</option>`).join('')}</select></div>
        ${pf ? `<div class="fld"><label>Fill in by itself (optional): ${esc(pf.label)}</label><input id="qrFill" value="${esc(qrMk.fill)}" list="qrFillList" autocomplete="off" placeholder="Leave empty for a general code"><datalist id="qrFillList">${(pf.list || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist><div class="hint">e.g. one code per truck or per machine.</div></div>` : ''}
        <div class="fld"><label>Words printed under it</label><input id="qrWords" value="${esc(qrWordsFor(t))}" autocomplete="off"></div>
        ${t === 'equipment' ? `<div class="fld"><label>What staff see</label><div class="hint" style="font-size:13px">The shop page with four buttons: 🔴 Report broken · 📦 Request a part · 🔎 Check status (part arrived) · ✅ Mark fixed. They type their name each time. A machine filled in above opens straight on Report broken for that machine.</div></div>` : ''}
        <div class="fld" ${t === 'equipment' ? 'hidden' : ''}><label>Boxes staff fill in</label><div class="qrm-boxes">
          <label class="qrm-box on"><input type="checkbox" checked disabled> Their name</label>
          ${qrStaffFields(t).map(f => { const a = T.adjust?.[f.name] || {}, on = f.required || show.includes(f.name);
            return `<label class="qrm-box ${on ? 'on' : ''}"><input type="checkbox" data-qr-show="${f.name}" ${on ? 'checked' : ''} ${f.required ? 'disabled' : ''}> ${esc(a.label || f.label)}${f.required ? ' *' : ''}</label>`; }).join('')}
        </div><div class="hint">These are the boxes of ${esc({ purchasing: 'Purchase Requests', shop: 'Equipment', vehicles: 'Trucks/Cars', calendar: 'Time Off' }[T.page])}. Change the section and the form changes with it. Codes already printed keep working.</div></div>
      </div>
      <div class="qrm-r">
        <div class="qr-sheet"><div class="qr-sheet-brand">SERVPLUS</div><div class="qr-sheet-t">${T.ico} ${esc(T.label)}${qrMk.fill ? ' · ' + esc(qrMk.fill) : ''}</div><div id="qrPrev" class="qr-prev">Drawing…</div><div class="qr-sheet-w">${esc(qrWordsFor(t))}</div></div>
        <div class="btn-row" style="justify-content:center;margin-top:10px"><button class="btn" data-action="qrPrint">🖨 Print</button><button class="btn" data-action="qrPic">⬇ Save picture</button><button class="btn pri" data-action="qrSave">💾 Save this code</button></div>
        <div class="small muted" style="margin-top:6px;text-align:center"><a href="${esc(qrUrl(t, qrMk.fill))}" target="_blank" rel="noopener">Try the form ↗</a></div>
      </div>
    </div>
    <div class="qrm-list"><div class="qrm-list-h">Codes made (${db.qrCodes.length})${db.qrCodes.length > 1 ? ' <button class="btn sm" data-action="qrPrintAll">🖨 Print all on one sheet</button>' : ''}</div>
      ${db.qrCodes.map(c => { const X = QR_TYPES[c.type]; return X ? `<div class="row"><span class="thumb">${X.ico}</span><div class="row-main"><div class="row-t">${esc(X.label)}${c.fill ? ' · ' + esc(c.fill) : ''}</div><div class="row-s">${esc(c.words)} · made ${fmtWhen(c.at)}</div></div>
        <button class="btn sm" data-action="qrPrintOne" data-id="${c.id}">🖨 Print</button><button class="btn sm" data-action="qrDel" data-id="${c.id}">✕</button></div>` : ''; }).join('') || '<div class="empty">No codes saved yet. Make one above and press 💾 Save this code.</div>'}
      <div class="small muted" style="margin-top:8px">🔑 Every code carries the company code, so only someone with a real code can send a request. If a code gets out, <button class="btn sm red" data-action="qrNewKey">New company code</button> (every printed code stops working; print them again).</div>
    </div></div>`;
}
let qrLibP = null;
function qrLib() {
  if (window.qrcode) return Promise.resolve();
  return qrLibP ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = QR_LIB; s.onload = res; s.onerror = () => { qrLibP = null; rej(new Error('Could not load the QR code maker. Check the internet.')); }; document.head.appendChild(s); });
}
async function qrSvg(url) { await qrLib(); const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); }
async function qrDraw() {
  const el = document.getElementById('qrPrev'); if (!el) return;
  try { el.innerHTML = await qrSvg(qrUrl(qrMk.type, qrMk.fill)); } catch (e) { el.textContent = '⚠ ' + e.message; }
}
function qrWire() {
  if (!document.getElementById('qrType')) return;
  qrKey();
  document.getElementById('qrType').onchange = e => { qrMk.type = e.target.value; qrMk.fill = ''; qrMk.words = ''; render(); };
  const fill = document.getElementById('qrFill');
  if (fill) fill.oninput = () => { qrMk.fill = fill.value.trim(); document.querySelector('.qr-sheet-t').textContent = `${QR_TYPES[qrMk.type].ico} ${QR_TYPES[qrMk.type].label}${qrMk.fill ? ' · ' + qrMk.fill : ''}`; const a = document.querySelector('.qrm-card a[target]'); if (a) a.href = qrUrl(qrMk.type, qrMk.fill); clearTimeout(qrWire.t); qrWire.t = setTimeout(qrDraw, 250); };
  const w = document.getElementById('qrWords');
  w.oninput = () => { qrMk.words = w.value; document.querySelector('.qr-sheet-w').textContent = qrWordsFor(qrMk.type); };
  document.querySelectorAll('[data-qr-show]').forEach(cb => cb.onchange = async () => {
    const t = qrMk.type, now = new Set(qrShow(t)), lbl = cb.parentElement.textContent.trim();
    if (!(await sure('Change what staff fill in?', [`${cb.checked ? 'Show' : 'Hide'} <b>${esc(lbl)}</b> on the ${esc(QR_TYPES[t].label)} form`, 'Codes already printed show the change too.'], 'Yes, change it'))) { cb.checked = !cb.checked; return; }
    cb.checked ? now.add(cb.dataset.qrShow) : now.delete(cb.dataset.qrShow);
    db.settings.qrShow[t] = [...now]; await saveDb(); render(); toast('✓ Saved');
  });
  qrDraw();
}
const _mgHtml = views.management.html, _mgAfter = views.management.after;
views.management.html = function () { return _mgHtml.apply(this, arguments) + qrCardHtml(); };
views.management.after = function () { _mgAfter?.apply(this, arguments); qrWire(); };

function qrSheetHtml(c, svg) {
  const T = QR_TYPES[c.type];
  return `<div class="sheet"><div class="b">SERVPLUS</div><div class="t">${T.ico} ${esc(T.label)}${c.fill ? ' · ' + esc(c.fill) : ''}</div>${svg}<div class="w">${esc(c.words)}</div><div class="s">Point your phone camera at the code</div></div>`;
}
async function qrPrintCodes(codes) {
  const w = window.open('', '_blank');
  if (!w) return toast('The browser blocked the print window. Allow pop-ups for this site.');
  w.document.write('<p style="font-family:sans-serif">Getting the codes ready…</p>');
  try {
    const sheets = [];
    for (const c of codes) sheets.push(qrSheetHtml(c, await qrSvg(qrUrl(c.type, c.fill))));
    const many = codes.length > 1;
    w.document.open();
    w.document.write(`<!doctype html><title>SERVPLUS QR codes</title><style>
      body{font-family:'Segoe UI',Arial,sans-serif;margin:0;color:#0f172a}
      .wrap{display:flex;flex-wrap:wrap;gap:${many ? '0.3in' : '0'};justify-content:center;padding:0.3in}
      .sheet{text-align:center;width:${many ? '3.4in' : '6in'};padding:0.25in;border:2px solid #0b6fb8;border-radius:16px;break-inside:avoid;margin:${many ? '0' : '0.5in auto'}}
      .b{font-weight:800;letter-spacing:2px;color:#0b6fb8;font-size:${many ? '14px' : '22px'}}
      .t{font-weight:800;font-size:${many ? '18px' : '32px'};margin:6px 0 10px}
      svg{width:100%;height:auto}
      .w{font-size:${many ? '15px' : '24px'};font-weight:600;margin-top:8px}
      .s{font-size:${many ? '11px' : '15px'};color:#64748b;margin-top:4px}
      </style><div class="wrap">${sheets.join('')}</div><script>setTimeout(()=>print(),300)<\/script>`);
    w.document.close();
  } catch (e) { w.close(); toast('⚠ ' + e.message); }
}
async function qrSavePicture() {
  const t = qrMk.type, T = QR_TYPES[t];
  try {
    await qrLib();
    const q = qrcode(0, 'M'); q.addData(qrUrl(t, qrMk.fill)); q.make();
    const n = q.getModuleCount(), cell = 14, pad = 40, size = n * cell, W = size + pad * 2, H = size + pad * 2 + 150;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#0b6fb8'; g.font = 'bold 26px Segoe UI, Arial'; g.textAlign = 'center'; g.fillText('SERVPLUS', W / 2, 44);
    g.fillStyle = '#0f172a'; g.font = 'bold 30px Segoe UI, Arial'; g.fillText(T.label + (qrMk.fill ? ' · ' + qrMk.fill : ''), W / 2, 88);
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(pad + k * cell, 110 + r * cell, cell, cell);
    g.font = '600 24px Segoe UI, Arial'; g.fillText(qrWordsFor(t), W / 2, 110 + size + 50);
    const a = document.createElement('a'); a.href = c.toDataURL('image/png');
    a.download = `QR - ${T.label.replace(/[\\/:*?"<>|]/g, '')}${qrMk.fill ? ' - ' + qrMk.fill.replace(/[\\/:*?"<>|]/g, '') : ''}.png`; a.click();
  } catch (e) { toast('⚠ ' + e.message); }
}
Object.assign(actions, {
  srTab: el => { srTab = el.dataset.k; render(); },
  srOpen: async el => { const r = byId(db.staffReqs, el.dataset.id); if (!r) return; if (!r.seen) { r.seen = Date.now(); await saveDb(); render(); } srOpenRec(r); },
  srSeen: async el => { const r = byId(db.staffReqs, el.dataset.id); if (!r) return; r.seen = Date.now(); await saveDb(); render(); },
  trNew: () => trNew(), trOpen: el => trOpen(el.dataset.id), trTab: el => { trTab = el.dataset.k; render(); },
  trTruck: el => { trTruck = el.dataset.k; trTab = trTruck ? 'all' : 'open'; render(); },
  trPicBig: el => {
    const w = window.open('', '_blank');
    if (!w) return toast('The browser blocked the window. Allow pop-ups for this site.');
    w.document.write(`<title>Picture</title><body style="margin:0;background:#111;display:flex;align-items:center;justify-content:center;min-height:100vh"><img src="${el.src}" style="max-width:100%;max-height:100vh">`);
    w.document.close();
  },
  qrPrint: () => qrPrintCodes([{ type: qrMk.type, fill: qrMk.fill, words: qrWordsFor(qrMk.type) }]),
  qrPic: () => qrSavePicture(),
  qrPrintOne: el => { const c = byId(db.qrCodes, el.dataset.id); if (c) qrPrintCodes([c]); },
  qrPrintAll: () => qrPrintCodes(db.qrCodes.filter(c => QR_TYPES[c.type])),
  qrSave: async () => {
    const c = { id: uid(), type: qrMk.type, fill: qrMk.fill, words: qrWordsFor(qrMk.type), at: Date.now() };
    if (db.qrCodes.some(x => x.type === c.type && norm(x.fill) === norm(c.fill))) {
      if (!(await sure('This code is already saved', [`${esc(QR_TYPES[c.type].label)}${c.fill ? ' · ' + esc(c.fill) : ''} is in the list already. Save another one?`], 'Save another'))) return;
    } else if (!(await sure('Save this QR code?', [`${QR_TYPES[c.type].ico} <b>${esc(QR_TYPES[c.type].label)}</b>${c.fill ? ' · fills in ' + esc(c.fill) : ''}`, esc(c.words)]))) return;
    db.qrCodes.push(c); qrMk.fill = ''; qrMk.words = ''; await saveDb(); render(); toast('✓ Saved');
  },
  qrDel: async el => {
    const c = byId(db.qrCodes, el.dataset.id); if (!c) return;
    if (!(await sure('Remove this code from the list?', [`${esc(QR_TYPES[c.type]?.label || c.type)}${c.fill ? ' · ' + esc(c.fill) : ''}`, 'A printed copy keeps working. To stop every printed code, use New company code.'], 'Remove'))) return;
    db.qrCodes = db.qrCodes.filter(x => x !== c); await saveDb(); render();
  },
  qrNewKey: async () => {
    if (!(await sure('Make a new company code?', ['⚠️ <b>Every QR code already printed stops working.</b>', 'You will need to print all the codes again.'], 'Yes, new code'))) return;
    delete db.settings.qrKey; qrKey(); await saveDb(); render(); toast('✓ New company code. Print the codes again.');
  }
});

// ---------- The page staff see after scanning (no login) ----------
const RQ = { type: '', k: '', f: '', form: null, photos: {} };
function rqLocal() { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && localStorage.getItem('office-online') !== 'on'; }
async function rqCall(body) {
  if (rqLocal()) return rqLocalCall(body);
  let res;
  try {
    res = await Promise.race([
      fetch(OFFICE_ONLINE.url + '/functions/v1/' + QR_FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: OFFICE_ONLINE.key }, body: JSON.stringify(body) }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 30000))
    ]);
  } catch { return { error: '📵 No signal right now. Nothing was sent. Try again when you have signal.', offline: true }; }
  let data = {}; try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) return { error: data.error || 'The office server did not answer (' + res.status + '). Try again in a minute.' };
  return data;
}
// This computer only (testing): read / write this browser's own data
async function rqLocalCall(body) {
  const d = await loadDb();
  if (!d?.settings?.qrKey || d.settings.qrKey !== body.k) return { error: 'This QR code is no longer active. Ask the office for a new one.' };
  if (body.action === 'shop') return { board: shopBoard(d) };
  if (body.action === 'status') return { list: supStatusList(d.purchases || [], d.qrIn || [], d.staffReqs || []) };
  const form = d.qrForms?.[body.type]; if (!form) return { error: 'This request form isn’t set up yet. Ask the office.' };
  if (body.action === 'form') return { form };
  (d.qrIn ||= []).push({ id: uid(), type: body.type, name: body.name, values: body.values, at: Date.now() });
  d.savedAt = Date.now();
  const x = await idb();
  await new Promise((res, rej) => { const t = x.transaction('data', 'readwrite'); t.objectStore('data').put(d, 'db'); t.oncomplete = res; t.onerror = () => rej(t.error); });
  if (chan) chan.postMessage({ savedAt: d.savedAt });
  return { ok: true };
}
function rqBox() {
  let el = document.getElementById('reqPage');
  if (!el) { el = document.createElement('div'); el.id = 'reqPage'; document.body.appendChild(el); }
  return el;
}
async function reqPageStart() {
  document.body.classList.add('req-page');
  document.title = 'SERVPLUS request';
  const q = new URLSearchParams(location.search);
  Object.assign(RQ, { type: q.get('req') || '', k: q.get('k') || '', f: q.get('f') || '' });
  // Every equipment code (old "Equipment broken" ones too) opens the shop page with its four buttons (owner 2026-11-30)
  if (RQ.type === 'shop' || RQ.type === 'equipment') return shopPageStart();
  rqBox().innerHTML = '<div class="rq"><div class="rq-brand">SERVPLUS</div><div class="rq-msg">Opening the form…</div></div>';
  const r = await rqCall({ action: 'form', type: RQ.type, k: RQ.k });
  if (r.error) { rqBox().innerHTML = `<div class="rq"><div class="rq-brand">SERVPLUS</div><div class="rq-msg">${esc(r.error)}</div>${r.offline ? '<button class="btn pri wide" onclick="location.reload()">Try again</button>' : ''}</div>`; return; }
  RQ.form = r.form; if (RQ.type === 'supplies') rqHome(); else rqDraw();   // supplies opens on its big-button menu
}
function rqFieldHtml(f, val) {
  const v = val ?? f.value ?? '';
  const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '';
  let input;
  if (f.type === 'select') input = `<select name="${f.name}">${f.options.map(o => { const [x, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(x)}" ${String(x) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.name}"${ph}>${esc(v)}</textarea>`;
  else if (f.type === 'check') input = `<label style="display:flex;gap:8px;align-items:center;text-transform:none"><input type="checkbox" name="${f.name}" style="width:auto" ${v ? 'checked' : ''}> ${esc(f.text || '')}</label>`;
  else {
    const isNum = f.type === 'number' || f.type === 'money';
    input = `<input name="${f.name}" ${isNum ? numBoxAttrs(f.type) : `type="${f.type || 'text'}"`} value="${esc(isNum ? num(v) : v)}"${ph} ${f.list ? `list="rq_${f.name}"` : ''} autocomplete="off">${f.list ? `<datalist id="rq_${f.name}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
  }
  return `<div class="fld"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
}
// Pictures (owner 2026-11-30): one dashed "+" tile; tapping it offers 📷 Camera or 🖼 Photo library. Each picture
// fills the form's next picture box (photo, photo2, photo3), so the office gets them as normal pictures.
function rqPicsHtml(slots) {
  if (!slots.length) return '';
  return `<div class="fld"><label>${slots.length > 1 ? 'Pictures of the problem' : 'Picture'}</label>
    <div class="rq-pics" id="rqPics"></div>
    <div class="rq-pick" id="rqPick" hidden>
      <label class="btn">📷 Camera<input type="file" accept="image/*" capture="environment" hidden data-rq-pic></label>
      <label class="btn">🖼 Photo library<input type="file" accept="image/*" ${slots.length > 1 ? 'multiple' : ''} hidden data-rq-pic></label>
    </div></div>`;
}
function rqDrawPics() {
  const box = document.getElementById('rqPics'); if (!box) return;
  const max = RQ.slots.length;
  box.innerHTML = RQ.pics.map((p, i) => `<div class="rq-thumb"><img src="${p}"><button type="button" data-rq-del="${i}" aria-label="Remove picture">✕</button></div>`).join('')
    + (RQ.pics.length < max ? `<button type="button" class="rq-add" id="rqAdd"><b>+</b><span>${RQ.pics.length ? 'Add another' : 'Add picture'}</span></button>` : '');
  if (RQ.pics.length >= max) document.getElementById('rqPick').hidden = true;
}
function rqShrink(file, max = 900) {
  return new Promise(res => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(''); };
    img.src = url;
  });
}
function rqDraw() {
  const F = RQ.form;
  RQ.slots = F.fields.filter(f => f.type === 'photo').map(f => f.name); RQ.pics = [];
  const name = localStorage.getItem('office-req-name') || '';
  const rest = F.fields.filter(f => f.type !== 'photo');
  let body = '';
  for (let i = 0; i < rest.length; i++) {
    const h = f => rqFieldHtml(f, f.name === F.prefill && RQ.f ? RQ.f : null);
    if (rest[i].half && rest[i + 1]?.half) { body += `<div class="fld-2">${h(rest[i])}${h(rest[i + 1])}</div>`; i++; }
    else body += h(rest[i]);
  }
  rqBox().innerHTML = `<form class="rq" autocomplete="off">
    <div class="rq-brand">SERVPLUS</div>
    ${rqTabsHtml('new')}<h1>${F.ico} ${esc(F.title)}</h1><div class="rq-sub">Send a request to the office</div>
    <div class="fld"><label>Your name *</label><input name="__name" value="${esc(name)}" autocomplete="name" placeholder="First and last name"></div>
    ${body}${rqPicsHtml(RQ.slots)}
    <div class="rq-err" id="rqErr"></div>
    <button class="btn pri wide rq-send" type="submit">Send request</button></form>`;
  const fm = rqBox().querySelector('form');
  rqDrawPics();
  fm.addEventListener('click', e => {
    if (e.target.closest('[data-rq-home]')) { e.preventDefault(); return rqHome(); }
    if (e.target.closest('#rqAdd')) { const p = document.getElementById('rqPick'); p.hidden = !p.hidden; }
    const d = e.target.closest('[data-rq-del]'); if (d) { RQ.pics.splice(+d.dataset.rqDel, 1); rqDrawPics(); }
  });
  fm.querySelectorAll('[data-rq-pic]').forEach(inp => inp.addEventListener('change', async () => {
    const files = [...inp.files]; inp.value = '';
    for (const f of files) { if (RQ.pics.length >= RQ.slots.length) break; const d = await rqShrink(f); if (d) RQ.pics.push(d); }
    document.getElementById('rqPick').hidden = true; rqDrawPics();
  }));
  fm.addEventListener('input', e => e.target.classList?.remove('need'));
  fm.addEventListener('submit', e => { e.preventDefault(); rqSend(fm); });
}
async function rqSend(fm) {
  const F = RQ.form, err = document.getElementById('rqErr'); err.textContent = '';
  const name = fm.elements.__name.value.trim(), values = {};
  let bad = null;
  if (!name) bad = fm.elements.__name;
  F.fields.forEach(f => {
    const el = fm.elements.namedItem(f.name);
    let v = f.type === 'photo' ? (RQ.pics[RQ.slots.indexOf(f.name)] || '') : f.type === 'check' ? el.checked : el.value.trim();
    if (f.type === 'number' || f.type === 'money') v = numParse(v);
    if (f.required && v === '') { el.classList?.add('need'); bad ||= el; }
    values[f.name] = v;
  });
  if (bad) { err.textContent = 'Fill in the boxes marked *'; if (bad.type !== 'file') bad.focus(); return; }
  if (values.from && values.to && values.to < values.from) { err.textContent = 'The last day is before the first day.'; return; }
  const lines = [`<b>${esc(F.title)}</b> · from ${esc(name)}`, ...F.fields.filter(f => values[f.name] !== '' && values[f.name] !== false && f.type !== 'photo').map(f => { const x = values[f.name];
    return `${esc(f.label)}: <b>${esc(f.type === 'date' ? fmtDay(x, true) : f.type === 'money' ? money(x) : f.type === 'number' ? num(x) : x)}</b>`; })];
  if (RQ.pics.length) lines.push(`📷 With ${RQ.pics.length} picture${RQ.pics.length > 1 ? 's' : ''}`);
  if (!(await ask('Send this request?', `<ul class="ask-list">${lines.map(l => `<li>${l}</li>`).join('')}</ul>`, [{ label: 'Go back', value: false }, { label: 'Send', cls: 'pri', value: true }]))) return;
  const btn = fm.querySelector('.rq-send'); btn.disabled = true; btn.textContent = 'Sending…';
  const r = await rqCall({ action: 'send', type: RQ.type, k: RQ.k, name, values });
  if (r.error) { btn.disabled = false; btn.textContent = 'Send request'; err.textContent = r.error; return; }
  localStorage.setItem('office-req-name', name);
  rqBox().innerHTML = `<div class="rq"><div class="rq-brand">SERVPLUS</div><div class="rq-done">✓</div><h1>Sent</h1>
    <div class="rq-sub">The office has your ${esc(F.title.toLowerCase())} request.</div>
    <ul class="ask-list rq-sum">${lines.map(l => `<li>${l}</li>`).join('')}</ul>
    <button class="btn wide" id="rqAgain">Send another</button>${RQ.type === 'supplies' ? '<button class="btn wide" id="rqSeeStatus" style="margin-top:8px">🔎 Check status</button>' : ''}</div>`;
  document.getElementById('rqAgain').onclick = rqDraw;
  const ss = document.getElementById('rqSeeStatus'); if (ss) ss.onclick = rqStatus;
}


// ---------- 🛒 Supplies QR page (owner 2026-12-02: "like the equipment"): big-button menu like the shop page
//   🛒 Make a request (the same form) · 🔎 Check status (approved? ordered, tracking, arrived) · 🚚 Picked up (he went
//   and got it). No prices are shown. The list comes from office-request action "status" (this computer: supStatusList).
function rqTabsHtml() { return RQ.type === 'supplies' ? '<a href="#" class="rq-back" data-rq-home>‹ Back to the menu</a>' : ''; }
function supStatusList(pur, qin, sr) {
  const since = Date.now() - 60 * 86400000, done = p => ['received', 'declined'].includes(p.status) && !p.problem;
  const filed = new Set(sr.map(r => r.id)), waiting = qin.filter(r => r.type === 'supplies' && !filed.has(r.id)), picked = {};
  waiting.filter(r => r.values?.act === 'pickup').forEach(r => { picked[r.values.part] = r.name; });
  const list = pur.filter(p => p.item && (!done(p) || (p.receivedAt || p.decidedAt || p.at || 0) > since)).map(p => ({
    id: p.id, item: p.item, qty: p.qty || 1, by: p.by || '', at: p.at || 0, status: p.status || 'pending', store: !!p.store, machine: p.equipId ? p.equipment || 'a machine' : '',
    approvedAt: p.approvedAt || 0, askedOwnerAt: p.askedOwnerAt || 0, orderedAt: p.orderedAt || 0, eta: p.eta || '', tracking: p.tracking || '', receivedAt: p.receivedAt || 0,
    receivedBy: p.receivedBy || '', pickedUp: !!p.pickedUp, pickupSent: picked[p.id] || '', problem: p.problem || '', supplier: p.supplier || '',
    pickup: p.status === 'approved' && p.pickup ? { store: p.pickup.store || '', address: p.pickup.address || '', phone: p.pickup.phone || '', who: p.pickup.who || '', note: p.pickup.note || '' } : null }));
  return [...waiting.filter(r => r.values?.act !== 'pickup').map(r => ({ id: 'qr_' + r.id, item: r.values?.item || '', qty: r.values?.qty || 1, by: r.name, at: r.at, status: 'sent' })), ...list];
}
// Where one request is: [steps done 0–4, words, colour]
function supStep(p) {
  const d = x => x ? fmtWhen(x) : '';
  if (p.pickupSent) return [4, `Picked up by ${p.pickupSent} · sent, the office will see it`, 'grn'];
  if (p.status === 'sent') return [1, 'Sent · the office will see it soon', 'amb'];
  if (p.status === 'pending') return [1, 'Waiting for the office', 'amb'];
  if (p.status === 'owner') return [1, 'Waiting on the owner’s OK' + (p.askedOwnerAt ? ' · asked ' + d(p.askedOwnerAt) : ''), 'amb'];
  if (p.status === 'declined') return [0, 'Not approved', 'red'];
  if (p.status === 'approved' && p.pickup) return [2, 'Approved to go get it' + (p.pickup.store ? ' · ' + p.pickup.store : ''), 'pick'];
  if (p.status === 'approved') return [2, 'Approved' + (p.approvedAt ? ' ' + d(p.approvedAt) : '') + ' · not ordered yet', 'blu'];
  if (p.status === 'ordered' && p.problem) return [3, p.problem === 'damaged' ? 'Came damaged · a new one is being ordered' : 'Wrong part came · a new one is being ordered', 'red'];
  if (p.status === 'ordered') { const late = p.eta && p.eta < ymd(Date.now()); return [3, late ? `Late · was due ${fmtDay(p.eta, true)}` : p.eta ? `Ordered · coming ${fmtDay(p.eta, true)}` : 'Ordered · no delivery date yet', late ? 'red' : 'blu']; }
  if (p.status === 'received') return [4, p.pickedUp ? `Picked up ${d(p.receivedAt)}${p.receivedBy ? ' · ' + p.receivedBy : ''}` : p.store ? `Bought at the store ${d(p.receivedAt)}` : `Arrived ${d(p.receivedAt)}${p.receivedBy ? ' · ' + p.receivedBy : ''}`, 'grn'];
  return [1, p.status, 'amb'];
}
const supCanPick = p => ['approved', 'ordered'].includes(p.status) && !p.pickupSent;
let rqList = null, rqMine = localStorage.getItem('office-req-mine') !== 'all', rqPick = '';
async function rqLoad() { const r = await rqCall({ action: 'status', type: 'supplies', k: RQ.k }); if (!r.error) rqList = r.list || []; return r; }
function rqShell(inner) { rqBox().innerHTML = `<div class="rq"><div class="rq-brand">SERVPLUS</div>${inner}</div>`; rqBox().querySelector('[data-rq-home]')?.addEventListener('click', e => { e.preventDefault(); rqHome(); }); }
async function rqHome(msg) {
  const draw = () => {
    const sup = (rqList || []).filter(p => !p.machine), open = sup.filter(p => supStep(p)[0] < 4 && p.status !== 'declined').length, ready = (rqList || []).filter(supCanPick).length, go = (rqList || []).filter(p => p.pickup && supCanPick(p)).length;
    rqShell(`<h1>🛒 Supplies</h1><div class="rq-sub">Ask the office for something, see where it is, or say you picked it up.</div>
      ${msg ? `<div class="sh-ok">${msg}</div>` : ''}
      <div class="sh-big">
        <button type="button" class="sh-b" data-rq-go="new"><b>🛒 Make a request</b><span>Ask the office for supplies</span></button>
        <button type="button" class="sh-b" data-rq-go="status"><b>🔎 Check status</b><span>${rqList ? `${open} open · approved, ordered, tracking, arrived` : 'Approved? Ordered? Arrived?'}</span></button>
        <button type="button" class="sh-b pick" data-rq-go="pickup"><b>🚚 Picked up</b><span>${rqList ? (go ? `<em class="rq-goem">${go} approved to go get</em> · tap when you’ve got it` : ready ? `${ready} ready to pick up · tap when you’ve got it` : 'Nothing waiting to be picked up') : 'I went and got the part or supply'}</span></button>
      </div>`);
    rqBox().querySelectorAll('[data-rq-go]').forEach(b => b.onclick = () => { const g = b.dataset.rqGo; if (g === 'new') rqDraw(); else if (g === 'status') rqStatus(); else rqPickup(); });
  };
  draw();
  if (!rqList) { await rqLoad(); if (rqList) draw(); }
}
async function rqStatus() {
  rqShell(`${rqTabsHtml()}<div class="rq-msg">Looking up the requests…</div>`);
  const r = await rqLoad();
  if (r.error) { rqShell(`${rqTabsHtml()}<div class="rq-msg">${esc(r.error)}</div><button class="btn pri wide" id="rqRetry">Try again</button>`); document.getElementById('rqRetry').onclick = rqStatus; return; }
  rqStatusDraw(localStorage.getItem('office-req-name') || '');
}
function supCard(p, pick, inline) {   // inline = Status page: the circle opens Notes + "I picked it up" inside the card
  const [n, words, col] = supStep(p), steps = ['Asked', 'Approved', 'Ordered', 'Arrived'];
  return `<div class="rq-st rq-st-${col}${pick ? ' click' + (rqPick === p.id ? ' picked' : '') : ''}" ${pick ? `data-rq-pk="${esc(p.id)}"` : ''}><div class="rq-st-top"><b>${esc(p.item)}</b>${Number(p.qty) > 1 ? ` <span class="muted">× ${num(p.qty)}</span>` : ''}${pick ? '<i class="rq-st-tick"></i>' : ''}</div>
    <div class="rq-st-who">${p.machine ? '🔧 Part for ' + esc(p.machine) + ' · ' : ''}${esc(p.by || '—')}${p.at ? ' · asked ' + fmtWhen(p.at) : ''}${pick && p.supplier ? ' · from ' + esc(p.supplier) : ''}</div>
    ${n ? `<div class="rq-steps">${steps.map((s, i) => `<span class="${i < n ? 'on' : ''}">${s}</span>`).join('')}</div>` : ''}
    <div class="rq-st-now">${esc(words)}</div>${p.pickup ? `<button type="button" class="rq-go" data-rq-where>🚚 Approved to go get it · see where <i>›</i></button><div class="rq-where" hidden>${supWhereHtml(p.pickup)}</div>` : ''}
    ${p.tracking && p.status === 'ordered' && (!pick || inline) ? `<div class="rq-st-trk">📦 Tracking: ${typeof trackLink === 'function' ? trackLink(p.tracking) : esc(p.tracking)}</div>` : ''}
    ${inline ? `<div class="rq-pkbox" data-rq-pkbox hidden><div class="fld"><label>Notes</label><input data-rq-pknote placeholder="Optional, e.g. only got 3, left at the shop" autocomplete="off"></div>
      <div class="rq-err" data-rq-pkerr></div><button type="button" class="btn pri wide rq-send" data-rq-pkgo>✓ I picked it up</button></div>` : ''}</div>`;
}
// Send one "Picked up" (Picked up page and the Status page's circle)
async function rqSendPickup(p, name, note, go, err) {
  err.textContent = '';
  if (!name) { err.textContent = 'Type your name at the top.'; return false; }
  go.disabled = true; go.textContent = 'Sending…';
  const r = await rqCall({ action: 'send', type: 'supplies', k: RQ.k, name, values: { act: 'pickup', part: p.id, note, item: '🚚 Picked up: ' + p.item } });
  if (r.error) { go.disabled = false; go.textContent = '✓ I picked it up'; err.textContent = r.error; return false; }
  localStorage.setItem('office-req-name', name);
  p.pickupSent = name;
  return true;
}
function rqNameBox(id, label) { return `<div class="fld"><label>${label}</label><input id="${id}" value="${esc(localStorage.getItem('office-req-name') || '')}" placeholder="First and last name" autocomplete="name"></div>`; }
function rqStatusDraw(name) {
  rqPick = '';
  const me = norm(name), mineOn = rqMine && me;
  const list = rqList.filter(p => !p.machine && (!mineOn || norm(p.by) === me)).sort((a, b) => (supStep(a)[0] === 4) - (supStep(b)[0] === 4) || (b.at || 0) - (a.at || 0));
  rqShell(`${rqTabsHtml()}<h1>🔎 Request status</h1><div class="rq-sub">Supplies asked for in the last 60 days, and anything still open.</div>
    ${rqNameBox('rqStName', 'Your name')}
    <div class="rq-who"><button type="button" class="${mineOn ? 'on' : ''}" data-rq-mine="1">Just mine</button><button type="button" class="${mineOn ? '' : 'on'}" data-rq-mine="0">Everyone’s</button></div>
    ${list.map(p => supCanPick(p) ? supCard(p, true, true) : supCard(p)).join('') || `<div class="rq-msg">${mineOn ? 'No requests under that name yet.' : 'No supply requests right now.'}</div>`}
    <button class="btn wide" id="rqRefresh" style="margin-top:10px">↻ Check again</button>`);
  const nm = document.getElementById('rqStName');
  nm.addEventListener('change', () => { localStorage.setItem('office-req-name', nm.value.trim()); rqStatusDraw(nm.value.trim()); });
  rqBox().querySelectorAll('[data-rq-mine]').forEach(b => b.onclick = () => { rqMine = b.dataset.rqMine === '1'; localStorage.setItem('office-req-mine', rqMine ? 'mine' : 'all'); rqStatusDraw(nm.value.trim()); });
  rqWireWhere();
  // The empty circle: tap the card = it fills in and Notes + "I picked it up" open inside it (tap again = closed)
  rqBox().querySelectorAll('[data-rq-pk]').forEach(c => {
    const box = c.querySelector('[data-rq-pkbox]');
    box.addEventListener('click', e => e.stopPropagation());
    c.onclick = e => {
      if (e.target.closest('a')) return;
      const on = rqPick !== c.dataset.rqPk; rqPick = on ? c.dataset.rqPk : '';
      rqBox().querySelectorAll('[data-rq-pk]').forEach(x => { const me = on && x === c; x.classList.toggle('picked', me); x.querySelector('[data-rq-pkbox]').hidden = !me; });
    };
    box.querySelector('[data-rq-pkgo]').onclick = async () => {
      const p = rqList.find(x => x.id === c.dataset.rqPk), go = box.querySelector('[data-rq-pkgo]'), err = box.querySelector('[data-rq-pkerr]');
      if (!p) return;
      if (!nm.value.trim()) { err.textContent = 'Type your name at the top.'; return nm.focus(); }
      if (await rqSendPickup(p, nm.value.trim(), box.querySelector('[data-rq-pknote]').value.trim(), go, err)) rqHome(`✓ ${esc(p.item)} marked picked up. The office will see it.`);
    };
  });
  document.getElementById('rqRefresh').onclick = rqStatus;
}
// 🚚 Picked up: pick what you got (approved / ordered supplies AND machine parts), your name, Send. No "are you sure?":
// tapping the card + "I picked it up" is the check (one window per action).
async function rqPickup() {
  rqPick = '';
  rqShell(`${rqTabsHtml()}<div class="rq-msg">Looking up what’s waiting…</div>`);
  const r = await rqLoad();
  if (r.error) { rqShell(`${rqTabsHtml()}<div class="rq-msg">${esc(r.error)}</div><button class="btn pri wide" id="rqRetry">Try again</button>`); document.getElementById('rqRetry').onclick = rqPickup; return; }
  rqPickupDraw();
}
function rqPickupDraw() {
  const list = rqList.filter(supCanPick).sort((a, b) => !!b.pickup - !!a.pickup || (a.status === 'ordered') - (b.status === 'ordered') || (a.at || 0) - (b.at || 0));   // approved to go get first
  rqShell(`${rqTabsHtml()}<h1>🚚 Picked up</h1><div class="rq-sub">Tap what you went and got, then press “I picked it up”.</div>
    ${rqNameBox('rqPkName', 'Your name *')}
    ${list.map(p => supCard(p, true)).join('') || '<div class="rq-msg">Nothing is waiting to be picked up. Only approved or ordered requests show here.</div>'}
    ${list.length ? `<div class="fld"><label>Notes</label><input id="rqPkNote" placeholder="Optional, e.g. only got 3, left at the shop" autocomplete="off"></div>
    <div class="rq-err" id="rqErr"></div><button class="btn pri wide rq-send" id="rqPkGo">✓ I picked it up</button>` : ''}`);
  rqWireWhere();
  rqBox().querySelectorAll('[data-rq-pk]').forEach(c => c.onclick = () => { rqPick = c.dataset.rqPk; rqBox().querySelectorAll('[data-rq-pk]').forEach(x => x.classList.toggle('picked', x === c)); });
  const go = document.getElementById('rqPkGo'); if (!go) return;
  go.onclick = async () => {
    const err = document.getElementById('rqErr'), name = document.getElementById('rqPkName').value.trim(), note = document.getElementById('rqPkNote').value.trim();
    err.textContent = '';
    if (!name) { err.textContent = 'Type your name.'; return document.getElementById('rqPkName').focus(); }
    const p = rqList.find(x => x.id === rqPick); if (!p) { err.textContent = 'Tap what you picked up first.'; return; }
    if (!await rqSendPickup(p, name, note, go, err)) return;
    rqHome(`✓ ${esc(p.item)} marked picked up. The office will see it.`);
  };
}
// Office side: a "Picked up" from the QR page = that request is done (received, picked up by them)
function qrPickupFile(r) {
  if (db.staffReqs.some(x => x.id === r.id)) return;
  const v = r.values || {}, at = r.at || Date.now(), p = byId(db.purchases, v.part);
  if (p && p.status !== 'received') {
    if (p.problem) { (p.problems ||= []).push({ problem: p.problem, note: p.problemNote || '', by: p.problemBy || '', at: p.problemAt || 0 }); delete p.problem; delete p.problemNote; }
    Object.assign(p, { status: 'received', receivedAt: at, receivedBy: r.name, pickedUp: true, pickupNote: v.note || '', orderedAt: p.orderedAt || at });
  }
  db.staffReqs.push({ id: r.id, type: 'supplies', name: r.name, at, values: { item: '🚚 Picked up: ' + (p?.item || 'a request'), note: v.note || '' }, recId: p?.id || '' });
}
// 🚚 Where to go get it (the office's "Approved for pick up"): place, address (map), number, who, note
function supWhereHtml(k) {
  return `<div class="rq-where-in"><b>${esc(k.store || 'Pick-up place')}</b>
    ${k.address ? `<a class="rq-where-a" href="${esc(mapHref(k.address))}" target="_blank" rel="noopener">📍 ${esc(k.address)} · Directions ›</a>` : '<div class="muted small">No address yet. Ask the office.</div>'}
    ${k.phone ? `<a class="rq-where-a" href="tel:${esc(String(k.phone).replace(/[^\d+]/g, ''))}">📞 ${esc(typeof ctPhoneFmt === 'function' ? ctPhoneFmt(k.phone) : k.phone)}</a>` : ''}
    ${k.who ? `<div>👷 ${esc(k.who)} goes</div>` : ''}${k.note ? `<div class="rq-where-note">📝 ${esc(k.note)}</div>` : ''}</div>`;
}
function rqWireWhere() {
  rqBox().querySelectorAll('[data-rq-where]').forEach(b => b.onclick = e => { e.stopPropagation(); const w = b.nextElementSibling; w.hidden = !w.hidden; b.classList.toggle('open', !w.hidden); });
}
