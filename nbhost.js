/* 📒 Office Notebook, Office CRM side (owner 2026-12-06). notebook.js is the SAME file as in ServPlus Dispatch (copy it
   over when it changes). The notes live in ServPlus Dispatch's database: this CRM reads them every 15 s and saves each
   change through office-link → the ServPlus CRM's crm-office-link (actions nbList / nbPut / nbPeople). A copy is kept
   on this computer (localStorage office-nb) so the page opens at once and the stickies stay on screen without signal.
   Page #/notebook replaces the old "Dispatch Updates" and "Company Meetings" menu items (their old data stays). */
const NBO = (() => { let k = {}; try { k = JSON.parse(localStorage.getItem('office-nb') || '{}'); } catch { /* none */ }
  return { notes: k.notes || [], people: k.people || [], jobs: k.jobs || [], jobsAt: 0, base: {}, busy: false, err: '', at: k.at || 0 }; })();
NBO.notes.forEach(n => { NBO.base[n.id] = JSON.stringify(n); });
const nbKeep = () => { try { localStorage.setItem('office-nb', JSON.stringify({ notes: NBO.notes, people: NBO.people, jobs: NBO.jobs, at: NBO.at })); } catch { /* full: pictures */ } };
const NB_OWNERS = ['emergencyservicellc@gmail.com'];
async function nbPull() {
  if (!window.officeCloud?.invoke) { NBO.err = 'This computer isn’t online, so the Office Notebook can’t reach ServPlus Dispatch.'; return; }
  if (NBO.busy || document.hidden) return;
  NBO.busy = true;
  try {
    const wantJobs = Date.now() - NBO.jobsAt > 600e3;
    const r = await window.officeCloud.invoke('office-link', { action: 'nbList', jobs: wantJobs });
    if (r?.error) throw new Error(r.error);
    NBO.notes = (r.notes || []).filter(Boolean); NBO.people = r.people || [];
    if (r.jobs) { NBO.jobs = r.jobs; NBO.jobsAt = Date.now(); }
    NBO.base = {}; NBO.notes.forEach(n => { NBO.base[n.id] = JSON.stringify(n); });
    NBO.err = ''; NBO.at = Date.now(); nbKeep();
  } catch (e) { NBO.err = e.message || String(e); }
  finally { NBO.busy = false; }
  NB.draw?.();
  nbNavCount();
}
function nbNavCount() {
  const n = NB.count?.() || 0, a = document.querySelector('#nav a[href="#/notebook"]'); if (!a) return;
  let b = a.querySelector('.nav-n'); if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'nav-n'; a.appendChild(b); }
  if (b.textContent !== String(n)) b.textContent = n;
}
window.NBHOST = {
  app: 'office',
  me: () => window.officeCloud?.name?.() || '',
  isOwner: () => NB_OWNERS.includes(String(window.officeCloud?.me?.() || '').toLowerCase()),
  list: () => NBO.notes,
  async save(n) {
    if (!window.officeCloud?.invoke) throw new Error('This computer isn’t online.');
    // what changed since the last copy from the server: entries taken out and my own "Done" taken back
    const old = NBO.base[n.id] ? JSON.parse(NBO.base[n.id]) : null;
    const removed = old ? (old.entries || []).map(e => e.id).filter(id => !(n.entries || []).some(e => e.id === id)) : [];
    const me = NBHOST.me(), undone = old && (old.done || {})[me] && !(n.done || {})[me] ? me : '';
    const i = NBO.notes.findIndex(x => x.id === n.id); if (i >= 0) NBO.notes[i] = n; else NBO.notes.push(n);
    const r = await window.officeCloud.invoke('office-link', { action: 'nbPut', note: n, removed, undone });
    if (r?.error) throw new Error(r.error);
    const j = NBO.notes.findIndex(x => x.id === n.id); if (r.note && j >= 0) NBO.notes[j] = r.note;
    NBO.base[n.id] = JSON.stringify(r.note || n); nbKeep(); nbNavCount();
  },
  people: () => NBO.people,
  async savePeople(list) {
    const r = await window.officeCloud?.invoke('office-link', { action: 'nbPeople', list });
    if (!r || r.error) throw new Error(r?.error || 'This computer isn’t online.');
    NBO.people = list; nbKeep();
  },
  jobs: () => NBO.jobs,
  openJob: () => toast('📁 Open this job in ServPlus Dispatch.'),
  async ask(o) {
    const root = document.getElementById('modalRoot'); if (root) root.style.cssText = 'position:relative;z-index:2147483600';
    return (await ask(o.title, o.html || '', [{ label: o.no || 'Go back', value: false }, { label: o.yes || 'Yes', cls: 'pri', value: true }])) === true;
  },
  toast: m => toast(m),
  phone: () => matchMedia('(max-width: 700px)').matches,
  canFloat: () => !!window.officeCloud && !document.body.classList.contains('req-page'),
};
views.notebook = {
  html: () => (NBO.err ? `<div class="card" style="border-left:4px solid #f59e0b;margin-bottom:12px">⚠ ${esc(NBO.err)}${NBO.at ? ` Showing the copy from ${esc(new Date(NBO.at).toLocaleString())}.` : ''}</div>` : '') + NB.pageHtml(),
  after: () => { NB.wirePage(document.getElementById('main')); if (Date.now() - NBO.at > 5000) nbPull(); }
};
setInterval(nbPull, 15000);
setTimeout(nbPull, 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) nbPull(); });
// 🗒️ Sticky note widget on the Dashboard (owner 2026-12-06): a post-it with Action / Urgent / Info / General tabs on top
// (notebook.js NB.widgetHtml / NB.wireWidget), a normal movable box (layout.js), 3 columns wide to start
const _nbDash = views.dashboard.html;
views.dashboard.html = function () { return _nbDash.apply(this, arguments) + '<div class="card nb-wcard" data-lay="Sticky note" data-lay-def="4">' + NB.widgetHtml() + '</div>'; };
const _nbDashAfter = views.dashboard.after;
views.dashboard.after = function () { _nbDashAfter?.apply(this, arguments); NB.wireWidget(document.getElementById('main')); };
