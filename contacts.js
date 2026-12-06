/* 👤 Contacts = the office phone book, in SECTIONS (owner 2026-11-30, picked Option 1 "tabs across the top, a card per
   company"): Employees, Suppliers, Vendors, Equipment repair, Company insurance, Government, Mechanics, plus
   "From emails" for contacts saved from an email that haven't been put in a section yet.
   db.contacts = [{ id, section, company, name (= point of contact), phone, email, website, notes, important, at, via }].
   Sections live in db.settings.contactSections = [{ key, label, ico }] (rename / add there later; nothing is built in
   but the defaults). Older contacts (2026-11-25) had no section: they go to "From emails" (migrated on load).
   A card shows company, point of contact, number, email, website and a short preview of what they're involved in.
   Tapping a card opens their CONTACT FILE (owner 2026-11-30: "you should be able to click on the contact and see all
   the repairs he's done and for what trucks"): their details + everything in the CRM where their company or name
   comes up (ctInvolved): truck repairs (At mechanic shop, quotes, work logged by hand, requests they made), bills,
   shop purchases, equipment, renewals, owner approvals, jobsite receipts, filed emails / documents, calendar items,
   time off, employee requests. Each line opens that record. Matching is by whole words of the company name and the
   contact's name (3+ letters), so "Les Schwab" finds "Les Schwab Tires" but not "Lessons".
   Saving from an email: the email check window shows "👤 Save contact" (email.js calls ctMailLine). */

const CT_SECTIONS = [
  { key: 'employees', label: 'Employees', ico: '👥' },
  { key: 'suppliers', label: 'Suppliers', ico: '📦' },
  { key: 'vendors', label: 'Vendors', ico: '🧾' },
  { key: 'repair', label: 'Equipment repair', ico: '🛠️' },
  { key: 'insurance', label: 'Company insurance', ico: '🛡️' },
  { key: 'government', label: 'Government', ico: '🏛️' },
  { key: 'mechanics', label: 'Mechanics', ico: '🔧' }
];
const CT_EMAIL = { key: 'email', label: 'From emails', ico: '📧' };

const _ctMig = migrate;
migrate = function () {
  _ctMig();
  db.contacts ||= [];
  db.settings.contactSections ||= CT_SECTIONS.map(s => ({ ...s }));
  for (const c of db.contacts) if (!c.section) c.section = 'email';
};

function contacts() { return db.contacts ||= []; }
function ctSections() { return (db.settings?.contactSections || CT_SECTIONS); }
function ctSec(key) { return ctSections().find(s => s.key === key) || (key === 'email' ? CT_EMAIL : { key, label: key || 'Other', ico: '👤' }); }
function ctTitle(c) { return c.company || c.name || c.email || 'Contact'; }
// A name anywhere in the CRM (supplier, vendor, shop) opens that contact's whole file when there is one (owner 2026-12-01)
function ctFind(name) { const k = norm(name); if (!k) return null; return contacts().find(c => norm(c.company) === k || norm(c.name) === k) || null; }
function ctFileLink(name) { const c = ctFind(name); return c ? `<a href="#" class="ct-link" data-action="ctOpen" data-id="${c.id}" title="Open their file">${esc(name)} 📇</a>` : esc(name || ''); }
function ctFileTop(name) { const c = ctFind(name); return c ? `<div class="ct-top"><a href="#" data-action="ctOpen" data-id="${c.id}">📇 Open ${esc(ctTitle(c))}’s file</a></div>` : ''; }
const CT_FREE_MAIL = /^(gmail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|me|mac|comcast|proton|protonmail|att|sbcglobal|verizon|frontier|centurylink)$/i;
function ctEmailOf(s) { return ((String(s || '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0] || '').toLowerCase(); }
function ctByEmail(email) { email = ctEmailOf(email); return email ? contacts().find(c => ctEmailOf(c.email) === email) : null; }
function ctPhoneFmt(p) { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || '').trim(); }
function ctWebHref(w) { w = String(w || '').trim(); return !w ? '' : /^https?:\/\//i.test(w) ? w : 'https://' + w; }
function ctWebShow(w) { return String(w || '').trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, ''); }
// Emails we filed from this person
function ctMails(c) {
  const e = ctEmailOf(c.email); if (!e) return [];
  return (db.docs || []).filter(d => d.kind === 'email' && (d.fromEmail || ctEmailOf((String(d.text || '').match(/^From:.*$/m) || [''])[0])) === e).sort((a, b) => b.at - a.at);
}
// What an email tells us about its sender
function ctGuessFromMail(mail) {
  const email = ctEmailOf(mail.from);
  let name = String(mail.from || '').replace(/<[^>]*>/g, '').replace(/["']/g, '').trim();
  if (!name || /@/.test(name)) name = '';
  const dom = (email.split('@')[1] || '').split('.');
  const base = dom.length > 1 ? dom[dom.length - 2] : '';
  let company = base && !CT_FREE_MAIL.test(base) ? spCap(base.replace(/[-_]/g, ' ')) : '';
  // A signature line right under their name often has the company: "Sarah Lane\nLane Policy Agency"
  const lines = String(mail.body || '').split('\n').map(l => l.trim()).filter(Boolean);
  const first = name.split(' ')[0];
  const at = first ? lines.map(l => l.toLowerCase()).lastIndexOf(first.toLowerCase()) : -1;
  const at2 = at < 0 && name ? lines.findIndex(l => l.toLowerCase() === name.toLowerCase()) : at;
  const sig = at2 >= 0 ? lines.slice(at2 + 1, at2 + 4).find(l => !/[\d@]|^(sent from|thanks|thank you)/i.test(l) && l.length < 50) : '';
  if (sig) company = sig;
  const tail = lines.slice(-12).join('\n');
  const ph = (tail.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/) || [])[0] || '';
  const web = base && !CT_FREE_MAIL.test(base) ? email.split('@')[1] : '';
  if (!name) name = mail.signer || (typeof emSigName === 'function' ? emSigName(mail.body) : '');
  if (!name && company) name = company;
  return { name, company, email, phone: ph ? ctPhoneFmt(ph) : '', website: web };
}

function ctFields(sec) {
  const cos = [...new Set(contacts().map(c => c.company).filter(Boolean))].sort();
  const secs = ctSections().map(s => [s.key, `${s.ico} ${s.label}`]);
  if (sec === 'email' || contacts().some(c => c.section === 'email')) secs.push(['email', `${CT_EMAIL.ico} ${CT_EMAIL.label} (not sorted yet)`]);
  return [
    { name: 'section', label: 'Section', type: 'select', options: secs },
    { name: 'company', label: 'Company name', list: cos, hint: 'For an employee, leave it empty and type their name below.' },
    { name: 'name', label: 'Point of contact', placeholder: 'Who you talk to there' },
    { name: 'phone', label: 'Number', type: 'tel', half: true },
    { name: 'email', label: 'Email', type: 'email', half: true },
    { name: 'website', label: 'Website', placeholder: 'lesschwab.com' },
    { name: 'address', label: 'Address', placeholder: 'Street, city (where to pick things up)' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
    { name: 'important', label: 'Important', type: 'check', text: '⭐ Mark as important (shows first)' }
  ];
}
function ctLine(v) { return [esc(v.company || v.name) + (v.important ? ' ⭐' : ''), v.company && v.name ? 'Contact: ' + esc(v.name) : '', v.phone ? esc(ctPhoneFmt(v.phone)) : '', v.email ? esc(v.email) : '', v.website ? esc(ctWebShow(v.website)) : '', esc(ctSec(v.section).label)].filter(Boolean).join(' · '); }
function ctCheck(v, self) {
  if (!v.company && !v.name) return 'Type the company name or the point of contact';
  const e = ctEmailOf(v.email);
  if (v.email && !e) return 'That email doesn’t look right';
  const twin = e && contacts().find(c => c !== self && ctEmailOf(c.email) === e);
  return twin ? `${ctTitle(twin)} already has that email` : '';
}
async function ctNew(pre = {}) {
  const start = { section: pre.section || (ctTab && ctTab !== 'all' ? ctTab : pre.via === 'email' ? 'email' : ctSections()[0]?.key), ...pre };
  const v = await form('👤 New contact', ctFields(start.section), start, { check: v => ctCheck(v) }); if (!v) return null;
  if (!(await sure('Save this contact?', [ctLine(v)]))) return null;
  const c = { id: uid(), ...v, phone: ctPhoneFmt(v.phone), at: Date.now(), via: pre.via || '' };
  contacts().push(c); await saveDb(); toast('✓ Contact saved'); render();
  return c;
}
async function ctEdit(id) {
  const c = byId(contacts(), id); if (!c) return false;
  const v = await form('✏️ ' + ctTitle(c), ctFields(c.section), c, { check: v => ctCheck(v, c), onDelete: async () => {
    if (!(await sure('Delete this contact?', [ctLine(c), 'Nothing they are involved in is deleted (bills, repairs, emails stay).'], 'Delete'))) return false;
    db.contacts = contacts().filter(x => x !== c); await saveDb(); render(); document.getElementById('ctFile')?.remove(); return true;
  } });
  if (!v) return false;
  const oldName = ctTitle(c), newName = ctTitle({ ...c, ...v }), renamed = c.section === 'suppliers' && norm(oldName) !== norm(newName);
  const linked = renamed ? (db.prices || []).filter(x => norm(x.vendor) === norm(oldName)).length + (db.purchases || []).filter(x => norm(x.supplier) === norm(oldName)).length : 0;
  if (!(await sure('Save these changes?', [ctLine(v), ...(linked ? [`🔗 ${linked} price${linked > 1 ? 's' : ''} and purchase requests from “${esc(oldName)}” will use the new name “${esc(newName)}”.`] : [])]))) return false;
  Object.assign(c, v, { phone: ctPhoneFmt(v.phone) });
  if (renamed) {   // one supplier everywhere (owner 2026-12-02: "connect all of these things together"): its prices and purchase requests follow the new name
    (db.prices || []).forEach(x => { if (norm(x.vendor) === norm(oldName)) x.vendor = newName; });
    (db.priceHides || []).forEach(h => { if (h.vendor === norm(oldName)) h.vendor = norm(newName); });
    (db.purchases || []).forEach(x => { if (norm(x.supplier) === norm(oldName)) x.supplier = newName; });
  }
  await saveDb(); render(); toast('✓ Saved'); if (typeof psChanged === 'function') psChanged();
  return true;
}

// ---------- Where they come up in the CRM ----------
function ctTerms(c) {
  return [...new Set([c.company, c.name].map(norm).filter(t => t.replace(/\s/g, '').length >= 3))];
}
function ctHit(terms, ...texts) {
  if (!terms.length) return false;
  const hay = ' ' + texts.map(norm).join(' ') + ' ';
  return terms.some(t => hay.includes(' ' + t + ' '));
}
const ctDay = s => s ? fmtDay(s, true) : '';
const ctMoney = n => n !== '' && n != null && !isNaN(n) ? money(n) : '';
// Every place the CRM mentions them, as groups of clickable lines: { key, ico, label, items: [{ title, sub, day, sort, open }] }
function ctInvolved(c) {
  const T = ctTerms(c), email = ctEmailOf(c.email), groups = [];
  const add = (key, ico, label, items) => { if (items.length) groups.push({ key, ico, label, items: items.sort((a, b) => String(b.sort || '').localeCompare(String(a.sort || ''))) }); };
  const S = s => String(s || '');
  // 🔧 Truck repairs: shop that did it / quoted it, work logged by hand, requests they made
  const reps = [];
  for (const r of db.truckReqs || []) {
    const truck = trKey(r.truck), quotes = typeof tfQuotes === 'function' ? tfQuotes(r.quote) : [];
    const shopHit = ctHit(T, r.mech?.shop), quoteHit = quotes.find(q => ctHit(T, q.shop));
    const whoHit = ctHit(T, r.who), noteHit = !shopHit && !quoteHit && !whoHit && ctHit(T, r.request, r.doneNote, r.mech?.notes);
    if (!shopHit && !quoteHit && !whoHit && !noteHit) continue;
    const what = (r.status === 'done' && r.doneNote ? r.doneNote : r.request) || 'Repair';
    const state = r.status === 'done' ? '✓ Done' : r.status === 'repair' ? '🔧 At the shop now' : 'Open';
    const role = shopHit ? (r.status === 'done' ? 'Did the repair' : 'Repair shop') : quoteHit ? `Gave a quote${quoteHit.amt !== '' && quoteHit.amt != null ? ' ' + money(quoteHit.amt) : ''}` : whoHit ? 'Asked for it' : 'Mentioned';
    const cost = r.status === 'done' ? ctMoney(r.cost) : ctMoney(r.mech?.actualCost);
    const day = r.status === 'done' && r.doneAt ? ymd(new Date(r.doneAt)) : r.mech?.dropOff || ymd(new Date(r.at || Date.now()));
    reps.push({ truck, title: `🚚 Truck ${esc(truck)} · ${esc(tfFirst(what))}`, sub: [role, state, cost, r.mileage ? Number(numParse(r.mileage)).toLocaleString() + ' mi' : ''].filter(Boolean).join(' · '), day, sort: day, open: () => tfOpen(tfKeyOf(r.truck)) });
  }
  for (const t of db.trucks || []) for (const s of t.service || []) {
    if (!ctHit(T, s.by, s.what, s.note)) continue;
    reps.push({ truck: trKey(t.num), title: `🚚 Truck ${esc(trKey(t.num))} · ${esc(s.what || 'Service')}`, sub: ['Work logged', ctMoney(s.cost), s.miles ? Number(numParse(s.miles)).toLocaleString() + ' mi' : ''].filter(Boolean).join(' · '), day: s.date, sort: s.date, open: () => tfOpen(t.id) });
  }
  if (reps.length) {
    const per = {}; reps.forEach(x => per[x.truck] = (per[x.truck] || 0) + 1);
    const g = { key: 'repairs', ico: '🔧', label: 'Truck repairs', items: reps.sort((a, b) => String(b.sort).localeCompare(String(a.sort))),
      head: 'Trucks: ' + Object.entries(per).sort((a, b) => b[1] - a[1]).map(([k, n]) => `Truck ${esc(k)}${n > 1 ? ` (${n})` : ''}`).join(' · ') };
    groups.push(g);
  }
  // 🛠️ Equipment: the machine's notes / brand, parts bought for it from them
  add('equipment', '🛠️', 'Equipment', (db.equipment || []).filter(e => ctHit(T, e.note, e.brand, e.repairShop))
    .map(e => ({ title: esc(e.name), sub: [e.kind, EQUIP_STATUS?.[e.status]?.label, e.note].filter(Boolean).map(esc).join(' · '), sort: '', open: () => eqOpen(e.id) })));
  // 🛒 Shop purchases: bought from them (supplier), asked by them, or mentioned
  add('purchases', '🛒', 'Shop purchases', (db.purchases || []).filter(p => ctHit(T, p.supplier, p.by, p.note, p.link))
    .map(p => { const day = p.receivedAt ? ymd(new Date(p.receivedAt)) : p.orderedAt ? ymd(new Date(p.orderedAt)) : p.at ? ymd(new Date(p.at)) : '';
      return { title: `${esc(p.item)}${p.qty > 1 ? ' × ' + p.qty : ''}`, sub: [ctHit(T, p.supplier) ? 'Supplier' : ctHit(T, p.by) ? 'Asked by them' : 'Mentioned', p.equipment ? 'for ' + esc(p.equipment) : '', ctMoney(p.price ? p.price * (p.qty || 1) : ''), esc(p.status || '')].filter(Boolean).join(' · '), day, sort: day, open: () => purOpen(p.id) }; }));
  // 🧾 Bills
  add('bills', '🧾', 'Bills', (db.bills || []).filter(b => ctHit(T, b.vendor, b.what, b.note))
    .map(b => ({ title: `${esc(b.vendor)}${b.what ? ' · ' + esc(b.what) : ''}`, sub: [ctMoney(b.amount), b.paidAt ? 'Paid ' + fmtWhen(b.paidAt) : 'Not paid', b.repeat === 'monthly' ? 'Every month' : ''].filter(Boolean).join(' · '), day: b.due, sort: b.due, open: () => billOpen(b.id) })));
  // 🛡️ Renewals (insurance, licenses…)
  add('renewals', '🛡️', 'Insurance & licenses', (db.renewals || []).filter(r => ctHit(T, r.name, r.contact, r.note))
    .map(r => ({ title: esc(r.name), sub: [ctHit(T, r.contact) ? 'Who to call to renew' : '', 'Expires ' + ctDay(r.expires), ctMoney(r.cost)].filter(Boolean).join(' · '), day: r.expires, sort: r.expires, open: () => rnOpen(r.id) })));
  // 👤 Owner approvals
  add('approvals', '👤', 'Owner approvals', (db.approvals || []).filter(a => ctHit(T, a.title, a.detail))
    .map(a => { const day = a.askedAt ? ymd(new Date(a.askedAt)) : ''; return { title: esc(a.title || 'Approval'), sub: [ctMoney(a.amount), esc(a.status || '')].filter(Boolean).join(' · '), day, sort: day, open: () => apReview(a.id) }; }));
  // 🧾 Jobsite receipts
  add('receipts', '🧾', 'Jobsite receipts', (db.receipts || []).filter(r => ctHit(T, r.store, r.what))
    .map(r => ({ title: `${esc(r.store || 'Receipt')}${r.what ? ' · ' + esc(r.what) : ''}`, sub: ctMoney(r.amount), day: r.date, sort: r.date, open: () => r.docId ? docOpen(r.docId) : null })));
  // 📧 Emails and filed documents
  add('docs', '📧', 'Emails & documents', (db.docs || []).filter(d => (email && d.kind === 'email' && (d.fromEmail || ctEmailOf((S(d.text).match(/^From:.*$/m) || [''])[0])) === email) || ctHit(T, d.title, d.name, d.vendor))
    .map(d => { const day = d.at ? ymd(new Date(d.at)) : ''; return { title: esc(d.title || d.name || 'Document'), sub: d.kind === 'email' ? 'Email' : 'Document', day, sort: day, open: () => docOpen(d.id) }; }));
  // 📅 Calendar items
  add('events', '📅', 'Calendar', (db.events || []).filter(e => ctHit(T, e.text))
    .map(e => ({ title: esc(e.text), sub: e.done ? '✓ Done' : '', day: e.date, sort: e.date, open: () => { document.getElementById('ctFile')?.remove(); location.hash = '#/dashboard'; } })));
  // 🌴 Time off (employees) + 🙋 employee requests
  add('timeoff', '🌴', 'Time off & backups', (db.timeOff || []).filter(t => ctHit(T, t.who, t.backup, t.note))
    .map(t => ({ title: `${esc(t.who)} · ${fmtDay(t.from)} – ${fmtDay(t.to)}`, sub: ctHit(T, t.who) ? 'Time off' : 'Backup', day: t.from, sort: t.from, open: () => { document.getElementById('ctFile')?.remove(); location.hash = '#/calendar'; } })));
  add('staffreqs', '🙋', 'Employee requests', (db.staffReqs || []).filter(r => ctHit(T, r.name, ...Object.values(r.values || {}).map(S)))
    .map(r => { const day = r.at ? ymd(new Date(r.at)) : ''; return { title: `${esc(r.type || 'Request')} · ${esc(r.name || '')}`, sub: r.seen ? '' : 'New', day, sort: day, open: () => actions.srOpen?.({ dataset: { id: r.id } }) }; }));
  return groups;
}
function ctPreview(groups) {
  return groups.map(g => `${g.ico} ${g.items.length} ${esc(g.label.toLowerCase())}`).join(' · ');
}

// ---------- The contact file ----------
let ctFileItems = [];
function ctOpen(id) {
  const c = byId(contacts(), id); if (!c) return;
  document.getElementById('ctFile')?.remove();
  const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'ctFile'; bg.dataset.id = id;
  bg.addEventListener('click', async e => {
    if (e.target === bg || e.target.closest('[data-ctf-x]')) return bg.remove();
    if (e.target.closest('[data-ctf-edit]')) { if (await ctEdit(id)) ctDrawFile(); return; }
    if (e.target.closest('[data-ps-add-vendor]')) { const c = byId(contacts(), id); if (c && await psAdd({ vendor: ctTitle(c) })) ctDrawFile(); return; }
    if (await psClick(e)) return ctDrawFile();
    const go = e.target.closest('[data-ctf-go]');
    if (go) { const it = ctFileItems[+go.dataset.ctfGo]; it?.open?.(); }
  });
  modalRoot().appendChild(bg); ctDrawFile(); purGroupSync();
}
function ctDrawFile() {
  const bg = document.getElementById('ctFile'); if (!bg) return;
  const c = byId(contacts(), bg.dataset.id); if (!c) return bg.remove();
  const sec = ctSec(c.section), groups = ctInvolved(c);
  ctFileItems = [];
  const row = (ico, label, val) => val ? `<div class="ctf-kv"><span>${ico} ${label}</span><span>${val}</span></div>` : '';
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  bg.innerHTML = `<div class="modal ctf" role="dialog">
    <div class="modal-head"><button class="modal-x" data-ctf-x title="Back">‹</button><h3>${sec.ico} ${esc(ctTitle(c))}${c.important ? ' ⭐' : ''}</h3>
      <button class="btn sm" data-ctf-edit>✏️ Edit</button><button class="modal-x" data-ctf-x>✕ Close</button></div>
    <div class="modal-body">
      <div class="ctf-info"><div class="ctf-sec">${esc(sec.label)}</div>
        ${row('🏢', 'Company', c.company ? esc(c.company) : '')}
        ${row('👤', 'Point of contact', c.name && c.name !== c.company ? esc(c.name) : '')}
        ${row('📞', 'Number', c.phone ? `<a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}">${esc(ctPhoneFmt(c.phone))}</a>` : '')}
        ${row('✉️', 'Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '')}
        ${row('📍', 'Address', c.address ? `<a href="${esc(mapHref(c.address))}" target="_blank" rel="noopener">${esc(c.address)}</a>` : '')}
        ${row('🌐', 'Website', c.website ? `<a href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener">${esc(ctWebShow(c.website))}</a>` : '')}
        ${c.notes ? `<div class="ctf-notes">${esc(c.notes)}</div>` : ''}</div>
      <h4 class="ctf-h">What they’re involved in <span class="pill gry">${total}</span></h4>
      ${groups.length ? groups.map(g => `<div class="ctf-group"><div class="ctf-gh">${g.ico} ${esc(g.label)} <span class="pill gry">${g.items.length}</span></div>
        ${g.head ? `<div class="ctf-ghead">${g.head}</div>` : ''}
        ${g.items.map(it => { const i = ctFileItems.push(it) - 1; return `<button class="ctf-item" data-ctf-go="${i}"><span class="ctf-it"><b>${it.title}</b>${it.sub ? `<span class="muted">${it.sub}</span>` : ''}</span><span class="ctf-day">${it.day ? ctDay(it.day) : ''} ›</span></button>`; }).join('')}</div>`).join('')
        : `<div class="empty">Nothing in the CRM mentions ${esc(ctTitle(c))} yet. When their name is on a repair, bill, purchase, renewal or email, it shows up here.</div>`}
      ${psContactHtml(c)}
      <div class="hint" style="margin-top:10px">Found by their company name${c.name && c.company ? ' and point of contact' : ''} wherever it is typed in the CRM. Tap a line to open it.</div>
    </div></div>`;
}

// ---------- The page ----------
let ctQ = '', ctTab = 'all';
views.contacts = {
  html() {
    const q = norm(ctQ), all = contacts(), qd = ctQ.replace(/\D/g, '');
    const tabs = [{ key: 'all', label: 'All', ico: '' }, ...ctSections(), ...(all.some(c => c.section === 'email') ? [CT_EMAIL] : []), { key: 'star', label: 'Important', ico: '⭐' }];
    if (!tabs.some(t => t.key === ctTab)) ctTab = 'all';
    const inTab = c => ctTab === 'all' || (ctTab === 'star' ? c.important : c.section === ctTab);
    const count = t => all.filter(c => t.key === 'all' || (t.key === 'star' ? c.important : c.section === t.key)).length;
    const list = all.filter(c => inTab(c) && (!q || norm([c.company, c.name, c.email, c.phone, c.website, c.notes, ctSec(c.section).label].join(' ')).includes(q) || (qd.length > 2 && String(c.phone || '').replace(/\D/g, '').includes(qd))))
      .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b)));
    const card = c => {
      const sec = ctSec(c.section), prev = ctPreview(ctInvolved(c));
      return `<div class="ct-card sec-${esc(c.section)} ${c.important ? 'imp' : ''}" data-action="ctOpen" data-id="${c.id}">
        <div class="ct-top"><b>${esc(ctTitle(c))}</b><button class="ct-star ${c.important ? 'on' : ''}" data-ct-star="${c.id}" title="${c.important ? 'Important · tap to unmark' : 'Mark as important'}">⭐</button></div>
        ${ctTab === 'all' || ctTab === 'star' ? `<div class="ct-l ct-sec">${sec.ico} ${esc(sec.label)}</div>` : ''}
        ${c.company && c.name && c.name !== c.company ? `<div class="ct-l muted">Contact: ${esc(c.name)}</div>` : ''}
        ${c.phone ? `<div class="ct-l">📞 <a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}" data-stop>${esc(ctPhoneFmt(c.phone))}</a></div>` : ''}
        ${c.email ? `<div class="ct-l">✉️ <a href="mailto:${esc(c.email)}" data-stop>${esc(c.email)}</a></div>` : ''}
        ${c.website ? `<div class="ct-l">🌐 <a href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener" data-stop>${esc(ctWebShow(c.website))}</a></div>` : ''}
        ${c.address ? `<div class="ct-l">📍 <a href="${esc(mapHref(c.address))}" target="_blank" rel="noopener" data-stop>${esc(c.address)}</a></div>` : ''}
        <div class="ct-inv ${prev ? '' : 'none'}">${prev || 'Nothing in the CRM yet'}</div>
      </div>`;
    };
    const cur = tabs.find(t => t.key === ctTab);
    return `<div class="page-head"><h1>👤 Contacts</h1><button class="btn pri" data-action="ctNew">+ Add contact</button></div>
      <div class="ct-tabs">${tabs.map(t => `<button class="ct-tab ${t.key === ctTab ? 'on' : ''}" data-ct-tab="${t.key}">${t.ico ? t.ico + ' ' : ''}${esc(t.label)} <span>${count(t)}</span></button>`).join('')}</div>
      <div class="ct-bar"><input data-ct-q placeholder="Search company, contact, number, email or website" value="${esc(ctQ)}"></div>
      <div class="card ct-group">${cardHead(cur.ico || '👤', esc(cur.key === 'all' ? 'All contacts' : cur.label), `<span class="pill gry">${list.length}</span>`)}
        ${list.length ? `<div class="ct-grid">${list.map(card).join('')}</div>`
          : `<div class="empty">${all.length && (q || ctTab !== 'all') ? (q ? 'No one matches that.' : `No ${esc(cur.label.toLowerCase())} yet. Tap “+ Add contact”.`) : 'No contacts yet. Add one, or tap “👤 Save contact” when you bring in an email.'}</div>`}</div>`;
  },
  after() {
    const q = document.querySelector('[data-ct-q]');
    q?.addEventListener('input', () => { ctQ = q.value; const pos = q.selectionStart; render(); const n = document.querySelector('[data-ct-q]'); n?.focus(); n?.setSelectionRange(pos, pos); });
  }
};
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-ct-tab]');
  if (t) { ctTab = t.dataset.ctTab; return render(); }
  const s = e.target.closest('[data-ct-star]');
  if (s) {
    e.stopPropagation(); e.preventDefault();
    const c = byId(contacts(), s.dataset.ctStar); if (!c) return;
    c.important = !c.important; await saveDb(); render();
    toast(c.important ? `⭐ ${ctTitle(c)} marked important` : `${ctTitle(c)} is no longer marked important`);
  }
}, true);
Object.assign(actions, { ctNew: () => ctNew(), ctOpen: el => ctOpen(el.dataset.id) });

// ---------- In the email check window (email.js) ----------
let ctMailCur = null;
function ctMailLine(mail) {
  ctMailCur = mail;
  const c = ctByEmail(mail.from);
  if (c) return `<div class="ct-mailline" data-ct-mailline>👤 <a href="#" data-ct-mailopen="${c.id}"><b>${esc(c.name || ctTitle(c))}</b></a>${c.company ? ' · ' + esc(c.company) : ''}${c.important ? ' <span class="pill amb">⭐ Important</span>' : ''} <span class="muted small">· in Contacts</span></div>`;
  if (!ctEmailOf(mail.from)) return '';
  return `<div class="ct-mailline" data-ct-mailline><button class="btn sm" data-ct-mailsave>👤 Save contact</button> <span class="muted small">${esc(ctEmailOf(mail.from))} isn’t in Contacts yet</span></div>`;
}
document.addEventListener('click', async e => {
  const o = e.target.closest('[data-ct-mailopen]');
  if (o) { e.preventDefault(); return ctOpen(o.dataset.ctMailopen); }
  if (!e.target.closest('[data-ct-mailsave]') || !ctMailCur) return;
  e.preventDefault();
  const line = e.target.closest('[data-ct-mailline]');
  const c = await ctNew({ ...ctGuessFromMail(ctMailCur), via: 'email' });
  if (c && line) line.outerHTML = ctMailLine(ctMailCur);
});

// ---------- 👥 The people for what you're doing, beside a window (owner 2026-11-30) ----------
// "Put the contacts of people associated with the action we are doing… right there… click it and make the call."
// ctSidePanel('mechanics', { title, pickLabel, pick(c, fm) }) → form(..., { side }) shows that Contacts section beside
// the window: ⭐ starred first (tap ☆ to star, saves at once like on Contacts), company / point of contact, 📞 tap to call,
// ✉️ email, a "Use" button (fills the window), + Add (a new contact in that section). Reuse it for other windows.
function ctSidePanel(section, o = {}) {
  const sec = ctSec(section);
  const list = () => contacts().filter(c => c.section === section)
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b)));
  return {
    html: () => {
      const all = list();
      return `<div class="cts-head"><b>${sec.ico} ${esc(o.title || 'Our ' + sec.label.toLowerCase())}</b><button type="button" class="tf-link" data-cts-add>+ Add</button></div>
        ${all.length ? all.map(c => `<div class="cts-row${c.important ? ' star' : ''}">
          <button type="button" class="cts-star" data-cts-star="${c.id}" title="${c.important ? 'Starred: one we like (tap to unstar)' : 'Star: one we like'}">${c.important ? '⭐' : '☆'}</button>
          <div class="cts-who"><button type="button" class="cts-name" data-cts-open="${c.id}" title="Open their contact file: everything they’re involved in">${esc(ctTitle(c))} ›</button>${c.company && c.name ? `<small>${esc(c.name)}</small>` : ''}
            ${c.phone ? `<a href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ''))}" data-stop>📞 ${esc(ctPhoneFmt(c.phone))}</a>` : ''}
            ${c.website ? `<a href="${esc(ctWebHref(c.website))}" target="_blank" rel="noopener" data-stop>🌐 ${esc(ctWebShow(c.website))}</a>` : ''}
            ${c.email ? `<a href="mailto:${esc(c.email)}" data-stop>✉️ ${esc(c.email)}</a>` : ''}</div>
          ${o.pick ? `<button type="button" class="btn sm" data-cts-pick="${c.id}">${esc(o.pickLabel || 'Use')}</button>` : ''}</div>`).join('')
        : `<div class="muted small">No ${esc(sec.label.toLowerCase())} in Contacts yet. Tap + Add.</div>`}
        <div class="hint">⭐ = the ones we like best, listed first. Tap a name for their whole file, a number to call.</div>`;
    },
    wire: (box, fm, redraw) => box.onclick = async e => {
      const star = e.target.closest('[data-cts-star]'), pick = e.target.closest('[data-cts-pick]');
      const op = e.target.closest('[data-cts-open]'); if (op) return ctOpen(op.dataset.ctsOpen);
      if (star) { const c = byId(contacts(), star.dataset.ctsStar); if (c) { c.important = !c.important; await saveDb(); redraw(); } }
      else if (pick) { const c = byId(contacts(), pick.dataset.ctsPick); if (c) o.pick(c, fm); }
      else if (e.target.closest('[data-cts-add]')) { if (await ctNew({ section })) redraw(); }
    }
  };
}
