/* 📂 Every request has its own FILE (owner 2026-12-03, picked Option 1 = laid out like the Dehu #14 machine file).
   A truck has its whole truck file (fleet.js); each open request, each scheduled service (Next service due) and each piece
   of work done (Work done) now ALSO opens as its own file, connected to the truck file: "🚚 Truck N file ›" in the header,
   and every save redraws both (nothing is copied; the file reads the same request / service / work the truck file shows).
   Left = what it is, its status, facts, the buttons (👤 Send to owner, 💲 Quotes, 🔧 At mechanic, ✓ Done, ✏️ Edit), the steps.
   Right = the request, quotes, at the mechanic, notes, what the owner said, past times that service was done.
   Side = our mechanics (Contacts).
   👤 Send to owner is on EVERY request (owner: "in any request there should be a send to owner button"): truck requests,
   scheduled services, broken machines (machine file), time off. The approval keeps fileOf ('tr:<id>', 'rk:<truck>|<key>',
   'eq:<id>', 'to:<id>') so the owner's approval file has "📂 Open the request" and the owner's answer is written in the
   request's notes. Supplies already had it (purchase file). */

const TFR = new Set();   // open request files
function tfrWho() { return (typeof CL !== 'undefined' && CL.name) || 'Office Manager'; }
function tfrResolve(f) {
  if (f.mode === 'req') {
    const r = byId(db.truckReqs, f.id); if (!r) return null;
    const t = tfGet(tfKeyOf(r.truck));
    if (!(r.status === 'done' && !r.joinedTo)) return t && { mode: 'req', r, t, J: tfJobReq(r), fid: 'tr:' + r.id };
    f.mode = 'work'; f.key = 'r:' + r.id; f.tk = t?.key;
  }
  const t = tfGet(f.tk) || (f.key?.startsWith('r:') && (() => { const r = byId(db.truckReqs, f.key.slice(2)); return r && tfGet(tfKeyOf(r.truck)); })());
  if (!t) return null;
  f.tk = t.key;
  if (f.mode === 'due') {
    const d = tfDue(t).find(x => x.key === f.key);
    if (d && (d.req || d.s).round?.status !== 'done') return { mode: 'due', t, d, J: tfJobRound(t, d), fid: 'rk:' + t.key + '|' + d.key };
    // finished (✓ Done): show the work it became, else the last time it was done
    const nw = (t.real?.service || []).find(s => s.roundOf === f.key);
    f.mode = 'work'; if (nw) f.key = 's:' + nw.id;
  }
  const w = tfWork(t).find(x => x.key === f.key); if (!w) return null;
  return { mode: 'work', t, w, fid: 'w:' + t.key + '|' + w.key };
}
function tfrTitle(x) { return x.mode === 'req' ? tfFirst(x.r.request) || 'Request' : x.mode === 'due' ? x.d.svc : x.w.what; }
// Notes live on the request / scheduled service / work entry itself
function tfrNotesObj(x) { return x.mode === 'req' ? x.r : x.mode === 'due' ? x.J.obj : (x.w.req || x.w.s); }
function tfrNotes(x) {
  const own = tfrNotesObj(x).notes || [];
  let before = [];
  if (x.mode === 'work' && x.w.s?.roundOf) {          // a finished scheduled service: the notes written while it was scheduled
    const src = x.w.s.roundOf.startsWith('r:') ? byId(db.truckReqs, x.w.s.roundOf.slice(2)) : (x.t.real?.service || []).find(s => 's:' + s.id === x.w.s.roundOf);
    before = src?.round?.notes || [];
  }
  if (x.mode === 'work' && x.w.req) before = [];
  return [...before, ...own].sort((a, b) => b.at - a.at);
}
// Approvals tied to this file (sent by hand, or the quotes' own "waiting for approval")
function tfrApprovals(x) {
  return (db.approvals || []).filter(a => a.fileOf === x.fid || (x.J && a.id === x.J.apId)
    || (x.mode === 'req' && a.truckReqId === x.r.id) || (x.mode === 'due' && a.roundKey === x.d.key));
}
const AP_OPEN = ['pending', 'more', 'later'];

function tfrHtml(x) {
  const { mode, t } = x, card = (ico, title, btn, body) => `<div class="eqf-card"><div class="eqf-h"><span>${ico} ${title}</span>${btn || ''}</div>${body}</div>`;
  const o = x.J?.obj || {}, qs = tfQuotes(o.quote).filter(q => q.amt !== '' && q.amt != null), low = qs.length ? Math.min(...qs.map(q => q.amt)) : '';
  const rep = x.J ? x.J.repair() : false, aps = tfrApprovals(x), apOpen = aps.filter(a => AP_OPEN.includes(a.status));
  let st, facts, acts, steps, top;
  const miles = v => v !== '' && v != null ? num(v) + ' mi' : '—';
  if (mode === 'req') {
    const r = x.r, days = Math.floor((Date.now() - r.at) / 864e5);
    st = r.joinedTo ? ['ok', '🔗 Joined', 'into a scheduled service'] : rep ? ['wait', '🔧 At the mechanic', esc(r.mech?.shop || '')] : ['bad', 'Open', days < 1 ? 'Asked today' : `${days} day${days === 1 ? '' : 's'} open`];
    facts = [['📅', 'Asked', fmtWhen(r.at) + (r.who ? ' · ' + esc(r.who) : '')], ['⏱', 'Mileage', miles(tfNum(r.mileage))], ['💲', 'Lowest quote', low !== '' ? money(low) : '—'], ['🔧', 'Shop', esc(r.mech?.shop || '—')]];
    top = `${r.request ? `<p class="tfr-req">${esc(String(r.request).trim())}</p>` : ''}${trPicsHtml(r)}
      ${r.viaQr ? '<div class="muted small">📱 Sent by QR code</div>' : ''}
      ${r.comeback ? `<div class="tf-comeback">⚠ Came back broken${r.comebackShop ? ` · last fixed by <b>${esc(r.comebackShop)}</b>${tfShopTel(r.comebackShop)}` : ''} <a class="tf-lastdone" data-tfr="work" data-k="${esc(r.comeback)}">see that work</a></div>` : ''}
      ${!r.joinedTo ? (() => { const m = tfJoinMatch(t, r); return m ? `<div class="tf-join">📅 <b>${esc(m.svc)}</b> is already scheduled (next ${esc(m.nextText)})<button class="btn sm" data-tfr="join" data-rk="${esc(m.key)}">🔗 Join it</button></div>` : ''; })() : `<div class="tf-join">🔗 Joined into a scheduled service <button class="btn sm" data-tfr="due" data-k="${esc(r.joinedTo)}">📂 Open it</button></div>`}`;
  } else if (mode === 'due') {
    const d = x.d;
    st = rep ? ['wait', '🔧 At the mechanic', esc(o.mech?.shop || '')] : d.over ? ['bad', 'Overdue', 'Was due ' + esc(d.nextText)] : d.soon ? ['wait', '📅 Due soon', 'Next ' + esc(d.nextText)] : ['ok', '📅 Scheduled', 'Next ' + esc(d.nextText)];
    facts = [['📅', 'Next due', esc(d.nextText)], ['✅', 'Last done', fmtDay(d.day, true) + (d.miles !== '' ? ' · ' + num(d.miles) + ' mi' : '')], ['💲', 'Paid last time', d.cost !== '' && d.cost != null ? money(d.cost) : '—'], ['🔧', 'Last shop', esc(d.by || '—')]];
    top = `<div>🔁 <b>${esc(d.svc)}</b> comes around again. This file is the NEXT one, due <b>${esc(d.nextText)}</b>.</div>
      ${(o.joined || []).map(j => `<div class="tf-kv2 tf-joined">🙋 ${esc(j.who || '—')} asked: ${esc(String(j.request || '').trim())}</div>`).join('')}
      <div style="margin-top:6px"><a class="tf-lastdone" data-tfr="work" data-k="${esc(d.key)}">See the last time it was done ›</a></div>`;
  } else {
    const w = x.w;
    st = ['ok', '✓ Done', fmtDay(w.day, true)];
    facts = [['📅', 'Done', fmtDay(w.day, true)], ['⏱', 'Mileage', miles(w.miles)], ['💲', 'We paid', w.cost !== '' && w.cost != null ? money(w.cost) : '—'], ['🔧', 'Who did it', esc(w.by || '—')]];
  }
  if (mode === 'work') {
    acts = `<button class="btn red" data-tfr="broken">⚠ Still broken</button><button class="btn" data-tfr="wedit">✏️ Edit</button>${x.w.req ? '<button class="btn" data-tfr="reopen">↩ Open again</button>' : ''}`;
  } else if (mode === 'req' && x.r.joinedTo) {
    acts = `<button class="btn" data-tfr="edit">✏️ Edit</button>`;
  } else {
    acts = `<button class="btn tfr-own" data-tfr="owner">👤 Send to owner</button>
      <button class="btn${tfQuotes(o.quote).length ? ' on' : ''}" data-tfr="quote">💲 Quotes${tfQuotes(o.quote).length ? ` (${tfQuotes(o.quote).length})` : ''}</button>
      <button class="btn${rep ? ' on' : ''}" data-tfr="mech">🔧 At mechanic</button>
      <button class="btn ok" data-tfr="done">✓ Done</button>
      <button class="btn" data-tfr="${mode === 'due' ? 'redit' : 'edit'}">${mode === 'due' ? '✏️ Change due date' : '✏️ Edit'}</button>`;
  }
  // The steps: asked → quotes → at the mechanic → done
  {
    const finished = mode === 'work' || (mode === 'req' && !!x.r.joinedTo);
    const src = mode === 'work' ? (x.w.req || x.w.s) : null, wq = src ? (x.w.req ? src.quote : src.paidQuote) : o.quote, wm = src ? src.mech : o.mech;
    const ap = wq && (TF_APPROVAL.find(a => a[0] === wq.approval) || [])[1];
    const list = [
      { t: mode === 'due' ? 'Scheduled' : 'Asked for', s: mode === 'due' ? 'Next ' + x.d.nextText : mode === 'req' ? `${x.r.who ? x.r.who + ' · ' : ''}${fmtWhen(x.r.at)}` : x.w.req ? `${x.w.req.who ? x.w.req.who + ' · ' : ''}${fmtWhen(x.w.req.at)}` : 'Logged by hand', done: true },
      { t: 'Quotes', s: tfQuotes(wq).length ? tfQuotes(wq).map(q => `${q.shop || 'Shop'} ${q.amt !== '' && q.amt != null ? money(q.amt) : '?'}`).join(' · ') + (ap ? ' · ' + ap : '') + (apOpen.length ? ' · ' + ownerStatus(apOpen[0])[1] : '') : apOpen.length ? ownerStatus(apOpen[0])[1] + (apOpen[0].status === 'more' && apOpen[0].moreWhat ? ': ' + apOpen[0].moreWhat : '') : finished ? 'No quotes written down' : 'Get prices from the shops (skip it if not needed)', done: finished || !!qs.length || rep, warn: !finished && wq?.approval === 'waiting' },
      { t: 'At the mechanic', s: wm?.shop ? wm.shop + (wm.dropOff ? ' · dropped off ' + fmtDay(wm.dropOff) : '') : finished ? 'Not written down' : 'Who is fixing it, drop-off and ready dates', done: finished || rep },
      { t: 'Done · back in service', s: mode === 'work' ? fmtDay(x.w.day, true) + (x.w.by ? ' · ' + x.w.by : '') : 'What was done, what we paid, when the next one is due', done: finished }
    ];
    const cur = list.findIndex(s => !s.done);
    if (cur >= 0) list[cur].cur = true;
    steps = eqTimelineHtml ? `<div class="eqt">${list.map((s, i) => `<div class="eqt-step ${s.done ? 'done' : s.cur ? 'cur' : ''}${s.cur && s.warn ? ' warn' : ''}"><div class="eqt-dot">${s.done ? '✓' : i + 1}</div>
      <div class="eqt-txt"><div class="eqt-t">${i + 1}. ${esc(s.t)}${s.cur ? ' <span class="eqt-now">Current step</span>' : ''}</div><div class="eqt-s">${esc(s.s)}</div></div></div>`).join('')}</div>` : '';
  }
  const pics = mode === 'req' ? [x.r.photo] : [];
  let left = `<div class="eqf-card eqf-top">
      <div class="eqf-head">${pics[0] ? `<img class="eqf-pic" ${picAttr(pics[0])}>` : `<div class="eqf-pic eqf-ico">${mode === 'due' ? '📅' : mode === 'work' ? '✅' : '🔧'}</div>`}
        <div class="eqf-id"><div class="eqf-name">${esc(tfrTitle(x))}</div><div class="eqf-kind">Truck ${esc(trKey(t.num))}${tfName(t) ? ' · ' + esc(tfName(t)) : ''}</div>
          <div class="eqf-kind">${mode === 'req' ? 'Request' : mode === 'due' ? 'Scheduled service' : 'Work done'}</div></div>
        <div class="eqf-status ${st[0]}"><b>${st[1]}</b><span>${st[2]}</span></div></div>
      <div class="eqf-facts">${facts.map(([i, l, v]) => `<div><span>${i} ${l}</span><b>${v}</b></div>`).join('')}</div>
      ${ownerBannerHtml(aps)}
      <div class="eqf-acts">${acts}</div></div>
    ${card('🛠', 'Steps', '', steps)}`;
  const ini = s => esc(String(s || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
  const notes = tfrNotes(x);
  let right = '';
  if (mode === 'work') right += card('✅', 'What was done', '', tfWorkViewHtml(x.w));
  else {
    // "The request" only when it says more than the title (pictures, came back broken, a scheduled service to join…; owner 2026-12-03)
    const extra = top.replace(/<p class="tfr-req">[^<]*<\/p>/, ''), plain = !extra.replace(/<[^>]*>/g, '').trim() && !/<img/.test(extra);
    const sameT = !x.r?.request || norm(x.r.request) === norm(tfrTitle(x));
    if (!(mode === 'req' && plain && sameT)) right += card(mode === 'req' ? '📝' : '🔁', mode === 'req' ? 'The request' : 'The service', '', top);
    // Quotes and At the mechanic sit on the left, under the Steps (owner 2026-12-03)
    let lr = '';
    lr += card('💲', 'Quotes', `<button class="btn sm" data-tfr="quote">${tfQuotes(o.quote).length ? '✏️ Change' : '+ Add quotes'}</button>`, tfQuoteHtml(o.quote, x.J.apId, x.J.soon) || '<div class="eqf-empty">No quotes yet.</div>');
    lr += card('🔧', 'At the mechanic', `<button class="btn sm" data-tfr="mech">${rep ? '✏️ Change' : '+ At mechanic'}</button>`, rep && o.mech ? tfMechHtml(o.mech) : '<div class="eqf-empty">Not at the mechanic.</div>');
    left += lr;
  }
  right += card('💬', 'Notes', '<button class="btn sm" data-tfr="note">+ Add note</button>', notes.map(n => `<div class="eqf-note"><div class="eqf-av">${ini(n.by)}</div><div><div class="eqf-note-h"><b>${esc(n.by || '—')}</b> <span>${n.at ? fmtWhen(n.at) : ''}</span></div><div style="white-space:pre-wrap">${esc(n.text)}</div></div></div>`).join('') || '<div class="eqf-empty">No notes yet.</div>');
  right = ownerBoxHtml(aps) + right;   // what the owner said goes FIRST (owner 2026-12-03: "they should be able to see it on the request")
  // Past times: the same service, else everything done to this truck
  const svc = mode === 'due' ? x.d.svc : mode === 'work' ? x.w.svc : (x.r.svc || '');
  const here = mode === 'work' ? x.w.key : '';
  let past = tfWork(t).filter(w => w.key !== here);
  const same = svc ? past.filter(w => norm(w.svc) === norm(svc)) : [];
  if (same.length) past = same;
  right += card('🕘', same.length ? 'Past ' + esc(svc.toLowerCase()) + 's' : 'Earlier work on Truck ' + esc(trKey(t.num)), '', past.slice(0, 8).map(w => `<div class="eqf-hist click" data-tfr="work" data-k="${esc(w.key)}">
      <div class="eqf-hist-h"><b>${fmtDay(w.day, true)} · ${esc(w.what)}</b><span>${[w.miles !== '' ? num(w.miles) + ' mi' : '', w.cost !== '' && w.cost != null ? money(w.cost) : ''].filter(Boolean).join(' · ')}</span></div>
      ${w.by ? `<div class="small muted">🔧 ${esc(w.by)}</div>` : ''}</div>`).join('') + (past.length > 8 ? `<div class="small muted">…and ${past.length - 8} more in the truck file</div>` : '') || '<div class="eqf-empty">Nothing done before.</div>');
  return `<div class="eqf"><div class="eqf-col">${left}</div><div class="eqf-col">${right}</div></div>`;
}

function tfrOpen(f) {
  const x0 = tfrResolve(f); if (!x0) return toast('That request is gone');
  TF.key = x0.t.key;
  const head = () => { const x = tfrResolve(f); return x ? `${x.mode === 'due' ? '📅' : x.mode === 'work' ? '✅' : '🔧'} ${tfrTitle(x)} · Truck ${trKey(x.t.num)}` : 'Request'; };
  const w = eqWin(head(), () => { const x = tfrResolve(f); return x ? tfrHtml(x) : '<div class="empty">This request was deleted.</div>'; }, 'eq-win-file tfr-win', ctSidePanel('mechanics', { title: 'Our mechanics' }));
  w.f = f;
  // 🚚 Truck N file › in the header (connected: the truck file and this one show the same things)
  const h = w.bg.querySelector('.modal-head'), x = h.querySelectorAll('[data-x]');
  const tb = document.createElement('button'); tb.className = 'btn sm tfr-truck'; tb.dataset.tfr = 'truck'; tb.textContent = `🚚 Truck ${trKey(x0.t.num)} file ›`;
  h.insertBefore(tb, x[x.length - 1]);
  const _redraw = w.redraw;
  w.redraw = () => { const y = tfrResolve(f); if (y) { tb.textContent = `🚚 Truck ${trKey(y.t.num)} file ›`; const h3 = h.querySelector('h3'); if (h3) h3.textContent = head(); } _redraw(); };
  TFR.add(w);
  w.bg.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-tfr]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const x = tfrResolve(f); if (!x) return;
    TF.key = x.t.key;                         // the truck file's helpers read the truck from here
    const k = b.dataset.tfr;
    if (k === 'truck') { const tf = document.getElementById('tfFile'); if (tf && TF.key === x.t.key) return w.close(); return tfOpen(x.t.key); }
    if (k === 'work') return tfrOpen({ mode: 'work', key: b.dataset.k, tk: x.t.key });
    if (k === 'due') return tfrOpen({ mode: 'due', key: b.dataset.k, tk: x.t.key });
    if (k === 'ap') return apFileOpen(b.dataset.id);
    if (k === 'owner') return tfrOwner(x);
    if (k === 'note') return tfrNote(x);
    if (k === 'quote') return tfQuote(x.J);
    if (k === 'mech') return tfMech(x.J);
    if (k === 'done') return x.mode === 'due' ? tfRoundDone(x.J) : tfReqDone(x.r.id);
    if (k === 'redit') return tfRoundEdit(x.J);
    if (k === 'edit') return tfrReqEdit(x.r, w);
    if (k === 'join') return tfJoin(x.r, tfFindRound(b.dataset.rk));
    if (k === 'broken') return tfStillBroken(x.t, x.w);
    if (k === 'wedit') return tfrWorkEdit(x, w);
    if (k === 'reopen') {
      const r = x.w.req;
      if (!(await sure('Open this request again?', [esc(qrSummary('truck', r)), 'It leaves the work done (and its next service)'], 'Yes'))) return;
      r.status = 'open'; ['doneAt', 'doneNote', 'svc', 'nextDate', 'nextMiles'].forEach(q => delete r[q]);
      f.mode = 'req'; f.id = r.id; await saveDb(); render(); tfDraw();
    }
  });
  return w;
}
function tfrRedrawAll() { TFR.forEach(w => w.bg.isConnected ? w.redraw() : TFR.delete(w)); }
// Every save in the truck file already calls tfDraw(): the open request files follow along
const _tfrDraw = tfDraw;
tfDraw = function () { _tfrDraw(); tfrRedrawAll(); };

async function tfrReqEdit(r, w) {
  const v = await form('Truck request', truckFields(), r, { onDelete: async () => { if (await sure('Delete this truck request?', [esc(qrSummary('truck', r))], 'Delete')) { db.truckReqs = db.truckReqs.filter(x => x !== r); tfApSync(r); await saveDb(); render(); tfDraw(); w.close(); return true; } } });
  if (!v) return;
  if (!(await sure('Save these changes?', [esc(qrSummary('truck', v))]))) return;
  Object.assign(r, v); TF.key = tfKeyOf(r.truck); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
async function tfrWorkEdit(x, win) {
  const { t, w } = x;
  if (w.s) {
    const s = w.s;
    const v = await form('Work done · ' + fmtDay(s.date, true), tfWorkFields(true), s, { check: tfWorkCheck, onDelete: async () => { if (await sure('Delete this from the work done?', [esc(s.what)], 'Delete')) { t.real.service = t.real.service.filter(y => y !== s); await saveDb(); render(); tfDraw(); win.close(); return true; } } });
    if (!v) return;
    if (!(await sure('Save these changes?', [fmtDay(v.date, true), ...tfWorkLines(v)]))) return;
    Object.assign(s, v); tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Saved');
    return;
  }
  const r = w.req;
  const v = await form('Work done · ' + tfFirst(r.request), tfWorkFields(false), { what: r.doneNote || tfFirst(r.request), miles: r.mileage, cost: r.cost ?? '', by: r.doneBy || r.mech?.shop || '', svc: r.svc || '', nextDate: r.nextDate || '', nextMiles: r.nextMiles ?? '' }, { check: tfWorkCheck });
  if (!v) return;
  if (!(await sure('Save these changes?', tfWorkLines(v)))) return;
  Object.assign(r, { doneNote: v.what, cost: v.cost, doneBy: v.by, svc: v.svc, nextDate: v.nextDate, nextMiles: v.nextMiles }); if (v.miles !== '') r.mileage = v.miles;
  tfAddSvcName(v); await saveDb(); render(); tfDraw(); toast('✓ Saved');
}
async function tfrNote(x) {
  const v = await form('Add a note · ' + tfrTitle(x), [{ name: 'text', label: 'Note', type: 'textarea', required: true }, { name: 'by', label: 'From', list: ['Office Manager', 'Owner', 'Shop'] }], { by: tfrWho() }, { saveLabel: 'Add note' });
  if (!v) return;
  (tfrNotesObj(x).notes ||= []).push({ at: Date.now(), by: v.by, text: v.text });
  await saveDb(); render(); tfDraw(); toast('✓ Note added');
}
async function tfrOwner(x) {
  const J = x.J, qs = tfQuotes(J.obj.quote).filter(q => q.amt !== '' && q.amt != null);
  const detail = [x.mode === 'req' ? String(x.r.request || '').trim() : `Next ${x.d.nextText}`, qs.map(q => `${q.shop || 'Shop'} ${money(q.amt)}`).join(' · ')].filter(Boolean).join('\n');
  return ownerAsk({ title: J.apTitle, kind: J.apKind, amount: qs.length ? Math.min(...qs.map(q => q.amt)) : '', supplier: J.obj.mech?.shop || '', detail }, x.fid, tfrNotesObj(x), J.top);
}

// ---------- 👤 Send to owner, for any request ----------
// ONE window (its button sends). Already waiting on the owner = says so first (open it, or send another).
async function ownerAsk(pre, fileOf, notesOn, top = '') {
  const waiting = (db.approvals || []).filter(a => a.fileOf === fileOf && AP_OPEN.includes(a.status));
  if (waiting.length) {
    const a = await ask('Already with the owner', `<p>${waiting.map(a => `<b>${esc(a.title)}</b>${a.amount ? ' · ' + money(a.amount) : ''} · sent ${fmtWhen(a.askedAt)}`).join('<br>')}</p>`,
      [{ label: 'Go back', value: null }, { label: '📂 Open it', value: 'open' }, { label: '👤 Send another', cls: 'pri', value: 'new' }]);
    if (a === 'open') return apFileOpen(waiting[0].id);
    if (a !== 'new') return;
  }
  const v = await form('👤 Send to the owner', apFields(pre), pre, { saveLabel: 'Send to owner', top });
  if (!v) return;
  db.approvals.push({ id: uid(), ...v, purchaseId: '', billId: '', fileOf, status: 'pending', askedAt: Date.now() });
  if (notesOn) (notesOn.notes ||= []).push({ at: Date.now(), by: tfrWho(), text: `👤 Sent to the owner: ${v.title}${v.amount ? ' · ' + money(v.amount) : ''}` });
  await saveDb(); render(); if (typeof tfDraw === 'function') tfDraw(); if (typeof eqRedrawAll === 'function') eqRedrawAll(); toast('✓ Sent to the owner');
}
// Where an approval's request lives, so the owner's file can open it
function fileOfOpen(fo) {
  const [k, rest] = [fo.slice(0, fo.indexOf(':')), fo.slice(fo.indexOf(':') + 1)];
  if (k === 'tr') return tfrOpen({ mode: 'req', id: rest });
  if (k === 'rk' || k === 'w') { const [tk, key] = rest.split('|'); return tfrOpen({ mode: k === 'rk' ? 'due' : 'work', key, tk }); }
  if (k === 'eq') return eqOpen(rest);
  if (k === 'to') return toView(rest);
}
function fileOfOf(a) { return a.fileOf || (a.truckReqId ? 'tr:' + a.truckReqId : a.roundKey ? (() => { const J = tfFindRound(a.roundKey); return J ? 'rk:' + J.t.key + '|' + a.roundKey : ''; })() : ''); }
function fileOfNotes(fo) {
  const [k, rest] = [fo.slice(0, fo.indexOf(':')), fo.slice(fo.indexOf(':') + 1)];
  if (k === 'tr') return byId(db.truckReqs, rest);
  if (k === 'rk') { const [tk, key] = rest.split('|'); const t = tfGet(tk), d = t && tfDue(t).find(z => z.key === key); return d ? (d.req || d.s).round : null; }
  if (k === 'eq') return byId(db.equipment, rest);
  if (k === 'to') return byId(db.timeOff, rest);
  return null;
}
// The owner's answer goes in the request's notes
const _frAnswer = apAnswer;
apAnswer = async function (a, how, opt) {
  await _frAnswer(a, how, opt);
  if (a.status !== how || !a.fileOf) return;
  const on = fileOfNotes(a.fileOf);
  if (on) { (on.notes ||= []).push({ at: Date.now(), by: 'Owner', text: (how === 'approved' ? '✓ Owner approved: ' : '✗ Owner declined: ') + a.title + (a.declineWhy ? ' · ' + a.declineWhy : '') }); await saveDb(); tfDraw(); eqRedrawAll(); }
};
// "📂 Open the request" in the owner's approval file
const _frApFile = apFileHtml;
apFileHtml = function (a) {
  const html = _frApFile(a), fo = fileOfOf(a);
  if (!fo) return html;
  return html.replace('<div class="eqf-acts">', `<div style="margin-top:10px"><button class="btn sm" data-action="fileOfGo" data-k="${esc(fo)}">📂 Open the request</button></div><div class="eqf-acts">`);
};

// ---------- 👤 What the owner said, shown ON the request (owner 2026-12-03: "if I get a request then respond to it they
// should be able to see it on the request"). Read live from the approval (one source of truth): its status, what more
// action is needed + the look-again day, why it was declined, the owner's notes and the approval's history. ----------
function ownerStatus(a) {
  return { pending: ['amb', '⏳ Waiting on the owner'], more: ['amb', '🕒 More action needed'], later: ['amb', '🕒 Pay later'], approved: ['grn', '✓ Approved by the owner'], declined: ['red', '✗ Declined by the owner'] }[a.status] || ['gry', a.status];
}
function ownerSaid(a) {
  if (a.status === 'more') return (a.moreWhat ? esc(a.moreWhat) : 'More action needed') + (a.moreDate ? ` · look again ${apMD(a.moreDate)}` : '');
  if (a.status === 'later') return 'Pay later' + (a.laterDate ? ' · on ' + apMD(a.laterDate) : '');
  if (a.status === 'declined') return a.declineWhy ? 'Why: ' + esc(a.declineWhy) : '';
  if (a.status === 'approved') return a.answeredAt ? 'Approved ' + apMD(a.answeredAt) : '';
  if (a.status === 'pending' && a.backAt) return '↩ Back on pending' + (a.backFrom ? ' · was: ' + esc(a.backFrom) : '');
  return '';
}
function ownerSorted(aps) { return aps.slice().sort((a, b) => (AP_OPEN.includes(b.status) - AP_OPEN.includes(a.status)) || (b.askedAt || 0) - (a.askedAt || 0)); }
// The line at the top of the file, under the facts
function ownerBannerHtml(aps) {
  const a = ownerSorted(aps)[0]; if (!a) return '';
  const [cls, label] = ownerStatus(a), said = ownerSaid(a);
  return `<div class="ow-banner ${cls}" data-owner-ap="${a.id}" title="Open the owner’s approval"><b>👤 ${label}</b>${said ? `<span>${said}</span>` : ''}<small>${esc(a.title)}${a.amount ? ' · ' + money(a.amount) : ''} ›</small></div>`;
}
// The card: every time it was sent to the owner, what they said, their notes and the history
function ownerBoxHtml(aps) {
  if (!aps.length) return '';
  const rows = ownerSorted(aps).map(a => {
    const [cls, label] = ownerStatus(a), said = ownerSaid(a);
    const hist = [{ at: a.askedAt, text: '📨 Sent to the owner' }, ...(a.log || []), ...(a.notes || []).map(n => ({ at: n.at, text: `💬 ${n.by ? n.by + ': ' : ''}${n.text}` }))].filter(x => x.at).sort((x, y) => y.at - x.at);
    return `<div class="ow-item">
      <div class="ow-top"><b>${esc(a.title)}</b>${a.amount ? ` <span class="muted">· ${money(a.amount)}</span>` : ''}<span class="pill ${cls}">${label}</span></div>
      ${said ? `<div class="ow-said ${cls}">${said}</div>` : ''}
      <div class="ow-hist">${hist.map(x => `<div><span>${apMD(x.at)}</span>${esc(x.text)}</div>`).join('')}</div>
      <button class="btn sm" data-owner-ap="${a.id}">Open the approval ›</button></div>`;
  }).join('');
  return `<div class="eqf-card"><div class="eqf-h"><span>👤 What the owner said</span></div>${rows}</div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-owner-ap]'); if (!b) return;
  e.preventDefault(); e.stopPropagation(); apFileOpen(b.dataset.ownerAp);
}, true);
// Approvals change (More action, Approve, a note…) → the open request files and machine files show it at once
let ownerSig = '';
const _frRender = render;
render = function () {
  const out = _frRender.apply(this, arguments);
  const sig = JSON.stringify((db?.approvals || []).map(a => [a.id, a.status, (a.log || []).length, (a.notes || []).length, a.moreWhat, a.moreDate, a.declineWhy]));
  if (sig !== ownerSig) { ownerSig = sig; tfrRedrawAll(); if (typeof eqRedrawAll === 'function') eqRedrawAll(); }
  return out;
};

// ---------- The truck file: cards open their files ----------
const _frOpenCol = tfOpenCol;
// tapping the card opens its file; the card's ✏️ Edit is gone (owner 2026-12-03: edit it in the request's file)
tfOpenCol = function (open) {
  return _frOpenCol(open).replace(/<div class="tf-req">([\s\S]*?)<button class="btn sm tf-req-edit" data-action="tfReqEdit" data-id="([^"]+)"[^>]*>[^<]*<\/button>/g, '<div class="tf-req click" data-action="tfrReq" data-id="$2" title="Open this request’s file">$1');
};
const _frDueCol = tfDueCol;
tfDueCol = function (due) { return _frDueCol(due).replace(/<div class="tf-due([^"]*)">([\s\S]*?data-action="tfRoundEdit" data-rk="([^"]+)")/g, '<div class="tf-due$1 click" data-action="tfrDue" data-rk="$3" title="Open this service’s file">$2'); };
Object.assign(actions, {
  tfrReq: el => tfrOpen({ mode: 'req', id: el.dataset.id }),
  tfrDue: el => tfrOpen({ mode: 'due', key: el.dataset.rk, tk: TF.key }),
  tfWorkOpen: el => tfrOpen({ mode: 'work', key: el.dataset.k, tk: TF.key }),
  fileOfGo: el => fileOfOpen(el.dataset.k)
});
// A truck request opened from anywhere (Employee Requests…) opens its own file
trOpen = function (id) { if (byId(db.truckReqs, id)) tfrOpen({ mode: 'req', id }); };

// ---------- 👤 Send to owner on a broken machine (machine file) ----------
const _frEqFile = eqFileHtml;
eqFileHtml = function (e) {
  let html = _frEqFile(e);
  const aps = (db.approvals || []).filter(a => a.fileOf === 'eq:' + e.id);
  if (eqIsOpen(e)) html = html.replace('<div class="eqf-acts">', '<div class="eqf-acts"><button class="btn tfr-own" data-eqf-owner="' + e.id + '">👤 Send to owner</button>');
  if (!aps.length) return html;
  html = html.replace('<div class="eqf-acts">', ownerBannerHtml(aps) + '<div class="eqf-acts">');
  const i = html.lastIndexOf('<div class="eqf-col">') + '<div class="eqf-col">'.length;
  return html.slice(0, i) + ownerBoxHtml(aps) + html.slice(i);
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-eqf-owner]'); if (!b) return;
  e.stopPropagation();
  const m = byId(db.equipment, b.dataset.eqfOwner); if (!m) return;
  const cost = eqCost(db, m);
  ownerAsk({ title: `${m.name} repair`, kind: 'Equipment', amount: cost || '', detail: [m.note, m.serial ? 'S/N ' + m.serial : ''].filter(Boolean).join('\n') }, 'eq:' + m.id, m);
}, true);

// ---------- 👤 Send to owner on time off ----------
toView = async function (id) {
  const t = byId(db.timeOff, id); if (!t) return;
  const line = (l, v) => v ? `<div class="to-v-row"><span>${l}</span><b>${v}</b></div>` : '';
  const html = `<div class="to-v">${line('Kind', `${toKindIco(t.kind)} ${esc(t.kind || 'Time off')}`)}
    ${line('Dates', `${toRange(t)} · ${toDays(t)} day${toDays(t) === 1 ? '' : 's'}`)}${line('Covered by', esc(t.backup || ''))}${line('Notes', esc(t.note || ''))}
    ${line('Asked', t.at ? `${toWhen(t.at)}${t.viaQr ? ' · 📱 sent by QR code' : ''}` : '')}
    ${(t.notes || []).slice().reverse().map(n => line(fmtWhen(n.at), esc(n.text))).join('')}</div>
    ${ownerBoxHtml((db.approvals || []).filter(a => a.fileOf === 'to:' + t.id))}`;
  const a = await ask(t.who || 'Time off', html, [{ label: 'Close', value: null }, { label: '👤 Send to owner', value: 'owner' }, { label: '✏️ Edit', cls: 'pri', value: 'edit' }]);
  if (a === 'edit') toEdit(id);
  if (a === 'owner') ownerAsk({ title: `Time off: ${t.who || ''} · ${toRange(t)}`.replace(/<[^>]+>/g, ''), kind: 'Other', amount: '', detail: [t.kind, t.backup ? 'Covered by ' + t.backup : '', t.note].filter(Boolean).join('\n') }, 'to:' + t.id, t);
};
const _frSrOpen = srOpenRec;
srOpenRec = function (r) { if (r.type === 'timeoff' && r.recId && byId(db.timeOff, r.recId)) return toView(r.recId); return _frSrOpen(r); };

// ---------- 👤 The owner's decision follows EVERY request (owner 2026-12-03: "ask the owner is not a place for things to
// get handled… the decision needs to follow the request"). Purchase requests, machine parts and bills show the live
// approval (status, what more action is needed, why declined, the owner's notes, history), read from db.approvals. ----------
function apsForPurchase(p) { return (db.approvals || []).filter(a => a.purchaseId === p.id); }
function apsForBill(b) { return (db.approvals || []).filter(a => a.billId === b.id); }
function ownerLatest(aps) { return ownerSorted(aps)[0] || null; }
// The status a purchase shows: "Waiting on owner" becomes what the owner actually said
function purOwnerSt(p, st) {
  const a = p.status === 'owner' && ownerLatest(apsForPurchase(p));
  if (!a || !['more', 'later'].includes(a.status)) return st;
  return { label: a.status === 'more' ? '🕒 More action needed' : '🕒 Pay later', cls: 'amb' };
}
const _owPurFile = purFileHtml;
purFileHtml = function (p, st, rep, busy, d) {
  const aps = apsForPurchase(p);
  const html = _owPurFile(p, purOwnerSt(p, st), rep, busy, d);
  if (!aps.length) return html;
  // it sits under Bought before, in the middle column (owner 2026-12-03)
  return html.replace('<div class="pf-cols">', '<div class="pf-cols has-owner">').replace('<div class="pf-side">', `<div class="pf-owner">${ownerBoxHtml(aps)}</div><div class="pf-side">`);
};
const _owPurRow = purRow;
purRow = function (p, full) {
  const st = PUR_STATUS[p.status], o = purOwnerSt(p, st), html = _owPurRow(p, full);
  return o === st ? html : html.replace(`<span class="pill ${st.cls}">${st.label}</span>`, `<span class="pill ${o.cls}">${o.label}</span>`);
};
const _owPurTile = purTile;
purTile = function (p, col) {
  const html = _owPurTile(p, col);
  const a = p.status === 'owner' && ownerLatest(apsForPurchase(p));
  if (!a || !['more', 'later'].includes(a.status)) return html;
  const what = esc(ownerSaid(a).replace(/<[^>]+>/g, '')) || 'More action needed';
  return html.replace(/<b>👤 Owner<\/b><span>[^<]*<\/span>/, `<b>🕒 More action</b><span>${apMD(a.moreAt || a.answeredAt || a.askedAt)}</span>`)
    .replace('<span class="eqk-si">👤</span><div><b>Waiting on the owner</b><span>Sent for the owner to approve</span>', `<span class="eqk-si">🕒</span><div><b>Owner: more action needed</b><span>${what}</span>`);
};
// Bills: the bill window starts with what the owner said
const _owBillOpen = billOpen;
billOpen = async function (id) {
  const b = byId(db.bills, id), aps = b ? apsForBill(b) : [];
  if (!aps.length) return _owBillOpen(id);
  const f = form;
  form = (t, fl, v, o = {}) => { form = f; return f(t, fl, v, { ...o, top: `<div class="pf-owner">${ownerBoxHtml(aps)}</div>` + (o.top || '') }); };
  try { return await _owBillOpen(id); } finally { form = f; }
};
// A machine's parts: their approvals show in the machine file too
const _owEqFile = eqFileHtml;
eqFileHtml = function (e) {
  let html = _owEqFile(e);
  const aps = (db.approvals || []).filter(a => a.purchaseId && byId(db.purchases, a.purchaseId)?.equipId === e.id);
  if (!aps.length) return html;
  const i = html.lastIndexOf('<div class="eqf-col">') + '<div class="eqf-col">'.length;
  return html.slice(0, i) + ownerBoxHtml(aps).replace('👤 What the owner said', '👤 What the owner said about the parts') + html.slice(i);
};
// More action needed and the owner's notes also go into the request's own notes (approve / decline already did)
const _owMore = apMore;
apMore = async function (a) {
  const before = a.moreAt;
  await _owMore(a);
  if (a.moreAt === before || a.status !== 'more') return;
  const on = a.fileOf && fileOfNotes(a.fileOf);
  if (on) { (on.notes ||= []).push({ at: Date.now(), by: 'Owner', text: '🕒 Owner: more action needed: ' + (a.moreWhat || '') + (a.moreDate ? ' · look again ' + apMD(a.moreDate) : '') }); await saveDb(); tfDraw(); eqRedrawAll(); }
};
const _owNote = apNote;
apNote = async function (a) {
  const n = (a.notes || []).length;
  await _owNote(a);
  const add = (a.notes || [])[n]; if (!add || add.by !== 'Owner') return;
  const on = a.fileOf && fileOfNotes(a.fileOf);
  if (on) { (on.notes ||= []).push({ at: add.at, by: 'Owner', text: '💬 ' + add.text }); await saveDb(); tfDraw(); eqRedrawAll(); }
};
