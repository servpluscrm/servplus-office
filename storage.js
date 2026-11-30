/* 🗄️ Storage plan (owner 2026-11-30: "once completed they should be shrunk down… so we can still access it but it's not
   taking up so much space or slowing things down"; picked: shrink, keep in Supabase, 90 days after it is completed).
   1. Pictures never live inside the database. Any record picture (truck request, purchase, equipment…) that is still a
      "data:image/…" text is moved into file storage ("office-files", the same place as the Smart Scan originals) right
      before saving, and the record keeps only "pic:<file id>" (picSweep, in the saveDb wrapper). Pictures sent by QR code
      arrive already moved (office-request does it). Old pictures move on the next save. Every <img> shows them through
      picAttr(v) + the filler below (fetched once, kept on this computer).
   2. Scanned originals stay FULL size while the bill / purchase is open. 90 days after it is completed (bill paid,
      purchase received, receipt / payment confirmation filed) an office computer shrinks a big photo scan (over 400 KB)
      to about 1600 px, so a 3 MB phone picture becomes ~300 KB and still reads fine (shrinkOld, once a minute after
      opening and every 6 hours, 10 at a time). PDFs, insurance / license / DMV papers and "Something else" are never
      shrunk. The doc remembers it: doc.shrunkAt, doc.fullSize. Nothing is ever deleted. */

const PIC_BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const SHRINK_AFTER = 90 * 864e5, SHRINK_MIN = 400 * 1024, SHRINK_PX = 1600;

// ---------- Showing pictures ----------
function picAttr(v) {
  v = String(v || '');
  return v.startsWith('pic:') ? `src="${PIC_BLANK}" data-pic="${esc(v.slice(4))}"` : `src="${esc(v)}"`;
}
const picUrls = new Map();
function picUrl(id) {
  if (!picUrls.has(id)) picUrls.set(id, fileGet(id).then(f => f?.blob ? URL.createObjectURL(f.blob) : null).catch(() => null));
  return picUrls.get(id);
}
function picFill(root = document) {
  root.querySelectorAll?.('img[data-pic]:not([data-pic-on])').forEach(img => {
    img.dataset.picOn = 1;
    picUrl(img.dataset.pic).then(u => { if (u) img.src = u; else { img.alt = 'Picture not on this computer'; img.title = 'Picture not on this computer yet'; picUrls.delete(img.dataset.pic); } });
  });
}
new MutationObserver(() => picFill()).observe(document.documentElement, { childList: true, subtree: true });

// ---------- 1. Pictures out of the database ----------
function picHash(s) { let h = 5381; for (let i = 0; i < s.length; i += 7) h = (h * 33 + s.charCodeAt(i)) >>> 0; return (h >>> 0).toString(36) + s.length.toString(36); }
let picSweeping = false;
async function picSweep() {
  if (!db || window.OFFICE_REQ_PAGE || picSweeping) return 0;
  picSweeping = true; let n = 0;
  try {
    for (const [list, arr] of Object.entries(db)) {
      if (!Array.isArray(arr) || list === 'qrIn') continue;
      for (const rec of arr) {
        if (!rec || typeof rec !== 'object' || !rec.id) continue;
        for (const [k, v] of Object.entries(rec)) {
          if (typeof v !== 'string' || !v.startsWith('data:image/') || v.length < 2000) continue;
          try {
            const blob = await (await fetch(v)).blob();
            const id = `pic_${rec.id}_${k}_${picHash(v)}`;           // the same on every computer: no double files
            await fileSave({ id, blob, name: 'Picture', type: blob.type, at: Date.now() });
            if (rec[k] === v) { rec[k] = 'pic:' + id; n++; }
          } catch (e) { console.warn('Office CRM: could not move a picture to storage', e); }
        }
      }
    }
  } finally { picSweeping = false; }
  return n;
}
const _stSave = saveDb;
saveDb = async function () {
  try { await picSweep(); } catch (e) { console.warn('Office CRM: picture sweep', e); }
  return _stSave.apply(this, arguments);
};

// ---------- 2. Shrink completed scans after 90 days ----------
// When the thing a scan belongs to was completed (0 = not completed, or never shrink this kind)
function docDoneAt(doc) {
  if (!doc || doc.kind === 'email' || ['renewal', 'coi', 'dmv', 'other'].includes(doc.kind)) return 0;
  const bill = (db.bills || []).find(b => b.id === doc.billId || b.docId === doc.id || b.paidDocId === doc.id);
  if (bill) return bill.paidAt || 0;
  const pur = (db.purchases || []).find(p => p.id === doc.purchaseId || p.docId === doc.id);
  if (pur) return pur.status === 'received' ? (pur.receivedAt || 0) : ['declined'].includes(pur.status) ? (pur.at || 0) : 0;
  if (['payment', 'shop_receipt', 'jobsite_receipt'].includes(doc.kind)) return doc.at || 0;
  return 0;
}
function shrinkBlob(blob) {
  return new Promise(res => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const s = Math.min(1, SHRINK_PX / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); c.toBlob(b => res(b), 'image/jpeg', 0.72);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}
let shrinking = false;
async function shrinkOld(max = 10) {
  if (!db?.docs?.length || window.OFFICE_REQ_PAGE || shrinking) return 0;
  if (typeof CL !== 'undefined' && !CL.sb && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return 0;
  shrinking = true; let n = 0, changed = false;
  try {
    const now = Date.now();
    for (const doc of db.docs) {
      if (n >= max) break;
      if (doc.shrunkAt || doc.shrinkSkip || /pdf/i.test(doc.type || '') || (doc.type && !/^image\//.test(doc.type))) continue;
      const done = docDoneAt(doc); if (!done || now - done < SHRINK_AFTER) continue;
      const f = await fileGet(doc.id); if (!f?.blob) continue;              // not reachable right now: next time
      if (f.blob.size < SHRINK_MIN) { doc.shrinkSkip = 'small'; changed = true; continue; }
      const small = await shrinkBlob(f.blob);
      if (!small) { doc.shrinkSkip = 'unreadable'; changed = true; continue; }
      if (small.size > f.blob.size * 0.8) { doc.shrinkSkip = 'no gain'; changed = true; continue; }
      await fileSave({ ...f, blob: small, type: 'image/jpeg', shrunk: true });
      Object.assign(doc, { shrunkAt: now, fullSize: f.blob.size, size: small.size, type: 'image/jpeg' });
      n++; changed = true;
    }
    if (changed) await saveDb();
  } catch (e) { console.warn('Office CRM: shrinking old scans', e); }
  finally { shrinking = false; }
  return n;
}

// ---------- Start ----------
if (!window.OFFICE_REQ_PAGE) {
  setTimeout(async () => { if (db && await picSweep()) await saveDb(); }, 20000);   // old pictures move out once
  setTimeout(() => shrinkOld(), 60000);
  setInterval(() => shrinkOld(), 6 * 3600e3);
}
