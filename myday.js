/* ☀️ My day (owner 2026-12-05, picked Option 1 "three sections"): a box on the Dashboard beside the master calendar.
   1. ✨ Heads up: things she may be forgetting. Worked out by the CRM itself, free (mdHeads: late bills, bills due with no
      amount, to-dos waiting 3+ days, renewals / truck papers expiring within 30 days, the owner not answering, deliveries
      that never came). "✨ Ask AI what I might be missing" sends the day's facts to office-assistant mode "myday" (Haiku,
      a fraction of a cent) for a few more short notes; kept for the day on this computer.
   2. 📅 On the calendar today: the master calendar's own tiles for today (a Friday also holds that weekend), click = file.
   3. ✅ My to-dos: her own list (db.todos = [{ id, text, at, by, doneAt }]), stays until she ticks it. Ticking / adding
      saves at once (a checklist, like My Workday); deleting asks. Done ones stay struck through until the next day. */

const MD_AI_KEY = 'office-myday-ai';
let mdShowAll = false;
const mdTodos = () => (db.todos ||= []);
// Her work day: a weekend shows the coming Monday
function mdDay() { const t = today(), w = dayOf(t).getDay(); return w === 6 ? addDays(t, 2) : w === 0 ? addDays(t, 1) : t; }
const mdAge = ts => Math.floor((dayOf(today()) - dayOf(ymd(ts))) / 86400000);
const mdNice = d => dayOf(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

// Things she may be forgetting: { text, act, lvl } (lvl 0 = red, 1 = amber)
function mdHeads() {
  const out = [], t = today(), dd = d => Math.round((dayOf(d) - dayOf(t)) / 86400000);
  db.bills.filter(b => !b.paidAt && b.due && b.due < t).forEach(b => out.push({ lvl: 0, text: `${b.vendor}${billAmt(b) != null ? ' (' + money(billAmt(b)) + ')' : ''} is ${-dd(b.due)} day${dd(b.due) === -1 ? '' : 's'} late and not marked paid.`, act: `billOpen" data-id="${b.id}` }));
  db.bills.filter(b => !b.paidAt && b.due === t && b.payHow !== 'auto').forEach(b => out.push({ lvl: 0, text: `${b.vendor} is due today${billAmt(b) == null ? ' and the amount isn’t entered' : ''}.`, act: `billOpen" data-id="${b.id}` }));
  db.bills.filter(b => !b.paidAt && b.due > t && dd(b.due) <= 3 && billAmt(b) == null).forEach(b => out.push({ lvl: 1, text: `${b.vendor} is due ${mdNice(b.due)} and the amount isn’t entered yet.`, act: `billOpen" data-id="${b.id}` }));
  mdTodos().filter(x => !x.doneAt && mdAge(x.at) >= 3).forEach(x => out.push({ lvl: 1, text: `“${x.text}” has been on your list ${mdAge(x.at)} days.`, act: '' }));
  db.renewals.filter(r => r.expires && dd(r.expires) <= 30).forEach(r => { const n = dd(r.expires);
    out.push({ lvl: n <= 7 ? 0 : 1, text: n < 0 ? `${r.name} expired ${-n} day${n === -1 ? '' : 's'} ago.` : `${r.name} expires ${n === 0 ? 'today' : 'in ' + n + ' day' + (n === 1 ? '' : 's')} (${mdNice(r.expires)}).`, act: `rnOpen" data-id="${r.id}` }); });
  (db.trucks || []).forEach(k => [['regExp', 'registration'], ['insExp', 'insurance']].forEach(([f, w]) => { const d = k[f]; if (!d || dd(d) > 30) return; const n = dd(d);
    out.push({ lvl: n <= 7 ? 0 : 1, text: `Truck ${k.num} ${w} ${n < 0 ? 'expired ' + -n + ' days ago' : 'expires ' + (n === 0 ? 'today' : 'in ' + n + ' days')}.`, act: `tfCalOpen" data-k="${k.id}` }); }));
  db.approvals.filter(a => a.status === 'pending' && a.askedAt && mdAge(a.askedAt) >= 2).forEach(a => out.push({ lvl: 1, text: `The owner hasn’t answered “${a.title}” for ${mdAge(a.askedAt)} days.`, act: `apReview" data-id="${a.id}` }));
  db.purchases.filter(p => p.status === 'ordered' && (p.eta || p.delivery) && (p.eta || p.delivery) < t).forEach(p => out.push({ lvl: 1, text: `${p.item} was due ${mdNice(p.eta || p.delivery)} and isn’t marked received.`, act: p.equipId ? `eqOpen" data-id="${p.equipId}` : `purOpen" data-id="${p.id}` }));
  return out.sort((a, b) => a.lvl - b.lvl);
}

function mdAiSaved() { try { const s = JSON.parse(localStorage.getItem(MD_AI_KEY) || 'null'); return s && s.day === today() ? s : null; } catch { return null; } }
function mdHtml() {
  const day = mdDay(), heads = mdHeads(), ai = mdAiSaved();
  const hRow = h => `<${h.act ? 'button' : 'div'} class="md-hu ${h.lvl ? '' : 'red'}" ${h.act ? `data-action="${h.act}"` : ''}>${esc(h.text)}</${h.act ? 'button' : 'div'}>`;
  const shown = mdShowAll ? heads : heads.slice(0, 4);
  const aiHtml = ai ? ai.notes.map(n => `<div class="md-hu ai"><span class="md-ai-tag">✨ AI</span>${esc(n)}</div>`).join('') : '';
  const list = mcDayList(mcMap(mcWeekendDays(day)), day, Object.fromEntries(MC_CATS.map(c => [c.key, true])));
  const todos = mdTodos().filter(x => !x.doneAt || ymd(x.doneAt) === today()).sort((a, b) => !!a.doneAt - !!b.doneAt || a.at - b.at);
  return `<div class="card md-card" data-lay="My day" data-lay-def="3">
    <div class="md-head"><h2>☀️ My day</h2><span class="muted small">${dayOf(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span></div>
    <div class="md-sec-row"><div class="md-sec">✨ Heads up</div>${(() => { const f = typeof focusOf === 'function' ? focusOf(dayOf(day).getDay()) : ''; return f ? `<button class="md-focus" data-action="calFocus" title="Today’s focus · click to change the focus days">🎯 Today’s focus: ${esc(f)}</button>` : ''; })()}</div>
    ${shown.map(hRow).join('')}${heads.length > 4 ? `<button class="md-link" data-md-more>${mdShowAll ? 'Show less' : `Show ${heads.length - 4} more`}</button>` : ''}
    ${aiHtml}${!heads.length && !ai ? '<div class="md-empty">✓ Nothing slipping right now.</div>' : ''}
    <button class="md-link" data-md-ai>${ai ? '↻ Ask AI again' : '✨ Ask AI what I might be missing'}</button><div class="md-aimsg small muted" id="mdAiMsg"></div>
    <div class="md-sec">📅 On the calendar ${day === today() ? 'today' : mdNice(day)}</div>
    <div class="mc-daylist md-cal">${list.map(it => mcChip(it, true)).join('') || '<div class="md-empty">Nothing on the calendar.</div>'}</div>
    <div class="md-sec">✅ My to-dos <span class="muted" style="font-weight:400">· stay until done</span></div>
    <div class="md-todos">${todos.map(x => `<div class="md-td ${x.doneAt ? 'done' : ''}"><label><input type="checkbox" data-md-tick="${x.id}" ${x.doneAt ? 'checked' : ''}><span>${esc(x.text)}${!x.doneAt && mdAge(x.at) >= 1 ? `<em class="md-age ${mdAge(x.at) >= 3 ? 'old' : ''}">${mdAge(x.at)}d</em>` : ''}</span></label><button class="md-x" data-md-del="${x.id}" title="Delete">✕</button></div>`).join('') || '<div class="md-empty">Nothing on your list.</div>'}</div>
    <form class="md-add" data-md-add><input name="t" placeholder="Add a to-do" autocomplete="off" maxlength="200"><button class="btn sm pri">Add</button></form>
  </div>`;
}
function mdRedraw() { const c = document.querySelector('.md-card'); if (!c) return; const tmp = document.createElement('div'); tmp.innerHTML = mdHtml(); const n = tmp.firstElementChild;
  // keep the box's place and size (layout.js) and only swap what's inside
  [...c.childNodes].filter(x => !(x.classList?.contains('lay-grip') || x.classList?.contains('lay-size'))).forEach(x => x.remove());
  c.prepend(...n.childNodes); }

// On the Dashboard, right after the master calendar (calendar 9 columns + My day 3)
const _mdDash = views.dashboard.html;
views.dashboard.html = function () { return _mdDash.apply(this, arguments).replace('data-lay="Master calendar" data-lay-def="12"', 'data-lay="Master calendar" data-lay-def="9"') + mdHtml(); };

document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-md-add]'); if (!f) return;
  e.preventDefault(); const text = f.t.value.trim(); if (!text) return;
  mdTodos().push({ id: uid(), text, at: Date.now(), by: window.officeCloud?.name?.() || '' });
  await saveDb(); mdRedraw(); document.querySelector('.md-card [data-md-add] input')?.focus();
});
document.addEventListener('change', async e => {
  const b = e.target.closest('[data-md-tick]'); if (!b) return;
  const x = byId(mdTodos(), b.dataset.mdTick); if (!x) return;
  if (b.checked) { x.doneAt = Date.now(); x.doneBy = window.officeCloud?.name?.() || ''; } else { delete x.doneAt; delete x.doneBy; }
  await saveDb(); mdRedraw();
});
document.addEventListener('click', async e => {
  const del = e.target.closest('[data-md-del]');
  if (del) { const x = byId(mdTodos(), del.dataset.mdDel); if (x && await sure('Delete this to-do?', [esc(x.text)], 'Delete')) { db.todos = mdTodos().filter(y => y !== x); await saveDb(); mdRedraw(); } return; }
  if (e.target.closest('[data-md-more]')) { mdShowAll = !mdShowAll; return mdRedraw(); }
  if (e.target.closest('[data-md-ai]')) return mdAskAi();
  if (e.target.closest('.md-card .mc-chip')) return;   // tiles open their file (their own data-action)
});

// ✨ A second look by the AI: the day's facts in, up to 4 short notes out. Never changes anything.
async function mdAskAi() {
  const msg = document.getElementById('mdAiMsg');
  if (!window.officeCloud?.invoke) { if (msg) msg.textContent = 'The AI works once you’re signed in online.'; return; }
  if (msg) msg.textContent = '✨ Looking over your day…';
  const day = mdDay(), t = today();
  const cal = mcDayList(mcMap(mcWeekendDays(day)), day, Object.fromEntries(MC_CATS.map(c => [c.key, true]))).map(i => `${mcCat(i.cat).label}: ${i.wk ? i.wk + ' ' : ''}${i.text}${i.amt ? ' ' + i.amt : ''}`);
  const week = []; for (let i = 1; i <= 7; i++) { const d = addDays(t, i); (mcMap([d])[d] || []).filter(x => x.cls !== 'rule').forEach(x => week.push(`${d}: ${mcCat(x.cat).label}: ${x.text}${x.amt ? ' ' + x.amt : ''}`)); }
  const facts = {
    today: t, weekday: dayOf(day).toLocaleDateString('en-US', { weekday: 'long' }),
    calendar_today: cal.slice(0, 30), next_7_days: week.slice(0, 40),
    todos: mdTodos().filter(x => !x.doneAt).map(x => `${x.text} (on the list ${mdAge(x.at)} days)`).slice(0, 30),
    already_flagged: mdHeads().map(h => h.text).slice(0, 20),
    open_purchase_requests: db.purchases.filter(p => p.status === 'pending').length,
    unsorted_bills: db.bills.filter(b => !b.paidAt && !b.cat).length
  };
  try {
    const r = await window.officeCloud.invoke('office-assistant', { mode: 'myday', facts });
    if (r?.error || !Array.isArray(r?.notes)) throw new Error(r?.error || (r?.notes ? '' : 'The AI part isn’t set up on the server yet.'));
    localStorage.setItem(MD_AI_KEY, JSON.stringify({ day: t, notes: r.notes.slice(0, 4) }));
    mdRedraw();
  } catch (err) { const m = document.getElementById('mdAiMsg'); if (m) m.textContent = '⚠ ' + (/Unknown mode/i.test(err.message) ? 'The AI part isn’t set up on the server yet.' : err.message || 'The AI couldn’t answer right now.'); }
}

// Sit right beside the master calendar, tops lined up (owner's picture: the empty space to the right of the calendar).
// Only while My day is in columns the calendar doesn't use; moved above / below something else = left where she put it.
const _mdStack = layStack;
layStack = function (lay) {
  _mdStack.apply(this, arguments);
  const md = lay?.querySelector(':scope > .md-card'), mc = lay?.querySelector(':scope > .mc-card');
  if (!md || !mc || innerWidth < 1000) { if (md) md.style.gridRowStart = ''; return; }
  const a = +mc.dataset.layAt, as = +(mc.style.gridColumn.match(/span (\d+)/)?.[1] || 12), b = +md.dataset.layAt, bs = +(md.style.gridColumn.match(/span (\d+)/)?.[1] || 3);
  const beside = b >= a + as || b + bs <= a;
  const row = Math.round((mc.getBoundingClientRect().top - lay.getBoundingClientRect().top) / LAY_ROW) + 1;
  md.style.gridRowStart = beside ? String(row) : '';
};
