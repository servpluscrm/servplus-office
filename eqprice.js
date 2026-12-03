// ---------- 🛠️ Equipment parts: our sites, ✨ Find the best price and the parts price sheet (owner 2026-12-03) ----------
// "Put our find best prices and price sheet like we have on the purchase request… favorite sites up at the top…
// purchase requests and equipment parts are two different things… anything in Equipment repair ends up in Equipment repair."
// So, for the machine file AND a machine part's request window:
//  - the site tabs in the top bar = Contacts → Equipment repair (section 'repair') with a website, ⭐ first; ＋ adds one there;
//  - the parts price sheet is its own list: db.eqPrices [{ id, item, vendor, price, link, note, machine, equipId, at, by }]
//    + every machine part bought with a price and a supplier; hides in db.eqPriceHides. Supplies never show here, and
//    machine parts never show on the supplies price sheet;
//  - ✨ Find the best price in the machine file's side (replaces "Our repair contacts"): pick the part, same search as purchases.
// The purchase price sheet's buttons (psAdd / psEdit / psRemove / Add website) are pointed here when the click came from
// inside an equipment window or card ([data-eq-price], psEqCtx).
const EQP_SEC = 'repair';
let psEqCtx = false;
document.addEventListener('click', e => {
  const t = e.target;
  psEqCtx = !!(t.closest?.('[data-eq-price]') || t.closest?.('.modal')?.querySelector('[data-eq-price]'));
}, true);

function eqpSites(pick) {
  const sup = norm(pick || '');
  return contacts().filter(c => c.section === EQP_SEC && c.website)
    .sort((a, b) => (norm(ctTitle(b)) === sup) - (norm(ctTitle(a)) === sup) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || ctTitle(a).localeCompare(ctTitle(b))).slice(0, 10);
}
// Browser-style tabs like the purchase window; a tab = that store's search for the part (new tab)
function eqpTabsHtml(q, pick) {
  const tabs = eqpSites(pick).map(c => {
    let host = ''; try { host = new URL(ctWebHref(c.website)).hostname; } catch (e) {}
    const ico = host ? `<img src="https://${esc(host)}/favicon.ico" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${c.important ? '⭐' : '🌐'}'}))">` : `<span>${c.important ? '⭐' : '🌐'}</span>`;
    return `<a class="pf-tab" href="${esc(purSiteSearch(c.website, q))}" target="_blank" rel="noopener" title="${esc(ctTitle(c))} · ${esc(ctWebShow(c.website))}${q ? ' · search: ' + esc(q) : ''}">${ico}<b>${esc(ctTitle(c))}</b></a>`;
  }).join('');
  return `<div class="pf-tabs" data-eq-price>${tabs}<button class="pf-tab pf-tab-add" data-pf-fav title="Add an equipment parts website (Contacts → Equipment repair)">＋${tabs ? '' : ' Add a parts website'}</button></div>`;
}
async function eqAddFav() {
  const v = await form('Add an equipment parts website', [
    { name: 'company', label: 'Store / company', required: true, list: [...new Set(db.purchases.filter(p => p.equipId).map(x => x.supplier).filter(Boolean))] },
    { name: 'website', label: 'Website', required: true, hint: 'e.g. dri-eaz.com' },
    { name: 'important', label: 'Star it', type: 'check', text: '⭐ One of our favorites (shows first)', value: true }
  ], { important: true }, { saveLabel: 'Add website', top: '<div class="hint">It’s saved in Contacts → Equipment repair.</div>' });
  if (!v) return false;
  const old = contacts().find(c => c.section === EQP_SEC && norm(ctTitle(c)) === norm(v.company));
  if (old) Object.assign(old, { website: v.website, important: !!v.important || old.important });
  else contacts().push({ id: uid(), section: EQP_SEC, company: v.company, name: '', phone: '', email: '', website: v.website, notes: '', important: !!v.important, at: Date.now(), via: 'Equipment' });
  await saveDb(); toast('✓ Website added to Equipment repair'); eqpRedraw(); return true;
}

// ----- The parts price sheet (its own list) -----
function eqPsRows() {
  return (db.purchases || []).filter(p => p.equipId && ['ordered', 'received'].includes(p.status) && Number(p.price) > 0 && p.supplier && p.item)
    .map(p => ({ p, item: p.item, group: psGroupOf(p.item), sup: p.supplier, price: Number(p.price), at: p.receivedAt || p.orderedAt || p.at || 0, real: true, eqId: p.equipId, machine: p.equipment || '' }))
    .concat((db.eqPrices || []).map(x => ({ p: { link: x.link, item: x.item, partNo: x.partNo || '' }, saved: x, eqSaved: true, item: x.item, group: psGroupOf(x.item), sup: x.vendor, price: Number(x.price), at: x.at || 0, real: true, eqId: x.equipId || '', machine: x.machine || '' })))
    .filter(r => !(db.eqPriceHides || []).some(h => h.vendor === norm(r.sup) && h.key === psKey(r.group) && r.at <= h.at));
}
const eqpRef = r => r.eqSaved ? 'e:' + r.saved.id : 'p:' + r.p.id;
function eqpVendor(name) {
  const c = contacts().find(x => x.section === EQP_SEC && norm(ctTitle(x)) === norm(name)) || contacts().find(x => norm(ctTitle(x)) === norm(name));
  return c ? `<a href="#" class="ps-vend" data-ps-contact="${c.id}" title="Open ${esc(ctTitle(c))} in Contacts">${esc(name)}</a>` : `<b>${esc(name)}</b>`;
}
const eqpBtns = r => psLink(r) + psBtn('edit', 'Edit', `data-ps-edit="${eqpRef(r)}" title="Change this price"`) + psBtn('del', 'Delete', `data-ps-rm="${eqpRef(r)}" title="Take it off the parts price sheet"`);
function eqpSameMachine(r, e) {
  if (r.eqId === e.id || (r.machine && norm(r.machine) === norm(e.name))) return true;
  const mod = norm([e.brand, e.model].filter(Boolean).join(' '));
  if (!mod || !e.model) return false;
  const m = byId(db.equipment, r.eqId) || db.equipment.find(x => norm(x.name) === norm(r.machine));
  return !!m && norm([m.brand, m.model].filter(Boolean).join(' ')) === mod;
}
async function eqPsAdd(pre = {}, from = null) {
  const vend = [...new Set([...contacts().filter(c => c.section === EQP_SEC).map(ctTitle), ...db.purchases.filter(p => p.equipId).map(x => x.supplier), ...(db.eqPrices || []).map(x => x.vendor)].filter(Boolean))];
  const parts = [...new Set([...db.purchases.filter(p => p.equipId).map(x => x.item), ...(db.eqPrices || []).map(x => x.item)].filter(Boolean))];
  const v = await form(from ? '✏️ Change part price · ' + (from.sup || '') : '➕ Add a part price', [
    { name: 'item', label: 'Part', required: true, list: parts },
    { name: 'vendor', label: 'Vendor / store', required: true, list: vend, half: true },
    { name: 'price', label: 'Price each', type: 'money', required: true, half: true },
    { name: 'partNo', label: 'Part #', half: true },
    { name: 'machine', label: 'For which machine', half: true, list: db.equipment.map(e => e.name), hint: 'Optional' },
    { name: 'link', label: 'Website for this part', hint: 'Paste the page where it can be ordered. The vendor is saved in Contacts → Equipment repair.' },
    { name: 'note', label: 'Note', hint: 'Optional: shipping, in stock…' }
  ], { item: pre.item || '', vendor: pre.vendor || '', price: pre.price ?? '', partNo: pre.partNo || '', machine: pre.machine || '', link: pre.link || '', note: pre.note || '' },
  { saveLabel: from ? 'Save change' : 'Save price', top: from?.p?.id ? '<div class="hint">This price came from a part that was bought. The part stays in the history; your new price is shown from now on.</div>' : '', check: x => Number(x.price) > 0 ? '' : 'Put a price above $0' });
  if (!v) return false;
  const who = window.officeCloud?.name?.() || 'Office';
  const m = db.equipment.find(e => norm(e.name) === norm(v.machine));
  const rec = { item: v.item, vendor: v.vendor, price: Number(v.price), partNo: v.partNo || '', machine: v.machine || '', equipId: m?.id || '', link: v.link || '', note: v.note || '', at: Date.now(), by: who };
  if (from?.eqSaved) Object.assign(from.saved, rec);
  else {
    if (from?.p?.id && (norm(from.sup) !== norm(v.vendor) || !psSame(from.item, v.item))) eqpHide(from.sup, from.item);
    (db.eqPrices ||= []).push({ id: uid(), ...rec });
  }
  const host = psHost(v.link || '');
  const c = contacts().find(x => x.section === EQP_SEC && norm(ctTitle(x)) === norm(v.vendor));
  if (!c) contacts().push({ id: uid(), section: EQP_SEC, company: v.vendor, name: '', phone: '', email: '', website: host, notes: '', important: false, at: Date.now(), via: 'Parts price sheet' });
  else if (!c.website && host) c.website = host;
  await saveDb(); toast(c ? '✓ Part price saved' : '✓ Part price saved · ' + v.vendor + ' added to Equipment repair'); psChanged(); eqpRedraw();
  return true;
}
function eqpHide(vendor, item) {
  const key = psKey(psGroupOf(item));
  db.eqPrices = (db.eqPrices || []).filter(x => !(norm(x.vendor) === norm(vendor) && psKey(psGroupOf(x.item)) === key));
  (db.eqPriceHides ||= []).push({ id: uid(), vendor: norm(vendor), key, at: Date.now(), by: window.officeCloud?.name?.() || 'Office' });
}

// The supplies price sheet's functions, pointed at the parts list when the click came from an equipment place
const _eqpPsAdd = psAdd; psAdd = function (pre = {}, from = null) { return psEqCtx || from?.eqSaved || from?.p?.equipId ? eqPsAdd(pre, from) : _eqpPsAdd(pre, from); };
const _eqpRowOf = psRowOf; psRowOf = function (ref) {
  const [k, id] = String(ref).split(':');
  if (k === 'e') { const x = byId(db.eqPrices || [], id); return x && { saved: x, eqSaved: true, item: x.item, sup: x.vendor, price: x.price, link: x.link, note: x.note, partNo: x.partNo, machine: x.machine }; }
  const r = _eqpRowOf(ref); if (r?.p?.equipId) Object.assign(r, { partNo: r.p.partNo || '', machine: r.p.equipment || '' }); return r;
};
const _eqpEdit = psEdit; psEdit = async function (ref) { const r = psRowOf(ref); if (r && (r.eqSaved || r.p?.equipId)) return eqPsAdd({ item: r.item, vendor: r.sup, price: r.price, link: r.link, note: r.note || '', partNo: r.partNo || '', machine: r.machine || '' }, r); return _eqpEdit(ref); };
const _eqpRemove = psRemove; psRemove = async function (ref) {
  const r = psRowOf(ref); if (!r || !(r.eqSaved || r.p?.equipId)) return _eqpRemove(ref);   // a parts row: decided by the row, not by the click (the "are you sure" click comes from outside)
  if (!(await sure('Take this off the parts price sheet?', [`${esc(r.sup)} · ${esc(r.item)} · ${money(r.price)}`, r.p?.id ? 'The part itself stays in the history. If it’s bought from them again, it comes back.' : ''].filter(Boolean), 'Remove'))) return false;
  eqpHide(r.sup, r.item); await saveDb(); toast('Removed from the parts price sheet'); psChanged(); eqpRedraw(); return true;
};
const _eqpRows = psRows; psRows = function () { return _eqpRows().filter(r => !r.p?.equipId); };   // machine parts stay off the supplies price sheet
const _eqpSaved = psSaved; psSaved = function (p, r) { return p.equipId ? (db.eqPrices || []).some(x => norm(x.vendor) === norm(r.store) && Number(x.price) === Number(r.price) && psSame(x.item, p.item)) : _eqpSaved(p, r); };
const _eqpFavs = purFavs; purFavs = function (p) { return p.equipId ? eqpSites(p.supplier) : _eqpFavs(p); };
const _eqpAddFav = purAddFav; purAddFav = function () { return psEqCtx ? eqAddFav() : _eqpAddFav(); };
const _eqpTabs = purTabsHtml; purTabsHtml = function (p) { return p.equipId ? eqpTabsHtml([p.partNo, p.item].filter(Boolean).join(' '), p.supplier) : _eqpTabs(p); };
// A machine part's request window: every vendor price for this part from the PARTS price sheet
const _eqpReq = psRequestHtml; psRequestHtml = function (p) {
  if (!p.equipId) return _eqpReq(p);
  const all = eqPsRows().filter(r => psSame(r.item, p.item));
  const rows = psLatest(all, r => norm(r.sup));
  const names = [...new Set(all.map(r => r.item))].filter(x => norm(x) !== norm(p.item));
  const head = `<div class="ps-h"><span class="ps-hl">💲 Parts price sheet · ${esc(p.item)}${names.length ? ` <span class="muted small">(also “${names.map(esc).join('”, “')}”)</span>` : ''}</span><button class="btn sm ps-add" data-ps-add>➕ Add price</button></div>`;
  if (!rows.length) return `<div class="ps-card" data-eq-price>${head}<div class="empty">No vendor prices for this part yet. Press ➕ Add price, or it fills in by itself once it’s bought with a price and a supplier.</div></div>`;
  const low = Math.min(...rows.map(r => r.price));
  return `<div class="ps-card" data-eq-price>${head}<table class="ps-tbl"><tr><th>Vendor</th><th>Part as we called it</th><th>Price each</th><th>When</th><th></th></tr>
    ${rows.sort((a, b) => a.price - b.price).map(r => `<tr><td>${eqpVendor(r.sup)}${r.price === low && rows.length > 1 ? ' <span class="ps-best">Cheapest</span>' : ''}${r.machine ? `<div class="muted small">for ${esc(r.machine)}</div>` : ''}</td>
      <td class="muted">${[...r.names].map(esc).join(', ')}</td><td>${psPrice(r)}</td><td class="muted small">${fmtWhen(r.at)}${r.n > 1 && !r.saved ? ` · ${r.n} times` : ''}</td>
      <td><div class="ps-acts">${psBtn('fill', 'Auto fill', `data-ps-use="${eqpRef(r)}" title="Put this vendor, price and link in the request"`)}${eqpBtns(r)}</div></td></tr>`).join('')}</table></div>`;
};
// A repair contact's page: what they charge for each part
const _eqpContact = psContactHtml; psContactHtml = function (c) {
  if (c.section !== EQP_SEC) return _eqpContact(c);
  const rows = psLatest(eqPsRows().filter(r => norm(r.sup) === norm(ctTitle(c))), r => psKey(r.group));
  const head = `<div class="ps-h"><span class="ps-hl">💲 ${esc(ctTitle(c))} parts price sheet</span><button class="btn sm ps-add" data-ps-add-vendor>➕ Add price</button></div>`;
  if (!rows.length) return `<div class="ps-card" data-eq-price>${head}<div class="empty">No part prices from ${esc(ctTitle(c))} yet. Press ➕ Add price to put in what they charge.</div></div>`;
  return `<div class="ps-card" data-eq-price>${head}<table class="ps-tbl"><tr><th>Part</th><th>Price each</th><th>Last time</th><th></th></tr>
    ${rows.sort((a, b) => a.item.localeCompare(b.item)).map(r => `<tr><td><b>${esc(r.item)}</b>${r.machine ? ` <span class="muted small">· for ${esc(r.machine)}</span>` : ''}</td><td>${psPrice(r)}</td><td class="muted small">${fmtWhen(r.at)}</td><td><div class="ps-acts">${eqpBtns(r)}</div></td></tr>`).join('')}</table></div>`;
};

// ----- The machine file's side: ✨ Find the best price + 💲 Parts price sheet -----
const EQP = new Map();   // per machine while the CRM is open: { item, busy, ask }
const eqpSides = new Set();
function eqpRedraw() { eqpSides.forEach(s => s.box?.isConnected ? s.redraw() : eqpSides.delete(s)); if (typeof eqRedrawAll === 'function') eqRedrawAll(); }
function eqpParts(e) { return db.purchases.filter(p => p.equipId === e.id && eqIsOpen(e) && ['pending', 'approved', 'owner'].includes(p.status) && !p.sent); }
function eqpState(e) {
  let s = EQP.get(e.id);
  if (!s) { s = { item: e.priceCheck?.item || eqpParts(e)[0]?.item || '', busy: '', ask: null }; EQP.set(e.id, s); }
  return s;
}
function eqpPart(e, item) { return eqpParts(e).find(p => psSame(p.item, item)) || db.purchases.filter(p => p.equipId === e.id && psSame(p.item, item)).pop(); }
// The part as the price search sees it (same server as purchases, with the machine as "equipment")
function eqpAsP(e, s) {
  const part = eqpPart(e, s.item);
  return { id: 'eqp_' + e.id, equipId: e.id, item: s.item, partNo: part?.partNo || '', qty: Number(part?.qty) || 1, supplier: part?.supplier || '', link: part?.link || '', note: part?.note || '',
    equipment: [e.name, e.brand, e.model, e.kind].filter(Boolean).join(' · '), priceInfo: e.priceCheck?.item && psSame(e.priceCheck.item, s.item) ? e.priceInfo || '' : '' };
}
function eqpQuery(e, item) { return [e.brand, e.model, item || (e.brand || e.model ? '' : e.kind)].filter(Boolean).join(' '); }
function eqpSideHtml(e) {
  const s = eqpState(e), busy = s.busy;
  const pc = e.priceCheck?.at && s.item && psSame(e.priceCheck.item, s.item) ? e.priceCheck : null;
  const info = e.priceCheck && s.item && psSame(e.priceCheck.item, s.item) ? e.priceInfo : '';
  const names = [...new Set([...eqpParts(e).map(p => p.item), ...db.purchases.filter(p => p.equipId === e.id).map(p => p.item), ...(db.eqPrices || []).filter(x => x.equipId === e.id).map(x => x.item)].filter(Boolean))];
  const open = eqpParts(e);
  const chips = open.length ? `<div class="eqp-chips">${open.map(p => `<button class="eqp-chip${psSame(p.item, s.item) ? ' on' : ''}" data-eqp-pick="${esc(p.item)}">📦 ${esc(p.item)}</button>`).join('')}</div>` : '';
  const ai = `<div class="pf-ai eqp-ai"><div class="pf-h">✨ Find the best price</div>
    <label class="eqp-what"><span>Which part</span><input data-eqp-item value="${esc(s.item)}" placeholder="Part name or part #" list="eqpList_${e.id}" autocomplete="off"><datalist id="eqpList_${e.id}">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>${chips}
    ${info && !s.ask && !busy ? `<div class="pf-info"><b>📝 What you told it:</b> ${esc(info)}</div>` : ''}
    ${busy === 'check' ? '<div class="pf-busy">🤔 Checking if it knows enough to find the right part…</div>'
    : busy ? `<div class="pf-busy">🔎 Looking near us and online${busy === 'deep' ? ' (deeper look)' : ''}… this takes about 20–40 seconds.</div>`
    : s.ask ? `<div class="pf-ask"><div class="pf-askh">Before it searches, it needs to know:</div>
      ${s.ask.questions.map((q, i) => `<label class="pf-q"><span>${esc(q.q)}</span><input data-eqp-ans="${i}" placeholder="${esc(q.hint || 'Type the answer, or leave it empty')}" autocomplete="off"></label>`).join('')}
      <div class="pf-aib"><button class="btn pri" data-eqp-go="answers">🔎 Search with these answers</button><button class="btn sm" data-eqp-go="anyway">Search anyway</button><button class="btn sm" data-eqp-go="cancel">Cancel</button></div></div>`
    : pc ? `<div class="pf-aibody eqp-body">${pc.summary ? `<div class="pf-ais">${esc(pc.summary)}</div>` : ''}
      ${(pc.results || []).map((r, i) => (r.url ? `<a class="pf-res" href="${esc(r.url)}" target="_blank" rel="noopener">` : `<div class="pf-res pf-nolink">`) + `<div><b>${esc(r.store || '')}</b>${r.where === 'local' ? ' <span class="pill grn">near us</span>' : ' <span class="pill blu">online</span>'}${r.best ? ' <span class="pill amb">best</span>' : ''}
        <div class="small">${[r.price !== '' && r.price != null ? money(r.price) + ' each' : 'price not shown', r.shipping, r.delivery, r.stock].filter(Boolean).map(esc).join(' · ')}</div>${r.note ? `<div class="small muted">${esc(r.note)}</div>` : ''}</div>${r.url ? '<span>↗</span></a>' : '<span class="muted small">no link</span></div>'}
        <button class="pf-use" data-eqp-use="${i}" title="Put this store, price and link on the part request">⤴ ${eqpPart(e, s.item) && eqpParts(e).includes(eqpPart(e, s.item)) ? 'Use this on the part request' : 'Request this part'}</button>
        ${Number(r.price) > 0 ? (psSaved({ equipId: e.id, item: s.item }, r) ? '<div class="pf-kept">✓ On the parts price sheet</div>' : `<button class="pf-keep" data-eqp-keep="${i}">+ Save this price to the parts price sheet</button>`) : ''}`).join('') || '<div class="small muted">No prices to save from this search. Try the site tabs at the top.</div>'}
      <div class="pf-aim">Checked ${fmtWhen(pc.at)}${pc.by ? ' by ' + esc(pc.by) : ''} · cost ${pc.cost != null ? '$' + Number(pc.cost).toFixed(2) : '—'}${pc.deep ? ' · deeper look' : ''}. Prices and stock can change: check the page before buying.</div></div>
      <div class="pf-reply"><textarea data-eqp-said rows="2" placeholder="Answer it or add details (model, size, part #)…"></textarea></div>
      <div class="pf-aib"><button class="btn sm" data-eqp-ai="quick">↻ Search again · ~6¢</button><button class="btn sm" data-eqp-ai="deep">🔍 Dig deeper · ~20¢</button></div>`
    : `<div class="small">Near us (Portland / Vancouver) and online, with shipping and delivery. It knows the machine (${esc([e.brand, e.model].filter(Boolean).join(' ') || e.kind || e.name)}).</div>
      <div class="pf-reply"><textarea data-eqp-said rows="2" placeholder="Optional: part #, size, what it does… (it will ask if it needs more)"></textarea></div>
      <div class="pf-aib"><button class="btn pri" data-eqp-ai="quick">✨ Search · about 6¢</button><button class="btn sm" data-eqp-ai="deep">🔍 Deeper · ~20¢</button></div>`}</div>`;
  return `<div class="eqp" data-eq-price>${ai}</div>`;
}
// 💲 Parts price sheet = a full-width table under the machine file's two columns, like the purchase window's price sheet
// (owner 2026-12-03, from their picture): this machine's parts (and machines of the same brand + model), cheapest per part first
function eqpSheetHtml(e) {
  const s = eqpState(e);
  const rows = eqPsRows().filter(r => eqpSameMachine(r, e) || (s.item && psSame(r.item, s.item)));
  const groups = new Map();
  psLatest(rows, r => psKey(r.group) + '|' + norm(r.sup)).forEach(r => { const k = psKey(r.group); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const head = `<div class="ps-h"><span class="ps-hl">💲 Parts price sheet · ${esc(e.name)}</span><button class="btn sm ps-add" data-ps-add>➕ Add price</button></div>`;
  if (!groups.size) return `<div class="ps-card eqp-ps" data-eq-price>${head}<div class="empty">No part prices for this machine yet. Press ➕ Add price, save one from ✨ Find the best price, or it fills in by itself once a part is bought with a price and a supplier.</div></div>`;
  const list = [...groups.values()].sort((a, b) => (psSame(b[0].item, s.item) ? 1 : 0) - (psSame(a[0].item, s.item) ? 1 : 0) || a[0].item.localeCompare(b[0].item));
  return `<div class="ps-card eqp-ps" data-eq-price>${head}<table class="ps-tbl"><tr><th>Part</th><th>Vendor</th><th>Price each</th><th>When</th><th></th></tr>
    ${list.map(g => { const low = Math.min(...g.map(r => r.price)); return g.sort((a, b) => a.price - b.price).map(r => `<tr><td><b>${esc(r.item)}</b>${r.machine && norm(r.machine) !== norm(e.name) ? `<div class="muted small">for ${esc(r.machine)}</div>` : ''}</td>
      <td>${eqpVendor(r.sup)}${r.price === low && g.length > 1 ? ' <span class="ps-best">Cheapest</span>' : ''}</td><td>${psPrice(r)}</td><td class="muted small">${fmtWhen(r.at)}${r.n > 1 && !r.saved ? ` · ${r.n} times` : ''}</td>
      <td><div class="ps-acts">${psBtn('fill', 'Order this', `data-eqp-order="${eqpRef(r)}" title="Put this vendor, price and link on the part request"`)}${eqpBtns(r)}</div></td></tr>`).join(''); }).join('')}</table></div>`;
}
const _eqpFile = eqFileHtml;
eqFileHtml = function (e) { return _eqpFile(e) + `<div class="eqp-psbox">${eqpSheetHtml(e)}</div>`; };
// Put a vendor + price + link on the open part request (asks first), or ask for the part if there is none
async function eqpUse(e, item, vals) {
  const p = eqpParts(e).find(x => psSame(x.item, item));
  if (!p) return eqPartNew(e, { item, ...vals });
  const lines = [`📦 <b>${esc(p.item)}</b>`, vals.supplier ? 'From ' + esc(vals.supplier) : '', Number(vals.price) > 0 ? money(vals.price) + ' each' : '', vals.link ? esc(ctWebShow(vals.link)) : ''].filter(Boolean);
  if (!(await sure('Put this on the part request?', lines, 'Yes, put it on'))) return;
  Object.assign(p, { supplier: vals.supplier || p.supplier, ...(Number(vals.price) > 0 ? { price: Number(vals.price) } : {}), link: vals.link || p.link || '' });
  await saveDb(); render(); toast('✓ On the part request · press 🛒 Order part to buy it');
}
function eqpSide(e) {
  const side = {
    html: () => eqpSideHtml(e),
    wire: (box, fm, sd) => {
      side.box = box; side.redraw = () => {
        const f = document.activeElement, k = f && box.contains(f) && (f.matches('[data-eqp-item]') ? 'item' : f.matches('[data-eqp-said]') ? 'said' : '');
        const said = box.querySelector('[data-eqp-said]')?.value || '', sel = k ? [f.selectionStart, f.selectionEnd] : null;
        sd();
        const n = box.querySelector('[data-eqp-said]'); if (n && said) n.value = said;
        if (k) { const x = box.querySelector(k === 'item' ? '[data-eqp-item]' : '[data-eqp-said]'); if (x) { x.focus(); try { x.setSelectionRange(sel[0], sel[1]); } catch (er) {} } }
      };
      eqpSides.add(side);
      if (box.dataset.eqpWired) return; box.dataset.eqpWired = '1';
      box.addEventListener('input', ev => { if (ev.target.matches('[data-eqp-item]')) { eqpState(e).item = ev.target.value; eqpTabsDraw(box, e); } });
      box.addEventListener('change', ev => { if (ev.target.matches('[data-eqp-item]')) side.redraw(); });
      box.addEventListener('click', async ev => {
        const s = eqpState(e), t = ev.target;
        if (await psClick(ev, { item: s.item, machine: e.name })) return side.redraw();
        const pk = t.closest('[data-eqp-pick]'); if (pk) { s.item = pk.dataset.eqpPick; s.ask = null; eqpTabsDraw(box, e); return side.redraw(); }
        const us = t.closest('[data-eqp-use]');
        if (us) { ev.preventDefault(); ev.stopPropagation(); const r = (e.priceCheck?.results || [])[+us.dataset.eqpUse]; if (r) await eqpUse(e, s.item, { supplier: r.store, price: Number(r.price) > 0 ? Number(r.price) : '', link: r.url || '' }); return side.redraw(); }
        const kp = t.closest('[data-eqp-keep]');
        if (kp) { const r = (e.priceCheck?.results || [])[+kp.dataset.eqpKeep]; if (r) await eqPsAdd({ item: s.item, vendor: r.store, price: r.price, link: r.url || '', machine: e.name, partNo: eqpPart(e, s.item)?.partNo || '', note: [r.note, r.shipping, r.delivery, r.stock].filter(Boolean).join(' · ') }); return; }
        const od = t.closest('[data-eqp-order]');
        if (od) { const r = psRowOf(od.dataset.eqpOrder); if (r) await eqpUse(e, r.item, { supplier: r.sup, price: r.price, link: r.link || '', partNo: r.partNo || '' }); return side.redraw(); }
        const run = async deep => {
          s.ask = null; s.busy = deep ? 'deep' : 'quick'; side.redraw();
          const fake = eqpAsP(e, s); await purPriceCheck(fake, deep);
          if (fake.priceCheck) { e.priceCheck = { item: s.item, ...fake.priceCheck }; await saveDb(); }
          s.busy = ''; side.redraw();
        };
        const a = t.closest('[data-eqp-ai]');
        if (a && !s.busy) {
          if (!s.item.trim()) { toast('Type which part first.'); box.querySelector('[data-eqp-item]')?.focus(); return; }
          const said = box.querySelector('[data-eqp-said]')?.value.trim();
          const same = e.priceCheck?.item && psSame(e.priceCheck.item, s.item);
          if (!same) { e.priceInfo = ''; e.priceCheck = { item: s.item, results: [], at: 0 }; }
          if (said) e.priceInfo = [e.priceInfo, said].filter(Boolean).join(' · ').slice(0, 600);
          if (said || !same) await saveDb();
          const deep = a.dataset.eqpAi === 'deep';
          s.busy = 'check'; side.redraw(); const qs = await purPriceQuestions(eqpAsP(e, s)); s.busy = '';
          if (qs.length) { s.ask = { deep, questions: qs }; side.redraw(); box.querySelector('[data-eqp-ans]')?.focus(); return; }
          return run(deep);
        }
        const g = t.closest('[data-eqp-go]');
        if (g && s.ask) {
          if (g.dataset.eqpGo === 'cancel') { s.ask = null; return side.redraw(); }
          if (g.dataset.eqpGo === 'answers') {
            const said = s.ask.questions.map((q, i) => { const v = box.querySelector(`[data-eqp-ans="${i}"]`)?.value.trim(); return v ? `${q.q.replace(/\?$/, '')}: ${v}` : ''; }).filter(Boolean).join(' · ');
            if (said) { e.priceInfo = [e.priceInfo, said].filter(Boolean).join(' · ').slice(0, 600); await saveDb(); }
          }
          return run(s.ask.deep);
        }
      });
    }
  };
  return side;
}
// The tabs search for the part being priced (else the machine's brand + model)
function eqpTabsDraw(inside, e) {
  const head = inside.closest('.modal')?.querySelector('.modal-head'); if (!head) return;
  const html = eqpTabsHtml(eqpQuery(e, eqpState(e).item));
  const old = head.querySelector('.pf-tabs');
  if (old) old.outerHTML = html; else head.querySelector('h3')?.insertAdjacentHTML('afterend', html);
}
// The machine file opens with the sites on top and the price tools beside it (instead of "Our repair contacts")
const _eqpOpen = eqOpen;
eqOpen = function (id, partId) {
  const e = byId(db.equipment, id); if (!e) return _eqpOpen(id, partId);
  const keep = ctSidePanel, side = eqpSide(e);
  ctSidePanel = (sec, o) => sec === 'repair' ? side : keep(sec, o);
  let r; try { r = _eqpOpen(id, partId); } finally { ctSidePanel = keep; }
  const w = [...eqWins].pop();
  if (w?.bg) {
    w.bg.querySelector('.modal')?.classList.add('eqp-win');
    const box = w.bg.querySelector('.modal-side'); if (box) eqpTabsDraw(box, e);
    w.bg.querySelector('.modal-body')?.addEventListener('click', async ev => {
      if (!ev.target.closest('.eqp-psbox')) return;
      if (await psClick(ev, { item: eqpState(e).item, machine: e.name })) return w.redraw();
      const od = ev.target.closest('[data-eqp-order]');
      if (od) { const r = psRowOf(od.dataset.eqpOrder); if (r) await eqpUse(e, r.item, { supplier: r.sup, price: r.price, link: r.link || '', partNo: r.partNo || '' }); w.redraw(); }
    });
    w.bg.addEventListener('click', async ev => { if (ev.target.closest('.pf-tabs [data-pf-fav]')) { ev.stopPropagation(); await eqAddFav(); eqpTabsDraw(box, e); } }, true);
    const rd = w.redraw; w.redraw = () => { rd(); if (box?.isConnected && !box.contains(document.activeElement)) { side.redraw?.(); eqpTabsDraw(box, e); } };
  }
  return r;
};
