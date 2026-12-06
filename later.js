/* ⏰ Pay later / Buy later (owner 2026-12-05: "on all these bills and even purchase requests, a little pay later or
   buy later button. A pop-up asks when do you want to revisit this, plus a little note. That way we can move it on the
   calendar very easily"). ONE window: the day + a note; its Save is the check.
   Bill: its due day moves to that day for this time only (a monthly bill keeps its usual day for the next month, same as
   "Just this month" when dragged), b.later = { date, from (the first due day), note, by, at } shows in the bill file.
   Purchase request (Requested / Approved): p.later = { date, note, by, at }; it stays where it is on the board and shows
   on the master calendar that day as "⏰ Buy later: …" (Shop & Purchasing, Equipment for a machine part), draggable. */

const laterWho = () => window.officeCloud?.name?.() || 'Office';
async function laterAsk(title, q, cur) {
  const v = await form(title, [
    { name: 'date', label: q, type: 'date', required: true },
    { name: 'note', label: 'Note (optional)', type: 'textarea', hint: 'Why it waits, what to check first…' }
  ], { date: cur?.date || '', note: cur?.note || '' }, { saveLabel: 'Save · move it to that day' });
  if (!v) return null;
  if (v.date < today()) { toast('Pick today or a day after'); return laterAsk(title, q, v); }
  return v;
}

async function billLater(id) {
  const b = byId(db.bills, id); if (!b || b.paidAt) return;
  const v = await laterAsk('⏰ Pay later · ' + b.vendor, 'When do you want to pay it?', b.later);
  if (!v) return;
  const from = b.later?.from || b.due;
  if (b.repeat === 'monthly') b.usual ||= b.due;
  b.due = v.date;
  b.later = { date: v.date, from, note: v.note || '', by: laterWho(), at: Date.now() };
  await saveDb(); render(); if (typeof billRedrawWins === 'function') billRedrawWins();
  toast('⏰ Pay later · ' + fmtDay(v.date, true));
}

async function purLater(p) {
  const v = await laterAsk('⏰ Buy later · ' + p.item, 'When do you want to look at it again?', p.later);
  if (!v) return;
  p.later = { date: v.date, note: v.note || '', by: laterWho(), at: Date.now() };
  await saveDb(); render(); toast('⏰ Buy later · ' + fmtDay(v.date, true));
}
const purLaterOn = p => p.later?.date && ['pending', 'owner', 'approved'].includes(p.status);

// The bill file: a ⏰ Pay later button beside Delete + what was decided
const _laterBillFile = billFileHtml;
billFileHtml = function (b) {
  let h = _laterBillFile.apply(this, arguments);
  if (!b.paidAt) h = h.replace(`<button class="btn red" data-bl-del=`, `<button class="btn" data-bl-later="${b.id}">⏰ Pay later</button><button class="btn red" data-bl-del=`);
  if (b.later && !b.paidAt) h = h.replace('<div class="bl-site">', `<div class="later-box">⏰ <b>Pay later · ${fmtDay(b.later.date, true)}</b>${b.later.from && b.later.from !== b.later.date ? ` · was due ${fmtDay(b.later.from, true)}` : ''} · ${esc(b.later.by || '')}${b.later.note ? `<div>${esc(b.later.note)}</div>` : ''}</div><div class="bl-site">`);
  return h;
};
document.addEventListener('click', e => { const t = e.target.closest('[data-bl-later]'); if (t) { e.stopPropagation(); billLater(t.dataset.blLater); } }, true);

// The purchase request window: a ⏰ Buy later button + what was decided
const _laterPurWin = purFileWin;
purFileWin = async function (p, btns) {
  if (['pending', 'approved'].includes(p.status)) btns.unshift({ label: '⏰ Buy later', value: 'later' });
  const r = await _laterPurWin.apply(this, arguments);
  if (r === 'later') { await purLater(p); return null; }
  return r;
};
const _laterPurFile = purFileHtml;
purFileHtml = function (p) {
  const h = _laterPurFile.apply(this, arguments);
  if (!purLaterOn(p)) return h;
  return h.replace('<div class="pf-h">📄 The request</div>', `<div class="pf-h">📄 The request</div><div class="later-box">⏰ <b>Buy later · ${fmtDay(p.later.date, true)}</b> · ${esc(p.later.by || '')}${p.later.note ? `<div>${esc(p.later.note)}</div>` : ''}</div>`);
};

// On the master calendar
const _laterMcMap = mcMap;
mcMap = function (days) {
  const map = _laterMcMap.apply(this, arguments), inRange = new Set(days);
  db.purchases.filter(p => purLaterOn(p) && inRange.has(p.later.date)).forEach(p => {
    (map[p.later.date] ||= []).push({ cat: p.equipId ? 'equip' : 'shop', text: '⏰ Buy later: ' + p.item, cls: p.later.date < today() ? 'late' : '',
      attrs: `data-action="purOpen" data-id="${p.id}"`, mv: { k: 'obj', o: p.later, f: 'date' }, day: p.later.date, tip: p.later.note || '' });
  });
  return map;
};
