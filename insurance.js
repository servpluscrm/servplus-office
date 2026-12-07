/* 🛡️ Insurance & Licenses (owner 2026-12-06, picked Option 1 "three lanes" of 2 mock-ups):
   - Three lanes the tiles move between BY THEMSELVES as the date gets closer: Due soon (within 2 weeks, expired ones on
     top in red) · Coming up (2 weeks – 1 month) · Later (more than 1 month). Soonest first in each lane. A tile = name +
     expiry date + "days left" (no kinds / colors). Under the lanes: the year at a glance (12 small months, expiry days marked).
   - A tile opens its FILE (like a bill file): policy / license #, company, agent + phone / email, renewal cost + how it's
     paid, website (new tab), several documents each with 👁 Preview, ✓ Renewed (new date + new documents; the old date,
     cost and documents go into History), ✏️ Edit, 🗑 Delete.
   - Documents = db.docs records with renewalId (same as scans, so docsFor / previews / shrinking rules all apply);
     after a renewal they move to the history entry (renewalOld).
   - Renewals also show on the Bills calendar (rnMonthItems, bills.js): on the expiry day with the cost, in the
     Insurance & Licenses category color; renewed ones show ✓ paid on their old date.
   - Reminders follow the lanes (rnAlerts): once when it moves into Coming up (1 month), again into Due soon (2 weeks),
     then every day once expired. They add to the top bar 🔔; the bell opens them first. "Got it" is per person. */

const rnDays = r => (r.expires ? daysUntil(r.expires) : 99999);
const rnWho = () => window.officeCloud?.name?.() || '';
const RN_LANES = [
  { key: 'soon', label: 'Due soon', sub: 'within 2 weeks', cls: 'rl1', has: d => d <= 14 },
  { key: 'up', label: 'Coming up', sub: '2 weeks – 1 month', cls: 'rl2', has: d => d > 14 && d <= 30 },
  { key: 'later', label: 'Later', sub: 'more than 1 month', cls: 'rl3', has: d => d > 30 }
];
function rnPill(r) {
  if (!r.expires) return ['gry', 'No date'];
  const d = rnDays(r);
  if (d < 0) return ['red', `Expired ${-d} day${d === -1 ? '' : 's'} ago`];
  if (d === 0) return ['red', 'Expires today'];
  return [d <= 14 ? 'red' : d <= 30 ? 'amb' : 'grn', `${d} day${d === 1 ? '' : 's'} left`];
}
function rnSorted() { return db.renewals.slice().sort((a, b) => (a.expires || '9').localeCompare(b.expires || '9')); }

// ---------- The page ----------
function rnTileHtml(r) {
  const [c, t] = rnPill(r), exp = r.expires && rnDays(r) < 0;
  return `<div class="rn-tile ${exp ? 'exp' : ''}" data-action="rnOpen" data-id="${r.id}">
    <div class="rn-t"><b>${esc(r.name)}</b><span>${exp ? 'Expired' : 'Expires'} ${r.expires ? fmtDay(r.expires, true) : '—'}</span></div><span class="pill ${c}">${t}</span></div>`;
}
function rnYearHtml() {
  const marks = {};
  db.renewals.forEach(r => { if (r.expires) (marks[r.expires] ||= []).push(r); });
  const t = today(), d0 = dayOf(t.slice(0, 7) + '-01');
  let h = '';
  for (let k = 0; k < 12; k++) {
    const f = new Date(d0.getFullYear(), d0.getMonth() + k, 1), n = new Date(f.getFullYear(), f.getMonth() + 1, 0).getDate();
    let g = '<i></i>'.repeat(f.getDay());
    for (let i = 1; i <= n; i++) {
      const day = ymd(new Date(f.getFullYear(), f.getMonth(), i)), rs = marks[day];
      const cls = rs ? (day < t ? 'x' : 'd') : day === t ? 'td' : '';
      g += `<i class="${cls}"${rs ? ` data-rn-day="${day}" title="${esc(rs.map(r => r.name).join(', '))}"` : ''}>${i}</i>`;
    }
    h += `<div class="rn-mm"><b>${f.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</b><div class="rn-g">${'SMTWTFS'.split('').map(x => `<u>${x}</u>`).join('')}${g}</div></div>`;
  }
  // Expired ones before this month show too, so nothing hides
  const older = db.renewals.filter(r => r.expires && r.expires < t.slice(0, 7) + '-01');
  return `<div class="card" data-lay="The year at a glance" data-lay-def="12">${cardHead('📅', 'The year at a glance')}
    <div class="small muted" style="margin:-4px 0 10px">Orange = something expires that day, red = already expired. Click a marked day to open it.</div>
    ${older.length ? `<div class="small red" style="margin-bottom:8px">Expired before this month: ${older.map(r => `<a href="#" data-action="rnOpen" data-id="${r.id}">${esc(r.name)}</a>`).join(', ')}</div>` : ''}
    <div class="rn-year">${h}</div></div>`;
}
views.insurance = {
  html() {
    const list = rnSorted();
    const lanes = RN_LANES.map(L => {
      const items = list.filter(r => L.has(rnDays(r)));
      return `<div class="card rn-lane ${L.cls}" data-lay="${L.label}" data-lay-def="4"><div class="rn-lane-h"><h2>${L.label}</h2><small>· ${L.sub}</small><span class="rn-n">${items.length}</span></div>
        <div class="rn-tiles">${items.map(rnTileHtml).join('') || `<div class="empty">${L.key === 'soon' ? '✓ Nothing due in the next 2 weeks.' : 'Nothing here.'}</div>`}</div></div>`;
    }).join('');
    return `<div class="page-head"><h1>🛡️ Insurance & Licenses</h1><button class="btn pri" data-action="rnNew">+ Add</button></div>
      ${db.renewals.length ? '' : '<div class="empty" style="margin-bottom:12px">Add insurance, CCB, licenses, certificates and COIs. Each one moves to Due soon by itself as its date gets close.</div>'}
      ${lanes}${rnYearHtml()}
      <div class="small muted" style="margin-top:8px">Tiles move to the next lane on their own as the date gets closer. The 🔔 tells you when one moves into Coming up, again into Due soon, and every day once it has expired.</div>`;
  }
};

// A marked day in the year view: one renewal = its file, several = a short list
document.addEventListener('click', e => {
  const c = e.target.closest('[data-rn-day]'); if (!c) return;
  const rs = db.renewals.filter(r => r.expires === c.dataset.rnDay);
  if (rs.length === 1) return rnOpen(rs[0].id);
  eqWin('🛡️ Expires ' + fmtDay(c.dataset.rnDay, true), () => rs.map(r => `<div class="row click" data-action="rnOpen" data-id="${r.id}"><div class="row-main"><div class="row-t">${esc(r.name)}</div></div><span class="pill ${rnPill(r)[0]}">${rnPill(r)[1]}</span></div>`).join(''));
});

// ---------- Add / edit ----------
function rnFields() {
  return [
    { name: 'name', label: 'What it is', required: true, list: ['General Liability Insurance', 'Workers’ Compensation', 'Commercial Auto', 'Umbrella Policy', 'Pollution Liability', 'Contractor License / CCB', 'IICRC Certification', 'COI'] },
    { name: 'expires', label: 'Expires', type: 'date', required: true, half: true },
    { name: 'policyNo', label: 'Policy / license #', half: true },
    { name: 'cost', label: 'Renewal cost', type: 'money', half: true },
    { name: 'payHow', label: 'How it’s paid', type: 'select', options: typeof BILL_PAY !== 'undefined' ? BILL_PAY : [['', '—']], half: true },
    { name: 'company', label: 'Company (insurance company, state office…)' },
    { name: 'contact', label: 'Agent / who to call to renew', half: true },
    { name: 'phone', label: 'Phone', type: 'tel', half: true },
    { name: 'email', label: 'Email', type: 'email', half: true },
    { name: 'website', label: 'Website to renew (no passwords)', half: true },
    { name: 'note', label: 'Notes', type: 'textarea' }
  ];
}
const rnSureLine = v => `<b>${esc(v.name)}</b> · expires ${fmtDay(v.expires, true)}${v.cost !== '' && v.cost != null ? ' · ' + money(v.cost) : ''}`;
async function rnNew(pre) {
  const v = await form('Add insurance or license', rnFields(), pre && !pre.nodeType ? pre : {}, { saveLabel: 'Add it' }); if (!v) return;
  if (!(await sure('Add this?', [rnSureLine(v)]))) return;
  db.renewals.push({ id: uid(), ...v, at: Date.now(), by: rnWho() }); await saveDb(); render(); toast('✓ Added');
}
async function rnEdit(id) {
  const r = byId(db.renewals, id); if (!r) return;
  const v = await form('Edit · ' + r.name, rnFields(), r); if (!v) return;
  if (!(await sure('Save these changes?', [rnSureLine(v)]))) return;
  if (v.expires !== r.expires) rnSeenClear(r);
  Object.assign(r, v); await saveDb(); render(); rnRedrawWins(); toast('✓ Saved');
}

// ---------- The file ----------
const rnWins = new Set();
function rnRedrawWins() { rnWins.forEach(w => w.bg.isConnected ? w.redraw() : rnWins.delete(w)); }
const rnDocIco = d => (/pdf/i.test(d.type || d.name) ? 'PDF' : /image|jpe?g|png|heic/i.test(d.type || d.name) ? 'IMG' : (String(d.name).split('.').pop() || 'DOC').slice(0, 4).toUpperCase());
function rnDocRow(d, canRemove) {
  return `<div class="rn-doc"><div class="rn-doc-ic">${rnDocIco(d)}</div><div class="rn-doc-n"><b>${esc(d.name)}</b><small>Added ${fmtWhen(d.at)}${d.by ? ' · ' + esc(d.by) : ''}</small></div>
    <button class="btn sm" data-rn-prev="${d.id}">👁 Preview</button>${canRemove ? `<button class="btn sm" data-rn-docdel="${d.id}" title="Take it off this file">✕</button>` : ''}</div>`;
}
function rnFileHtml(r) {
  const [c, t] = rnPill(r);
  const pay = (typeof BILL_PAY !== 'undefined' ? BILL_PAY.find(p => p[0] === r.payHow)?.[1] : '') || '—';
  const tel = r.phone ? `<a href="tel:${esc(String(r.phone).replace(/[^\d+]/g, ''))}">${esc(ctPhoneFmt(r.phone))}</a>` : '—';
  const facts = [['📅', 'Expires', r.expires ? fmtDay(r.expires, true) : '—'], ['#️⃣', 'Policy / license #', esc(r.policyNo || '') || '—'],
    ['💲', 'Renewal cost', r.cost !== '' && r.cost != null ? money(r.cost) : '—'], ['💳', 'How it’s paid', esc(pay)],
    ['🏢', 'Company', esc(r.company || '') || '—'], ['👤', 'Agent / who to call', esc(r.contact || '') || '—'],
    ['📞', 'Phone', tel], ['✉️', 'Email', r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : '—']];
  const site = r.website ? `<a class="btn sm" href="${esc(ctWebHref(r.website))}" target="_blank" rel="noopener">🌐 ${esc(r.website.replace(/^https?:\/\//i, '').replace(/\/$/, ''))}</a>` : '<span class="muted">No website saved</span>';
  const docs = docsFor(r).sort((a, b) => (b.at || 0) - (a.at || 0));
  const hist = r.history || [];
  const card = (i, title, btn, body) => `<div class="eqf-card"><div class="eqf-h"><span>${i} ${title}</span>${btn || ''}</div>${body}</div>`;
  const left = `<div class="eqf-card eqf-top">
      <div class="eqf-head"><div class="eqf-pic eqf-ico" style="background:#a855f722">🛡️</div>
        <div class="eqf-id"><div class="eqf-name">${esc(r.name)}</div><div class="eqf-kind">${esc(r.company || 'Insurance & Licenses')}</div></div>
        <div class="eqf-status ${c === 'red' ? 'bad' : c === 'amb' ? 'wait' : 'ok'}"><b>${t}</b><span>${r.expires ? fmtDay(r.expires, true) : ''}</span></div></div>
      <div class="eqf-facts">${facts.map(([i, l, v]) => `<div><span>${i} ${l}</span><b>${v}</b></div>`).join('')}</div>
      <div class="bl-site">${site}</div>
      ${r.note ? `<div class="ap-detail" style="margin-top:8px">${esc(r.note)}</div>` : ''}
      <div class="eqf-acts"><button class="btn ok" data-rn-renew>✓ Renewed</button><button class="btn" data-rn-edit>✏️ Edit</button><button class="btn red" data-rn-del>🗑 Delete</button></div></div>`;
  const right = card('📄', 'Documents', `<button class="btn sm" data-rn-adddoc>+ Add document</button>`,
      (docs.map(d => rnDocRow(d, true)).join('') || '<div class="eqf-empty">No documents yet. Add the policy, declarations page, license, COI…</div>')
      + `<div class="rn-drop" data-rn-adddoc>+ Add documents (or drop files here)</div>`)
    + card('🕘', 'History', '', hist.map(h => `<div class="rn-hist"><div><b>Renewed ${fmtWhen(h.renewedAt)}</b><span>Was good until ${fmtDay(h.expires, true)}${h.cost !== '' && h.cost != null ? ' · ' + money(h.cost) : ''}${h.policyNo ? ' · #' + esc(h.policyNo) : ''}${h.by ? ' · by ' + esc(h.by) : ''}${h.note ? ' · ' + esc(h.note) : ''}</span></div>
        ${(h.docIds || []).map(id => byId(db.docs || [], id)).filter(Boolean).map(d => `<button class="btn sm" data-rn-prev="${d.id}" title="${esc(d.name)}">👁 ${esc(d.name.length > 26 ? d.name.slice(0, 24) + '…' : d.name)}</button>`).join('')}</div>`).join('')
      || '<div class="eqf-empty">Not renewed in the CRM yet. Tap ✓ Renewed when the new one comes in.</div>');
  return `<div class="bl-file">${typeof ctFileTop === 'function' ? ctFileTop(r.contact || r.company) : ''}<div class="bl-file-cols"><div>${left}</div><div>${right}</div></div></div>`;
}
function rnOpen(id) {
  const r0 = byId(db.renewals, id); if (!r0) return;
  const w = eqWin('🛡️ ' + r0.name, () => { const x = byId(db.renewals, id); return x ? rnFileHtml(x) : '<div class="empty">This was deleted.</div>'; }, 'bl-file-win');
  rnWins.add(w);
  w.bg.addEventListener('click', async e => {
    const r = byId(db.renewals, id); if (!r) return;
    if (e.target.closest('[data-rn-edit]')) return rnEdit(id);
    if (e.target.closest('[data-rn-renew]')) return rnRenew(id);
    if (e.target.closest('[data-rn-adddoc]')) return rnPickFiles(files => rnAddDocs(r, files));
    const pv = e.target.closest('[data-rn-prev]'); if (pv) return rnPreview(pv.dataset.rnPrev);
    const dd = e.target.closest('[data-rn-docdel]');
    if (dd) { const d = byId(db.docs || [], dd.dataset.rnDocdel); if (!d) return;
      if (!(await sure('Take this document off the file?', [`<b>${esc(d.name)}</b>`, 'It stays in Scanned documents; it just won’t show here.'], 'Remove'))) return;
      if (d.renewalId === r.id) d.renewalId = ''; if (r.docId === d.id) r.docId = ''; if (r.paidDocId === d.id) r.paidDocId = '';
      await saveDb(); rnRedrawWins(); toast('Document taken off'); return; }
    if (e.target.closest('[data-rn-del]')) {
      if (!(await sure('Delete this?', [rnSureLine(r), 'Its documents stay in Scanned documents.'], 'Delete'))) return;
      db.renewals = db.renewals.filter(x => x !== r); await saveDb(); w.close(); render(); toast('Deleted');
    }
  });
  // Drop files on the file window = add them
  w.bg.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); e.stopPropagation(); } }, true);
  w.bg.addEventListener('drop', e => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); e.stopPropagation(); const r = byId(db.renewals, id); if (r) rnAddDocs(r, [...e.dataTransfer.files]); }, true);
  return w;
}
function rnPickFiles(done) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = 'application/pdf,image/*,.doc,.docx';
  inp.onchange = () => { if (inp.files.length) done([...inp.files]); }; inp.click();
}
async function rnSaveDocs(r, files, extra = {}) {
  const ids = [];
  for (const f of files) {
    const id = uid(), at = Date.now();
    await fileSave({ id, blob: f, name: f.name, type: f.type, at });
    (db.docs ||= []).push({ id, name: f.name, orig: f.name, size: f.size, type: f.type, kind: 'renewal', title: r.name, vendor: r.company || '', amount: '', at, by: rnWho(), renewalId: r.id, via: 'renewal file', ...extra });
    ids.push(id);
  }
  return ids;
}
async function rnAddDocs(r, files) {
  if (!files.length) return;
  if (files.some(f => f.size > 50 * 1024 * 1024)) return toast('⚠ A file is bigger than 50 MB');
  if (!(await sure(`Add ${files.length === 1 ? 'this document' : files.length + ' documents'}?`, [`To <b>${esc(r.name)}</b>:`, ...files.map(f => esc(f.name))], 'Yes, add'))) return;
  await rnSaveDocs(r, files); await saveDb(); rnRedrawWins(); toast('✓ Added');
}
function rnPreview(docId) {
  const d = byId(db.docs || [], docId); if (!d) return toast('That document is gone');
  eqWin('📄 ' + d.name, () => `<div class="doc-prevs rn-prev-one"><div class="doc-prev" data-doc="${d.id}" title="Open the full document"><div class="doc-prev-img">Loading…</div><div class="doc-prev-cap">📄 ${esc(d.name)} · <b>Open full size ›</b></div></div></div>`, 'rn-prev-win');
}

// ✓ Renewed: the new date + cost (+ the new documents in the same window); the old ones go into History
let rnNewFiles = [];
document.addEventListener('change', e => { if (e.target.matches('[data-rn-newdocs]')) rnNewFiles = [...e.target.files]; });
async function rnRenew(id) {
  const r = byId(db.renewals, id); if (!r) return;
  rnNewFiles = [];
  const v = await form('✓ Renewed · ' + r.name, [
    { name: 'expires', label: 'New expiry date', type: 'date', required: true, half: true },
    { name: 'cost', label: 'What the renewal cost', type: 'money', half: true },
    { name: 'policyNo', label: 'Policy / license # (if it changed)' },
    { name: 'rnote', label: 'Note (optional)', placeholder: 'e.g. same carrier, price went up' }
  ], { cost: r.cost, policyNo: r.policyNo }, { saveLabel: 'Save · it’s renewed',
    top: `<div class="hint" style="margin-bottom:10px">The old date (${r.expires ? fmtDay(r.expires, true) : '—'}), cost and documents move into History. The tile moves to its lane by itself.</div>
      <div class="fld"><label>New documents (policy, declarations page, certificate…)</label><input type="file" multiple data-rn-newdocs accept="application/pdf,image/*,.doc,.docx"></div>` });
  if (!v) return;
  const lines = [`<b>${esc(r.name)}</b> · now good until <b>${fmtDay(v.expires, true)}</b>${v.cost !== '' && v.cost != null ? ' · ' + money(v.cost) : ''}`];
  if (rnNewFiles.length) lines.push(`${rnNewFiles.length} new document${rnNewFiles.length === 1 ? '' : 's'}`);
  if (r.expires && v.expires <= r.expires) lines.push(`⚠ The new date is not after the old one (${fmtDay(r.expires, true)}).`);
  if (!(await sure('Mark it renewed?', lines, 'Yes, renewed'))) return;
  const old = docsFor(r);
  (r.history ||= []).unshift({ id: uid(), expires: r.expires, cost: r.cost ?? '', policyNo: r.policyNo || '', renewedAt: Date.now(), by: rnWho(), note: v.rnote || '', docIds: old.map(d => d.id) });
  old.forEach(d => { if (d.renewalId === r.id) d.renewalId = ''; d.renewalOld = r.id; });
  r.docId = ''; r.paidDocId = '';
  r.expires = v.expires; r.cost = v.cost; if (v.policyNo) r.policyNo = v.policyNo;
  rnSeenClear(r);
  if (rnNewFiles.length) await rnSaveDocs(r, rnNewFiles);
  rnNewFiles = [];
  await saveDb(); render(); rnRedrawWins(); toast('✓ Renewed');
}

// ---------- On the Bills calendar ----------
function rnBillCat() { return (typeof billCats === 'function' && (billCats().find(c => c.key === 'ins') || billCats().find(c => /insur/i.test(c.label)))) || (typeof BILL_NONE !== 'undefined' ? BILL_NONE : { key: '', color: '#a855f7' }); }
// [{ r, d, cost, paid }] for a month: each renewal on its expiry day, and every renewal in History (✓ paid) on its old date
function rnMonthItems(ym) {
  const out = [];
  db.renewals.forEach(r => {
    if (r.expires && r.expires.slice(0, 7) === ym) out.push({ r, d: r.expires, cost: r.cost, paid: false });
    (r.history || []).forEach(h => { if (h.expires && h.expires.slice(0, 7) === ym) out.push({ r, d: h.expires, cost: h.cost, paid: true, at: h.renewedAt }); });
  });
  return out;
}
const rnCostNum = x => (x.cost === '' || x.cost == null ? null : Number(x.cost));
function rnBillRow(x) {
  return `<div class="bl-row" data-action="rnOpen" data-id="${x.r.id}" style="--c:${rnBillCat().color}"><div class="bl-row-m"><span class="bl-tag">🛡 ${esc(x.r.name)}</span><div class="bl-row-s">${x.paid ? '<span class="ok-t">✓ Renewed</span> · ' : 'Expires · '}Insurance & Licenses</div></div><b>${rnCostNum(x) == null ? '—' : money(rnCostNum(x))}</b></div>`;
}

// ---------- Reminders that follow the lanes ----------
function rnStage(r) {
  if (!r.expires) return '';
  const d = rnDays(r);
  return d < 0 ? 'exp:' + today() : d <= 14 ? 'w2' : d <= 30 ? 'm1' : '';
}
function rnSeenClear(r) { r.alertSeen = {}; }
function rnAlerts() {
  const me = rnWho() || 'me';
  return rnSorted().filter(r => { const s = rnStage(r); return s && (r.alertSeen || {})[me] !== s; });
}
function rnAlertText(r) {
  const d = rnDays(r);
  return d < 0 ? `<span class="red">Expired ${-d} day${d === -1 ? '' : 's'} ago</span> · still showing every day until it’s renewed`
    : d <= 14 ? `<span class="red">Moved into Due soon</span> · ${d === 0 ? 'expires today' : d + ' day' + (d === 1 ? '' : 's') + ' left'}`
    : `<span class="amb">Moved into Coming up</span> · ${d} days left`;
}
async function rnGotIt(list) {
  const me = rnWho() || 'me';
  list.forEach(r => { (r.alertSeen ||= {})[me] = rnStage(r); });
  await saveDb(); drawNav(route());
}
function rnAlertWin() {
  const w = eqWin('🔔 Reminders', () => {
    const al = rnAlerts(), ap = typeof pendingApprovals === 'function' ? pendingApprovals().length : 0;
    return `${al.length ? `<div class="eq-nh">🛡️ Insurance & Licenses</div>${al.map(r => `<div class="row"><div class="row-main click" data-action="rnOpen" data-id="${r.id}"><div class="row-t">${esc(r.name)}</div><div class="row-s">${rnAlertText(r)}</div></div>
        <button class="btn sm" data-action="rnOpen" data-id="${r.id}">Open</button><button class="btn sm ok" data-rn-got="${r.id}">✓ Got it</button></div>`).join('')}
        ${al.length > 1 ? `<button class="btn" style="margin-top:8px" data-rn-got="all">✓ Got it on all ${al.length}</button>` : ''}` : '<div class="empty">✓ No insurance or license reminders.</div>'}
      <div class="eq-nh" style="margin-top:14px">👤 Waiting on the owner</div>
      <div class="row click" data-go="#/approvals"><div class="row-main"><div class="row-t">Owner approvals</div><div class="row-s">${ap ? ap + ' waiting' : 'Nothing waiting'}</div></div><span class="muted">›</span></div>`;
  });
  w.bg.addEventListener('click', async e => {
    const g = e.target.closest('[data-rn-got]'); if (!g) { if (e.target.closest('[data-go]')) w.close(); return; }
    await rnGotIt(g.dataset.rnGot === 'all' ? rnAlerts() : [byId(db.renewals, g.dataset.rnGot)].filter(Boolean));
    if (!rnAlerts().length) w.close(); else w.redraw();
  });
}
// The bell: approvals + renewal reminders; with reminders waiting it opens them first
const _rnDrawNav = drawNav;
drawNav = function (rt) {
  _rnDrawNav(rt);
  const n = (typeof pendingApprovals === 'function' ? pendingApprovals().length : 0) + rnAlerts().length;
  const b = document.getElementById('bellN'); if (b) b.textContent = n || '';
};
document.addEventListener('click', e => {
  const bell = e.target.closest('.bell'); if (!bell || !rnAlerts().length) return;
  e.preventDefault(); e.stopPropagation(); rnAlertWin();
}, true);

Object.assign(actions, { rnOpen: el => rnOpen(el.dataset ? el.dataset.id : el), rnNew: () => rnNew() });
