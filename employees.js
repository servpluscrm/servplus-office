/* 👥 Employees (owner 2026-12-06, picked Option 1 "a card per person" of 2 mock-ups), inside the 🗄️ Vault.
   LOCKED with the same master password as Passwords (vault.js): every employee record is sealed on this computer
   (AES-GCM with the vault key, vtSeal) before it is saved, and every paper's scan is sealed too (its bytes are
   scrambled before fileSave, so the online file storage only holds scrambled files). Nothing is readable while
   the vault is locked; it locks itself after 5 minutes like Passwords. No Social Security numbers, ever.
   db.empVault = { items: [{ id, box, at }] }; a box opens to { name, job, start, phone, email, emName, emRel, emPhone,
     drives, notes, past, packetAt, packetHow, packetBy, papers: { key: { at, by, files: [{ fid, name, type, iv, at, by }] } } }.
   The papers list (not secret) = db.settings.empPapers [{ key, label, drivers }] (⚙ Papers list): "drivers" = only
   people who drive a company truck need it. "Emergency contact" (key ec) is ticked by itself once a name + phone are typed.
   Changing the master password locks everything again with the new one (empRekey, called from vtChangeMaster);
   "Start the vault over" empties Employees too (they can't be opened without the old password). */

const EMP_PAPERS_DEFAULT = [
  { key: 'w4', label: 'W-4' }, { key: 'i9', label: 'I-9' }, { key: 'id', label: 'Photo ID' },
  { key: 'dd', label: 'Direct deposit form' }, { key: 'dl', label: 'Driver’s license', drivers: true },
  { key: 'ec', label: 'Emergency contact' }, { key: 'hb', label: 'Handbook signed' }
];
const EMP_JOBS = ['Technician', 'Office', 'Manager', 'Other'];
const EMP_COLORS = ['#0b6fb8', '#7c3aed', '#0f766e', '#d97706', '#be185d', '#4d7c0f', '#b45309', '#0369a1'];
let empFilter = 'all';
const empCache = new Map();   // ct → opened record, only while unlocked
const empWins = new Set(), empPrevWins = new Set();

function empPapers() { db.settings.empPapers ||= EMP_PAPERS_DEFAULT.map(p => ({ ...p })); return db.settings.empPapers; }
function empStore() { db.empVault ||= { items: [] }; return db.empVault; }
const empItems = () => db.empVault?.items || [];
async function empOpen(it) {
  const c = empCache.get(it.box.ct); if (c) return c;
  const o = await vtUnseal(it.box, vtKeyNow); empCache.set(it.box.ct, o); return o;
}
async function empSave(it, o) { it.box = await vtSeal(o, vtKeyNow); it.at = Date.now(); empCache.set(it.box.ct, o); await saveDb(); }
const empWho = () => window.officeCloud?.name?.() || '';
const empInit = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const empColor = n => EMP_COLORS[[...String(n)].reduce((a, c) => a + c.charCodeAt(0), 0) % EMP_COLORS.length];

// Which papers this person needs, and which are in
function empNeeds(o) { return empPapers().filter(p => !p.drivers || o.drives); }
function empHas(o, p) { return p.key === 'ec' ? !!(o.emName && o.emPhone) : !!o.papers?.[p.key]?.files?.length; }
function empState(o) {
  const need = empNeeds(o), done = need.filter(p => empHas(o, p));
  return { need, done, miss: need.filter(p => !empHas(o, p)) };
}

// ---------- Files: scrambled before they are saved ----------
async function empSealFile(file) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vtKeyNow, await file.arrayBuffer());
  const fid = 'emp_' + uid();
  await fileSave({ id: fid, blob: new Blob([ct], { type: 'application/octet-stream' }), name: 'locked', type: 'application/octet-stream', at: Date.now() });
  return { fid, name: file.name, type: file.type || '', iv: vtB64(iv), at: Date.now(), by: empWho() };
}
async function empOpenFile(f, key = vtKeyNow) {
  const rec = await fileGet(f.fid); if (!rec) return null;
  const buf = await (rec.blob.arrayBuffer ? rec.blob.arrayBuffer() : new Response(rec.blob).arrayBuffer());
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: vtUnB64(f.iv) }, key, buf);
  return new Blob([pt], { type: f.type || 'application/octet-stream' });
}

// ---------- The page ----------
function empCardHtml(it, o) {
  const s = empState(o), n = s.need.length, d = s.done.length, pct = n ? Math.round(d / n * 100) : 100;
  const cls = d === n ? '' : d >= n - 1 ? 'amb' : 'red', col = d === n ? 'var(--ok)' : cls === 'amb' ? 'var(--warn)' : 'var(--danger)';
  const startFut = o.start && o.start > today();
  const sub = [o.job || '', o.start ? (startFut ? 'starts ' : 'started ') + fmtDay(o.start, true) : '', o.past ? 'past employee' : ''].filter(Boolean).join(' · ');
  const miss = s.miss.map(p => `<span>✗ ${esc(p.label)}</span>`).concat(o.packetAt || o.past ? [] : ['<span>✗ Packet not sent yet</span>']);
  return `<div class="card emp-card ${o.past ? 'past' : ''}" data-emp-open="${it.id}">
    <div class="emp-top"><div class="emp-av" style="background:${empColor(o.name)}">${esc(empInit(o.name))}</div><div><b>${esc(o.name)}</b><small>${esc(sub)}</small></div></div>
    <div class="emp-bar ${cls}"><i style="width:${pct}%"></i></div>
    <b class="emp-cnt" style="color:${col}">${d === n ? `✓ All ${n} papers in` : `${d} of ${n} papers`}</b>
    ${miss.length ? `<div class="emp-miss">${miss.join('')}</div>` : ''}
    <div class="emp-foot">${o.packetAt ? `<span>📦 Packet sent ${fmtDay(ymd(o.packetAt))}</span>` : o.past ? '<span></span>' : `<button class="btn sm pri" data-emp-packet="${it.id}">📦 Mark packet sent</button>`}${o.phone ? `<a href="tel:${esc(String(o.phone).replace(/[^\d+]/g, ''))}" data-stop>📞 ${esc(ctPhoneFmt(o.phone))}</a>` : ''}</div></div>`;
}
views.employees = {
  html() {
    const head = `<div class="page-head"><a class="btn" href="#/vault">‹ Vault</a><h1>👥 Employees</h1><span class="pill gry">No Social Security numbers</span>`;
    if (!vtReady()) return head + `</div><div class="card vt-card">${cardHead('🔐', 'Set up the vault first')}
      <p>Employee records are locked with the same master password as the company passwords. Set it up once on the Passwords page.</p>
      <a class="btn pri" href="#/passwords">🔐 Go to Passwords and set it up</a></div>`;
    if (!vtKeyNow) return head + `<span class="pill gry">🔒 Locked</span></div><div class="card vt-card vt-lockcard">${cardHead('🔒', 'Employees are locked')}
      <div class="muted" style="margin-bottom:10px">Type the master password (the same one as Passwords). They lock again by themselves after ${VT_IDLE_MIN} minutes.</div>
      <form class="vt-unlock" data-vt-form autocomplete="off"><input type="password" data-vt-pass placeholder="Master password" autocomplete="current-password">
      <button class="btn pri" data-vt-unlock>🔓 Unlock</button></form>
      <div class="vt-links"><span class="muted">${empItems().length} ${empItems().length === 1 ? 'person' : 'people'} saved</span></div></div>`;
    return head + `<span class="pill grn">🔓 Unlocked · locks itself after ${VT_IDLE_MIN} min</span><span style="flex:1"></span>
      <button class="btn" data-vt-act="lock">🔒 Lock now</button><button class="btn" data-emp-act="papers">⚙ Papers list</button><button class="btn pri" data-emp-act="new">+ Add employee</button></div>
      <div class="emp-filters" data-emp-filters></div><div class="emp-grid" data-emp-grid><div class="muted">Opening…</div></div>`;
  },
  async after() {
    if (!vtKeyNow || !document.querySelector('[data-emp-grid]')) { setTimeout(() => document.querySelector('[data-vt-pass]')?.focus(), 30); return; }
    const rows = [];
    for (const it of empItems()) {
      let o; try { o = await empOpen(it); } catch { o = { name: '⚠ Could not open this one', broken: true, papers: {} }; }
      if (!vtKeyNow) return;
      rows.push({ it, o });
    }
    rows.sort((a, b) => (!!a.o.past - !!b.o.past) || String(a.o.name).localeCompare(String(b.o.name)));
    const cur = rows.filter(r => !r.o.past);
    const groups = [['all', 'Everyone', cur], ['miss', 'Missing papers', cur.filter(r => empState(r.o).miss.length || !r.o.packetAt)],
      ['office', 'Office', cur.filter(r => r.o.job && r.o.job !== 'Technician')], ['tech', 'Technicians', cur.filter(r => r.o.job === 'Technician')],
      ['past', 'Past employees', rows.filter(r => r.o.past)]];
    const g = groups.find(x => x[0] === empFilter) || groups[0];
    const fb = document.querySelector('[data-emp-filters]'), grid = document.querySelector('[data-emp-grid]');
    if (!fb || !grid) return;
    fb.innerHTML = groups.map(([k, l, list]) => `<button class="emp-f ${k === g[0] ? 'on' : ''}" data-emp-filter="${k}">${l} · ${list.length}</button>`).join('');
    grid.innerHTML = g[2].map(r => empCardHtml(r.it, r.o)).join('')
      || `<div class="empty">${empItems().length ? 'Nobody here.' : 'No employees yet. Tap “+ Add employee”.'}</div>`;
  }
};

// ---------- Add / edit ----------
function empFields() {
  return [
    { name: 'name', label: 'Name', required: true },
    { name: 'job', label: 'Job', type: 'select', options: EMP_JOBS, half: true },
    { name: 'start', label: 'Start date', type: 'date', half: true },
    { name: 'phone', label: 'Phone', type: 'tel', half: true },
    { name: 'email', label: 'Email', type: 'email', half: true },
    { name: 'drives', label: 'Company truck', type: 'check', text: 'Drives a company truck (needs a driver’s license on file)' },
    { name: 'h1', type: 'head', ico: '🚑', label: 'Emergency contact' },
    { name: 'emName', label: 'Name', half: true },
    { name: 'emRel', label: 'Who they are (wife, dad…)', half: true },
    { name: 'emPhone', label: 'Phone', type: 'tel' },
    { name: 'notes', label: 'Notes', type: 'textarea', hint: 'Never a Social Security number.' }
  ];
}
const EMP_SSN = /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/;
function empCheck(v) { return Object.values(v).some(x => typeof x === 'string' && EMP_SSN.test(x.replace(/\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, ''))) ? 'That looks like a Social Security number. Those are never kept in this CRM.' : ''; }
async function empNew() {
  if (!vtKeyNow) return;
  const v = await form('👥 Add employee', empFields(), { job: 'Technician' }, { saveLabel: 'Add and lock', check: empCheck }); if (!v || !vtKeyNow) return;
  if (!(await sure('Add this employee?', [`<b>${esc(v.name)}</b> · ${esc(v.job)}`, 'It is locked before it is saved.']))) return;
  if (!vtKeyNow) return toast('The vault locked. Unlock it and try again.');
  const o = { ...v, papers: {}, at: Date.now(), by: empWho() };
  empStore().items.push({ id: uid(), box: await vtSeal(o, vtKeyNow), at: Date.now() });
  await saveDb(); render(); toast('👥 Added and locked');
}
async function empEdit(id) {
  const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return;
  const o = await empOpen(it);
  const v = await form('✏️ ' + o.name, empFields(), o, { check: empCheck }); if (!v) return;
  if (!(await sure('Save these changes?', [`<b>${esc(v.name)}</b> · ${esc(v.job)}`]))) return;
  if (!vtKeyNow) return toast('The vault locked. Unlock it and try again.');
  await empSave(it, { ...o, ...v }); render(); empRedraw(); toast('✓ Saved and locked');
}
async function empPacket(id) {
  const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return;
  const o = await empOpen(it);
  const v = await form('📦 New hire packet · ' + o.name, [
    { name: 'day', label: 'Sent on', type: 'date', required: true, half: true },
    { name: 'how', label: 'How', type: 'select', options: ['Email', 'Handed to them', 'Text', 'Mail'], half: true }
  ], { day: today(), how: o.packetHow || 'Email' }, { saveLabel: 'Mark packet sent' }); if (!v || !vtKeyNow) return;
  if (!(await sure('Mark the packet sent?', [`${esc(o.name)} · ${fmtDay(v.day, true)} · ${esc(v.how)}`]))) return;
  await empSave(it, { ...o, packetAt: dayOf(v.day).getTime() + 12 * 3600e3, packetHow: v.how, packetBy: empWho() }); render(); empRedraw(); toast('📦 Packet marked sent');
}

// ---------- The person's file ----------
function empFileHtml(o, id) {
  const s = empState(o), n = s.need.length, d = s.done.length;
  const tel = p => p ? `<a href="tel:${esc(String(p).replace(/[^\d+]/g, ''))}">${esc(ctPhoneFmt(p))}</a>` : '—';
  const kv = (l, v) => `<div><span>${l}</span>${v}</div>`;
  const papers = s.need.map(p => {
    if (p.key === 'ec') return `<div class="emp-pp"><span class="emp-ck ${empHas(o, p) ? 'y' : 'n'}">${empHas(o, p) ? '✓' : '✗'}</span><span class="t">${esc(p.label)}<small>${empHas(o, p) ? esc(o.emName) + (o.emRel ? ' (' + esc(o.emRel) + ')' : '') : 'Type it with ✏️ Edit'}</small></span></div>`;
    const files = o.papers?.[p.key]?.files || [];
    return `<div class="emp-pp"><span class="emp-ck ${files.length ? 'y' : 'n'}">${files.length ? '✓' : '✗'}</span><span class="t">${esc(p.label)}<small>${files.length ? `${fmtDay(ymd(files[0].at))}${files[0].by ? ' · ' + esc(files[0].by) : ''}${files.length > 1 ? ` · ${files.length} files` : ''}` : 'Not turned in'}</small></span>
      ${files.map((f, i) => `<button class="btn sm" data-emp-prev="${id}|${p.key}|${i}" title="${esc(f.name)}">👁 Preview</button>`).join('')}
      <button class="btn sm" data-emp-add="${id}|${p.key}">${files.length ? '+' : '+ Add'}</button>${files.length ? `<button class="btn sm" data-emp-fdel="${id}|${p.key}" title="Take the files off">✕</button>` : ''}</div>`;
  }).join('');
  return `<div class="emp-file"><div class="emp-fhead"><div class="emp-av" style="background:${empColor(o.name)}">${esc(empInit(o.name))}</div>
      <div class="emp-fid"><b>${esc(o.name)}</b><span>${esc([o.job, o.start ? (o.start > today() ? 'starts ' : 'started ') + fmtDay(o.start, true) : '', o.past ? 'past employee' : ''].filter(Boolean).join(' · '))}</span></div>
      <span class="pill ${d === n ? 'grn' : d >= n - 1 ? 'amb' : 'red'}">${d === n ? '✓ All papers in' : `${d} of ${n} papers`}</span></div>
    <div class="emp-fcols"><div class="emp-kv"><div class="emp-sec">👤 About</div>
        ${kv('Phone', tel(o.phone))}${kv('Email', o.email ? `<a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : '—')}
        ${kv('Company truck', o.drives ? 'Drives one' : 'No')}
        ${kv('Emergency contact', o.emName ? `${esc(o.emName)}${o.emRel ? ' (' + esc(o.emRel) + ')' : ''} · ${tel(o.emPhone)}` : '—')}
        <div class="emp-sec">📦 New hire packet</div>
        <div>${o.packetAt ? `✓ Sent ${fmtDay(ymd(o.packetAt), true)}${o.packetHow ? ' · ' + esc(o.packetHow) : ''}${o.packetBy ? ' by ' + esc(o.packetBy) : ''} · <a href="#" data-emp-packet="${id}">Change</a>` : `<button class="btn sm pri" data-emp-packet="${id}">📦 Mark packet sent</button>`}</div>
        ${o.notes ? `<div class="emp-sec">🗒 Notes</div><div class="muted" style="white-space:pre-wrap">${esc(o.notes)}</div>` : ''}
        <div class="emp-acts"><button class="btn" data-emp-edit="${id}">✏️ Edit</button><button class="btn" data-emp-past="${id}">${o.past ? '↩ Back to current' : 'Mark as past employee'}</button><button class="btn red" data-emp-del="${id}">🗑 Delete</button></div></div>
      <div><div class="emp-sec">📄 Papers turned in</div>${papers}<div class="small muted" style="margin-top:8px">🔒 Every scan is locked with the master password before it is saved.</div></div></div></div>`;
}
function empRedraw() { empWins.forEach(w => w.bg.isConnected ? w.redraw() : empWins.delete(w)); }
async function empFile(id) {
  const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return;
  let o = await empOpen(it);
  const w = eqWin('👥 ' + o.name, () => { const x = empItems().find(y => y.id === id); const c = x && empCache.get(x.box.ct); return c ? empFileHtml(c, id) : '<div class="empty">Locked or deleted.</div>'; }, 'bl-file-win emp-file-win');
  w.id = id; empWins.add(w);
  w.bg.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('[data-emp-edit]')) return empEdit(id);
    if (t.closest('[data-emp-packet]')) { e.preventDefault(); return empPacket(id); }
    const add = t.closest('[data-emp-add]'); if (add) return empAddPaper(id, add.dataset.empAdd.split('|')[1]);
    const pv = t.closest('[data-emp-prev]'); if (pv) { const [, k, i] = pv.dataset.empPrev.split('|'); return empPreview(id, k, +i); }
    const fd = t.closest('[data-emp-fdel]'); if (fd) return empDelPaper(id, fd.dataset.empFdel.split('|')[1]);
    if (t.closest('[data-emp-past]')) {
      const x = empItems().find(y => y.id === id); if (!x) return; const c = await empOpen(x);
      if (!(await sure(c.past ? 'Back to a current employee?' : 'Mark as a past employee?', [`<b>${esc(c.name)}</b>`, c.past ? '' : 'Their file is kept under “Past employees”.'].filter(Boolean), c.past ? 'Yes' : 'Yes, past employee', { keep: true }))) return;
      await empSave(x, { ...c, past: !c.past, pastAt: c.past ? null : Date.now() }); render(); empRedraw(); return;
    }
    if (t.closest('[data-emp-del]')) {
      const x = empItems().find(y => y.id === id); if (!x) return; const c = await empOpen(x);
      if (!(await sure('Delete this employee?', [`<b>${esc(c.name)}</b> and every paper on file.`, 'This can’t be undone. To keep their file, use “Mark as past employee”.'], 'Delete'))) return;
      Object.values(c.papers || {}).forEach(p => (p.files || []).forEach(f => fileDel(f.fid)));
      db.empVault.items = empItems().filter(y => y !== x); await saveDb(); w.close(); render(); toast('Deleted');
    }
  });
  return w;
}
async function empAddPaper(id, key) {
  const p = empPapers().find(x => x.key === key); if (!p) return;
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'application/pdf,image/*';
  inp.onchange = async () => {
    const files = [...inp.files]; if (!files.length) return;
    const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return toast('The vault locked. Unlock it and try again.');
    const o = await empOpen(it);
    if (files.some(f => f.size > 25 * 1024 * 1024)) return toast('⚠ A file is bigger than 25 MB');
    if (!(await sure(`Add to ${esc(p.label)}?`, [`<b>${esc(o.name)}</b>`, ...files.map(f => esc(f.name)), 'Locked with the master password before it is saved.'], 'Yes, add'))) return;
    if (!vtKeyNow) return toast('The vault locked. Unlock it and try again.');
    const sealed = []; for (const f of files) sealed.push(await empSealFile(f));
    const papers = { ...(o.papers || {}) }; papers[key] = { files: [...sealed, ...(papers[key]?.files || [])] };
    await empSave(it, { ...o, papers }); render(); empRedraw(); toast('🔒 Added and locked');
  };
  inp.click();
}
async function empDelPaper(id, key) {
  const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return;
  const o = await empOpen(it), p = empPapers().find(x => x.key === key), files = o.papers?.[key]?.files || [];
  if (!(await sure(`Take ${esc(p?.label || 'this paper')} off?`, [`<b>${esc(o.name)}</b>`, ...files.map(f => esc(f.name)), 'The scans are deleted. This can’t be undone.'], 'Remove'))) return;
  files.forEach(f => fileDel(f.fid));
  const papers = { ...(o.papers || {}) }; delete papers[key];
  await empSave(it, { ...o, papers }); render(); empRedraw(); toast('Removed');
}
async function empPreview(id, key, i) {
  const it = empItems().find(x => x.id === id); if (!it || !vtKeyNow) return;
  const o = await empOpen(it), f = o.papers?.[key]?.files?.[i]; if (!f) return;
  const w = eqWin('📄 ' + f.name, () => `<div class="emp-prev" data-emp-pv>Opening…</div>`, 'rn-prev-win');
  empPrevWins.add(w);   // closed when the vault locks
  let blob; try { blob = await empOpenFile(f); } catch { blob = null; }
  const box = w.bg.querySelector('[data-emp-pv]'); if (!box) return;
  if (!blob) { box.textContent = 'This file isn’t on this computer yet, or could not be opened.'; return; }
  const url = URL.createObjectURL(blob);
  box.innerHTML = /pdf/i.test(f.type) ? `<iframe src="${url}#view=FitH" title="Document"></iframe>` : /image/i.test(f.type) ? `<img src="${url}" alt="">` : `<a class="btn pri" href="${url}" download="${esc(f.name)}">⬇ Download ${esc(f.name)}</a>`;
  // the opened copy only lives while the window is open
  const gone = new MutationObserver(() => { if (!w.bg.isConnected) { URL.revokeObjectURL(url); gone.disconnect(); } }); gone.observe(modalRoot(), { childList: true });
}

// ---------- ⚙ Papers list (not secret: only the names of the papers) ----------
function empPapersWin() {
  const w = eqWin('⚙ Papers list', () => `<div class="small muted" style="margin-bottom:8px">The papers every employee should turn in. No Social Security numbers.</div>
    ${empPapers().map((p, i) => `<div class="row"><div class="row-main"><div class="row-t">${esc(p.label)}</div><div class="row-s">${p.key === 'ec' ? 'Ticked by itself when the emergency contact is typed' : p.drivers ? 'Only for people who drive a company truck' : 'Everyone'}</div></div>
      ${p.key === 'ec' ? '' : `<button class="btn sm" data-pp-edit="${i}">✏️</button><button class="btn sm" data-pp-del="${i}">✕</button>`}</div>`).join('')}
    <button class="btn pri" style="margin-top:10px" data-pp-edit="new">+ Add a paper</button>`);
  w.bg.addEventListener('click', async e => {
    const ed = e.target.closest('[data-pp-edit]'), del = e.target.closest('[data-pp-del]');
    if (ed) {
      const list = empPapers(), p = ed.dataset.ppEdit === 'new' ? null : list[+ed.dataset.ppEdit];
      const v = await form(p ? 'Change paper' : 'Add a paper', [{ name: 'label', label: 'Name', required: true, placeholder: 'e.g. Safety training' },
        { name: 'drivers', label: 'Who needs it', type: 'check', text: 'Only people who drive a company truck' }], p || {}); if (!v) return;
      if (!(await sure(p ? 'Save this paper?' : 'Add this paper?', [`<b>${esc(v.label)}</b>`]))) return;
      if (p) Object.assign(p, v); else list.push({ key: 'p' + uid(), ...v });
      await saveDb(); w.redraw(); render();
    }
    if (del) {
      const list = empPapers(), p = list[+del.dataset.ppDel]; if (!p) return;
      if (!(await sure('Take this paper off the list?', [`<b>${esc(p.label)}</b>`, 'Scans already turned in stay in each file’s data, but no longer show.'], 'Remove'))) return;
      list.splice(list.indexOf(p), 1); await saveDb(); w.redraw(); render();
    }
  });
}

// ---------- Clicks ----------
document.addEventListener('click', e => {
  const a = e.target.closest('[data-emp-act]');
  if (a) { e.preventDefault(); return a.dataset.empAct === 'new' ? empNew() : empPapersWin(); }
  const f = e.target.closest('[data-emp-filter]'); if (f) { empFilter = f.dataset.empFilter; return render(); }
  if (e.target.closest('.modal')) return;
  const pk = e.target.closest('[data-emp-packet]'); if (pk) { e.stopPropagation(); return empPacket(pk.dataset.empPacket); }
  if (e.target.closest('a[data-stop]')) return;
  const o = e.target.closest('[data-emp-open]'); if (o && vtKeyNow) empFile(o.dataset.empOpen);
});

// ---------- Locking, new master password, starting over ----------
const _empLock = vtLock;
vtLock = function (why) {
  empCache.clear(); [...empWins, ...empPrevWins].forEach(w => w.close()); empWins.clear(); empPrevWins.clear();
  if (route() === 'employees' && vtKeyNow) { vtKeyNow = null; render(); }
  return _empLock.apply(this, arguments);
};
// Every record and every scan locked again with the new key (called by vtChangeMaster before it saves)
async function empRekey(oldKey, key) {
  // First open everything; if any scan can't be reached right now, stop before changing anything
  const opened = [];
  for (const it of empItems()) {
    const o = await vtUnseal(it.box, oldKey), blobs = new Map();
    for (const p of Object.values(o.papers || {})) for (const f of p.files || []) {
      let b = null; try { b = await empOpenFile(f, oldKey); } catch { b = null; }
      if (!b) throw new Error('An employee scan could not be reached. Check the internet and try again.');
      blobs.set(f, b);
    }
    opened.push({ it, o, blobs });
  }
  for (const { it, o, blobs } of opened) {
    for (const [f, blob] of blobs) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await blob.arrayBuffer());
      await fileSave({ id: f.fid, blob: new Blob([ct], { type: 'application/octet-stream' }), name: 'locked', type: 'application/octet-stream', at: Date.now() });
      f.iv = vtB64(iv);
    }
    it.box = await vtSeal(o, key);
  }
  empCache.clear();
}
// Another tab saved: forget what was opened
if (typeof chan !== 'undefined' && chan) chan.addEventListener('message', () => empCache.clear());
