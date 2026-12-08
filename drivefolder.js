/* 📁 Office Manager folder (owner 2026-12-07: "a folder connection to Google Drive… use servpluscrm@gmail.com from our
   Dispatch CRM and just make an Office Manager file"; "I want it to sit in the Vault but we don't need a lock").
   ONE Google Drive folder, "Office Manager" at the top of servpluscrm@gmail.com's My Drive, shown inside the CRM:
   folders + files, open / preview, upload (button or drag & drop), new folder, rename, delete (to Drive's Trash), open
   in Google Drive (new tab). No Google sign-in here: office-link → ServPlus Dispatch's crm-office-link "driveToken"
   gives a Drive pass for about an hour + the folder id (the company sign-in Dispatch already keeps).
   Only this folder and what is inside it is shown. Page #/officefolder, a tile on the Vault (no master password). */

const DF = { tok: null, exp: 0, root: '', path: [], list: null, listAt: 0, busy: '', err: '', q: '', up: [] };
const DF_API = 'https://www.googleapis.com/drive/v3/files';
const DF_FOLDER = 'application/vnd.google-apps.folder';

async function dfToken(force) {
  if (!force && DF.tok && DF.exp > Date.now() + 120000) return DF.tok;
  if (!window.officeCloud?.invoke) throw new Error('The Office CRM is not online here, so Google Drive can’t be reached.');
  const r = await window.officeCloud.invoke('office-link', { action: 'driveToken' });
  if (!r || r.error || !r.access) throw new Error(r?.error || 'Google Drive did not answer.');
  DF.tok = r.access; DF.exp = r.exp || Date.now() + 50 * 60000; DF.root = r.folderId;
  if (!DF.path.length) DF.path = [{ id: r.folderId, name: 'Office Manager' }];
  return DF.tok;
}
// One Drive call; a pass that ran out is renewed once
async function dfCall(url, opts = {}, again = true) {
  const tok = await dfToken();
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + tok } });
  if (res.status === 401 && again) { DF.tok = null; return dfCall(url, opts, false); }
  if (!res.ok) { let m = res.status + ''; try { m = (await res.json()).error?.message || m; } catch {} throw new Error('Google Drive: ' + m); }
  return res;
}
const dfHere = () => DF.path[DF.path.length - 1];

async function dfLoad(force) {
  if (!force && DF.list && DF.list.folder === dfHere()?.id && Date.now() - DF.listAt < 60000) return;
  DF.busy = 'Loading…'; DF.err = ''; dfDraw();
  try {
    await dfToken();
    const here = dfHere().id, files = [];
    let page = '';
    do {
      const q = encodeURIComponent(`'${here}' in parents and trashed=false`);
      const r = await (await dfCall(`${DF_API}?q=${q}&pageSize=200&orderBy=folder,name_natural&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink,thumbnailLink,lastModifyingUser(displayName))${page ? '&pageToken=' + page : ''}`)).json();
      files.push(...(r.files || [])); page = r.nextPageToken || '';
    } while (page);
    DF.list = { folder: here, files }; DF.listAt = Date.now();
  } catch (e) { DF.err = e.message; }
  DF.busy = ''; dfDraw();
}

const dfIsFolder = f => f.mimeType === DF_FOLDER;
function dfIcon(f) {
  const m = f.mimeType || '';
  if (dfIsFolder(f)) return '📁';
  if (/^image\//.test(m)) return '🖼️';
  if (/pdf/.test(m)) return '📕';
  if (/spreadsheet|excel|csv/.test(m)) return '📊';
  if (/document|word|text/.test(m)) return '📄';
  if (/presentation|powerpoint/.test(m)) return '📽️';
  if (/^video\//.test(m)) return '🎬';
  return '📎';
}
const dfSize = n => !n ? '' : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
const dfWhen = s => { if (!s) return ''; const d = new Date(s); return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };
const dfDriveLink = id => `https://drive.google.com/drive/folders/${id}`;

views.officefolder = {
  html() {
    const crumbs = DF.path.map((p, i) => i === DF.path.length - 1 ? `<b>${esc(p.name)}</b>` : `<a href="#" data-df-crumb="${i}">${esc(p.name)}</a>`).join(' <span class="muted">›</span> ');
    return `<div class="page-head"><a class="btn sm" href="#/vault">‹ Vault</a><h1>📁 Office Manager folder</h1><span class="pill gry">Google Drive · servpluscrm@gmail.com</span></div>
      <div class="card df-card" id="dfCard">
        <div class="df-bar">
          <div class="df-crumbs">${crumbs || '<b>Office Manager</b>'}</div>
          <input class="df-search" type="search" placeholder="🔎 Search this folder" value="${esc(DF.q)}" data-df-q>
          <button class="btn" data-df-new>📁 New folder</button>
          <button class="btn pri" data-df-up>⬆ Upload files</button>
          <button class="btn" data-df-open title="Open this folder in Google Drive (new tab)">↗ Open in Drive</button>
          <button class="btn sm" data-df-reload title="Look again">↻</button>
          <input type="file" multiple hidden data-df-file>
        </div>
        <div id="dfBody"></div>
        <div class="df-drop" hidden>⬇ Drop to upload into “${esc(dfHere()?.name || 'Office Manager')}”</div>
      </div>`;
  },
  after() { dfWire(); dfDraw(); dfLoad(); }
};

function dfDraw() {
  const box = document.getElementById('dfBody'); if (!box) return;
  const up = DF.up.length ? `<div class="df-up">${DF.up.map(u => `<div>${u.err ? '⚠' : u.done ? '✓' : '⏳'} ${esc(u.name)} <span class="muted small">${esc(u.err || (u.done ? 'uploaded' : 'uploading…'))}</span></div>`).join('')}</div>` : '';
  if (DF.err) { box.innerHTML = up + `<div class="df-msg red">⚠ ${esc(DF.err)}</div>`; return; }
  if (!DF.list || DF.list.folder !== dfHere()?.id) { box.innerHTML = up + `<div class="df-msg muted">${esc(DF.busy || 'Loading…')}</div>`; return; }
  const words = DF.q.toLowerCase().split(/\s+/).filter(Boolean);
  const files = DF.list.files.filter(f => words.every(w => f.name.toLowerCase().includes(w)));
  const back = DF.path.length > 1 ? `<div class="df-row df-back" data-df-crumb="${DF.path.length - 2}"><span class="df-ico">↩</span><span class="df-name">Back to ${esc(DF.path[DF.path.length - 2].name)}</span></div>` : '';
  const rows = files.map(f => `<div class="df-row" data-df-id="${esc(f.id)}">
      <span class="df-ico">${dfIcon(f)}</span>
      <span class="df-name">${esc(f.name)}</span>
      <span class="df-meta small muted">${dfIsFolder(f) ? 'Folder' : dfSize(+f.size)}</span>
      <span class="df-meta small muted">${dfWhen(f.modifiedTime)}${f.lastModifyingUser?.displayName ? ' · ' + esc(f.lastModifyingUser.displayName) : ''}</span>
      <span class="df-acts">
        ${dfIsFolder(f) ? '' : `<button class="btn sm" data-df-dl title="Download">⬇</button>`}
        <button class="btn sm" data-df-ren title="Rename">✏️</button>
        <button class="btn sm red" data-df-del title="Delete">🗑</button>
      </span></div>`).join('');
  box.innerHTML = up + back + (rows || `<div class="df-msg muted">${words.length ? 'Nothing here matches “' + esc(DF.q) + '”.' : 'This folder is empty. Upload files or drag them here.'}</div>`)
    + (DF.busy ? `<div class="df-msg muted small">${esc(DF.busy)}</div>` : '');
}

function dfWire() {
  const card = document.getElementById('dfCard'); if (!card) return;
  const fileIn = card.querySelector('[data-df-file]');
  card.addEventListener('click', async e => {
    const t = e.target;
    const crumb = t.closest('[data-df-crumb]');
    if (crumb) { e.preventDefault(); DF.path = DF.path.slice(0, +crumb.dataset.dfCrumb + 1); DF.q = ''; rerender(); return; }
    if (t.closest('[data-df-up]')) { fileIn.click(); return; }
    if (t.closest('[data-df-reload]')) { dfLoad(true); return; }
    if (t.closest('[data-df-open]')) { const h = dfHere(); if (h) window.open(dfDriveLink(h.id), '_blank', 'noopener'); else dfToken().then(() => window.open(dfDriveLink(DF.root), '_blank', 'noopener')).catch(er => toast('⚠ ' + er.message)); return; }
    if (t.closest('[data-df-new]')) { dfNewFolder(); return; }
    const row = t.closest('[data-df-id]'); if (!row) return;
    const f = DF.list?.files.find(x => x.id === row.dataset.dfId); if (!f) return;
    if (t.closest('[data-df-dl]')) { dfDownload(f); return; }
    if (t.closest('[data-df-ren]')) { dfRename(f); return; }
    if (t.closest('[data-df-del]')) { dfDelete(f); return; }
    if (dfIsFolder(f)) { DF.path.push({ id: f.id, name: f.name }); DF.q = ''; rerender(); return; }
    dfPreview(f);
  });
  const rerender = () => { card.closest('#main') ? render() : dfDraw(); };
  card.querySelector('[data-df-q]').addEventListener('input', e => { DF.q = e.target.value; dfDraw(); });
  fileIn.addEventListener('change', () => { const fs = [...fileIn.files]; fileIn.value = ''; dfUpload(fs); });
  // Drag files from the computer onto the box
  const drop = card.querySelector('.df-drop');
  let n = 0;
  card.addEventListener('dragenter', e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) return; n++; drop.hidden = false; });
  card.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; drop.hidden = true; } });
  card.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  card.addEventListener('drop', e => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); n = 0; drop.hidden = true; dfUpload([...e.dataTransfer.files]); });
}

// Upload: Google's resumable upload (works for big files too), one at a time
async function dfUpload(files) {
  if (!files.length) return;
  const here = dfHere(); if (!here) { toast('Still connecting to Google Drive…'); return; }
  const items = files.map(f => ({ name: f.name, done: false, err: '' }));
  DF.up.push(...items); dfDraw();
  for (let i = 0; i < files.length; i++) {
    const file = files[i], it = items[i];
    try {
      const start = await dfCall('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': file.type || 'application/octet-stream' },
        body: JSON.stringify({ name: file.name, parents: [here.id] }) });
      const at = start.headers.get('Location');
      if (!at) throw new Error('Google did not start the upload');
      const put = await fetch(at, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
      if (!put.ok) throw new Error('upload failed (' + put.status + ')');
      it.done = true;
    } catch (e) { it.err = e.message; window.crmFail?.('drive', 'Office folder upload', e.message); }
    dfDraw();
  }
  const bad = items.filter(x => x.err).length;
  toast(bad ? `⚠ ${bad} of ${items.length} didn’t upload` : `✓ ${items.length} uploaded to ${here.name}`);
  setTimeout(() => { DF.up = DF.up.filter(x => !items.includes(x) || x.err); dfDraw(); }, bad ? 15000 : 4000);
  dfLoad(true);
}

async function dfNewFolder() {
  const v = await form('📁 New folder in “' + (dfHere()?.name || 'Office Manager') + '”', [{ name: 'name', label: 'Folder name', required: true }], {}, { saveLabel: 'Make the folder' });
  if (!v) return;
  try {
    await dfCall(`${DF_API}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v.name, mimeType: DF_FOLDER, parents: [dfHere().id] }) });
    toast('✓ Folder made'); dfLoad(true);
  } catch (e) { toast('⚠ ' + e.message); }
}
async function dfRename(f) {
  const v = await form('✏️ Rename', [{ name: 'name', label: dfIsFolder(f) ? 'Folder name' : 'File name', required: true }], { name: f.name }, { saveLabel: 'Rename it' });
  if (!v || v.name === f.name) return;
  try {
    await dfCall(`${DF_API}/${f.id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v.name }) });
    toast('✓ Renamed'); dfLoad(true);
  } catch (e) { toast('⚠ ' + e.message); }
}
async function dfDelete(f) {
  const ok = await sure('Delete “' + f.name + '”?', [dfIsFolder(f) ? 'The folder and everything in it go to Google Drive’s Trash.' : 'It goes to Google Drive’s Trash.', 'It can be brought back from the Trash in Google Drive for 30 days.'], '🗑 Delete');
  if (!ok) return;
  try {
    await dfCall(`${DF_API}/${f.id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    toast('🗑 Moved to Google Drive’s Trash'); dfLoad(true);
  } catch (e) { toast('⚠ ' + e.message); }
}

// The file itself (Google Docs / Sheets as PDF)
async function dfBlob(f) {
  const google = /^application\/vnd\.google-apps\./.test(f.mimeType);
  const url = google ? `${DF_API}/${f.id}/export?mimeType=application/pdf` : `${DF_API}/${f.id}?alt=media`;
  return (await dfCall(url)).blob();
}
async function dfDownload(f) {
  try {
    toast('⬇ Getting ' + f.name + '…');
    const b = await dfBlob(f);
    const a = document.createElement('a'); a.href = URL.createObjectURL(b);
    a.download = /^application\/vnd\.google-apps\./.test(f.mimeType) ? f.name + '.pdf' : f.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (e) { toast('⚠ ' + e.message); }
}
// Preview in a window: pictures, PDFs (and Google Docs as PDF), videos; anything else opens in Google Drive
async function dfPreview(f) {
  const m = f.mimeType || '', google = /^application\/vnd\.google-apps\./.test(m);
  const kind = /^image\//.test(m) ? 'img' : /^video\//.test(m) ? 'video' : (/pdf/.test(m) || google || /^text\//.test(m)) ? 'pdf' : '';
  if (!kind || +f.size > 60 * 1048576) { window.open(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, '_blank', 'noopener'); return; }
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal df-prev" role="dialog"><div class="modal-head"><button class="modal-x" data-x title="Back">‹</button><h3>${dfIcon(f)} ${esc(f.name)}</h3>
      <button class="btn sm" data-dl>⬇ Download</button><button class="btn sm" data-open>↗ Open in Drive</button><button class="modal-x" data-x>✕ Close</button></div>
      <div class="df-prev-body"><div class="df-msg muted">Loading…</div></div></div>`;
  modalRoot().appendChild(bg);
  let url = '';
  const close = () => { bg.remove(); document.removeEventListener('keydown', key); if (url) URL.revokeObjectURL(url); };
  const key = e => { if (e.key === 'Escape' && modalRoot().lastElementChild === bg) close(); };
  document.addEventListener('keydown', key);
  bg.addEventListener('click', e => {
    if (e.target === bg || e.target.closest('[data-x]')) close();
    else if (e.target.closest('[data-dl]')) dfDownload(f);
    else if (e.target.closest('[data-open]')) window.open(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, '_blank', 'noopener');
  });
  try {
    const b = await dfBlob(f);
    if (!bg.isConnected) return;
    url = URL.createObjectURL(kind === 'pdf' && !/^text\//.test(m) ? new Blob([b], { type: 'application/pdf' }) : b);
    bg.querySelector('.df-prev-body').innerHTML = kind === 'img' ? `<img src="${url}" alt="">` : kind === 'video' ? `<video src="${url}" controls autoplay></video>` : `<iframe src="${url}" title="${esc(f.name)}"></iframe>`;
  } catch (e) { bg.querySelector('.df-prev-body').innerHTML = `<div class="df-msg red">⚠ ${esc(e.message)}</div>`; }
}
