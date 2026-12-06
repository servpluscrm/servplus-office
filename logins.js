/* 👥 Logins (owner 2026-12-06: "I want to be able to edit the logins" like ServPlus Dispatch's Settings → 👥 Logins).
   A card on Settings, owner only: everyone on office_staff with their login (a phone number = <10 digits>@servplus.crm,
   same login as ServPlus Dispatch), when they last signed in, 🔐 if 2-step is on. + Add a person / Edit (name, login,
   new password) / Remove (asks). Everything goes through the Edge Function office-logins (the admin key lives there). */
const LG_OWNERS = ['emergencyservicellc@gmail.com', '9713342238@servplus.crm'];
const LG = { list: null, err: '' };
const lgOwner = () => LG_OWNERS.includes(String(window.officeCloud?.me?.() || '').toLowerCase());
const lgShow = e => { const m = String(e || '').match(/^(\d{10})@servplus\.crm$/i); return m ? `(${m[1].slice(0, 3)}) ${m[1].slice(3, 6)}-${m[1].slice(6)}` : e; };

function lgCardHtml() {
  if (!window.officeCloud || !lgOwner()) return '';
  // Stacked rows (owner 2026-12-06: the table spilled out of the narrow Settings column)
  const rows = LG.list ? LG.list.map(s => `<div class="lg-row">
      <div class="lg-who"><b>${esc(s.name || '—')}</b><span>${esc(lgShow(s.email))}</span>
        <small class="${s.hasLogin ? 'muted' : 'lg-need'}">${s.hasLogin ? (s.lastSignIn ? 'Last signed in ' + new Date(s.lastSignIn).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never signed in yet') : '⚠ No password yet: Edit and pick one'}${s.mfa ? ' · 🔐 2-step' : ''}</small></div>
      <div class="lg-acts"><button class="btn sm" data-lg="edit" data-email="${esc(s.email)}">✏️ Edit</button>${s.email.toLowerCase() === String(window.officeCloud.me()).toLowerCase() ? '' : `<button class="btn sm red" data-lg="del" data-email="${esc(s.email)}">Remove</button>`}</div></div>`).join('')
    : `<div class="muted">${LG.err ? '⚠ ' + esc(LG.err) : 'Loading…'}</div>`;
  return `<div class="card" id="lgCard" data-lay-def="5">${cardHead('👥', 'Logins')}
    <div class="muted small" style="margin-bottom:8px">Who can open the Office CRM. A login can be a phone number (the same one they use for ServPlus Dispatch) or an email.</div>
    <div class="lg-list">${rows}</div>
    <button class="btn" style="margin-top:10px" data-lg="add">+ Add a person</button></div>`;
}
async function lgLoad() {
  if (!lgOwner()) return;
  const r = await window.officeCloud.invoke('office-logins', { action: 'list' });
  if (r?.error) { LG.err = /not found|404|Failed to send/i.test(r.error) ? 'The office-logins helper isn’t set up on Supabase yet.' : r.error; LG.list = null; }
  else { LG.err = ''; LG.list = r.staff || []; }
  // only the inside: the box keeps the size and place the Settings page gave it (layout.js)
  const c = document.getElementById('lgCard'); if (!c) return;
  const t = document.createElement('div'); t.innerHTML = lgCardHtml();
  const grip = [...c.children].filter(x => /lay-/.test(x.className));   // the move / resize handles layout.js added
  c.innerHTML = t.firstElementChild.innerHTML; grip.forEach(x => c.appendChild(x));
}
async function lgEdit(email) {
  const s = email ? LG.list?.find(x => x.email === email) : null;
  const v = await form(s ? 'Edit login · ' + (s.name || lgShow(s.email)) : '+ Add a person', [
    { name: 'name', label: 'Name', required: true },
    { name: 'login', label: 'Phone number or email', required: true, hint: 'A phone number signs in the same way as ServPlus Dispatch.' },
    { name: 'pass', label: s ? 'New password (empty = keep it)' : 'Password', type: 'password', hint: 'At least 10 characters. Tell them, they can type it when they sign in.' },
  ], { name: s?.name || '', login: s ? lgShow(s.email) : '' }, { saveLabel: s ? 'Save' : 'Add' });
  if (!v) return;
  const to = clLoginEmail(v.login);
  if (!to.includes('@')) return toast('Type a 10-digit phone number or an email.');
  if (!s && !v.pass) return toast('Pick a password for the new login.');
  if (v.pass && v.pass.length < 10) return toast('The password needs at least 10 characters.');
  const lines = [`Name: <b>${esc(v.name)}</b>`, `Signs in with: <b>${esc(lgShow(to))}</b>`];
  if (s && s.email !== to) lines.push(`Their login changes from ${esc(lgShow(s.email))}`);
  if (v.pass) lines.push(s ? 'Their password changes' : 'With the password you typed');
  if (!(await sure(s ? 'Save these changes?' : 'Add this person?', lines, s ? 'Yes, save' : 'Yes, add them'))) return;
  const r = await window.officeCloud.invoke('office-logins', { action: 'save', email: to, name: v.name.trim(), password: v.pass || '', old: s?.email || '' });
  if (r?.error) return toast('⚠ ' + r.error);
  toast(s ? '✓ Saved' : '✓ ' + v.name + ' can sign in now');
  lgLoad();
}
async function lgDel(email) {
  const s = LG.list?.find(x => x.email === email); if (!s) return;
  if (!(await sure('Remove ' + (s.name || lgShow(email)) + '?', ['They can’t open the Office CRM any more.', 'Their login here is deleted (ServPlus Dispatch is not changed).', 'Nothing they put in is removed.'], 'Remove', { red: true }))) return;
  const r = await window.officeCloud.invoke('office-logins', { action: 'delete', email });
  if (r?.error) return toast('⚠ ' + r.error);
  toast('Removed'); lgLoad();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-lg]'); if (!b) return;
  if (b.dataset.lg === 'add') lgEdit('');
  else if (b.dataset.lg === 'edit') lgEdit(b.dataset.email);
  else if (b.dataset.lg === 'del') lgDel(b.dataset.email);
});
const _lgHtml = views.management.html, _lgAfter = views.management.after;
views.management.html = function () { return _lgHtml.apply(this, arguments) + lgCardHtml(); };
views.management.after = function () { _lgAfter?.apply(this, arguments); lgLoad(); };
