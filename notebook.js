/* 📒 OFFICE NOTEBOOK (owner 2026-12-06, picked Option 1 "desk of tiles" + Option A "paper sticky").
   Anything people would write on paper and leave on someone's desk: STICKY NOTES (short, colored, sent to people or
   departments, they pop up ON SCREEN until checked Done) and SHARED NOTEPADS (lined paper; several people add entries,
   each stamped with who and when, then it is PASSED to others, who can write in it and mark it reviewed; the people
   who passed it can only read it). Repeating notepads (a weekend dispatch pad every Friday, passed Monday 7 AM) make
   themselves. Owner sees everything; everyone else sees what they wrote, received or are on.
   THE SAME FILE runs in ServPlus Dispatch AND the ServPlus Office CRM. Each CRM gives it a small adapter, window.NBHOST:
     app 'dispatch' | 'office', me(), isOwner(), list() → notes, save(note) (async), people() → [{ id, name, depts }],
     savePeople(list), jobs() → [{ id, name }], openJob(id), ask({ title, html, yes, no, danger }) → Promise<bool>,
     toast(msg), canFloat() → may stickies pop up on this screen, phone() → small screen.
   The notes live in ServPlus Dispatch (db.notebook, one online row each); the Office CRM reads / writes them through
   office-link → crm-office-link (actions nbList / nbPut / nbPeople).
   A note = { id, kind 'sticky' | 'pad' | 'tpl', from, at, edited, color y/b/g/p/r (r = urgent), text (sticky),
     title (pad), to [{ p: name } | { d: department }], toNames (who it went to, frozen when sent), jobId, jobName,
     files [{ id, name, type, data }], done { name: time }, replyTo, replies [{ id, by, at, text }],
     writers [targets] (pad, who can write NOW), prev [names] (wrote in it before it was passed), passTo [targets],
     passAt (ISO, pass by itself then), passes [{ at, by, from [names], to [targets] }], reviewed { name: time },
     entries [{ id, by, at, text, files }], tpl (id of the repeating notepad that made it), deleted }
   A repeating notepad (kind 'tpl') = { title, writers, passTo, color, startDow, startTime, passDow, passTime, off }. */
var NB = window.NB || (window.NB = {});
(function () {
  const H = () => window.NBHOST;
  const DEPTS = ['Office', 'Dispatch', 'Technicians', 'Everyone'];
  // 4 kinds of sticky (owner 2026-12-06): the color says what it is. Pink (older notes) still shows.
  const KINDS = [{ c: 'r', t: 'Urgent', ico: '🔴', hint: 'Needs attention right away' }, { c: 'g', t: 'Action', ico: '✅', hint: 'Something to do' },
    { c: 'b', t: 'Info', ico: 'ℹ️', hint: 'Good to know' }, { c: 'y', t: 'General', ico: '📝', hint: 'Anything else' }];
  const COLORS = KINDS.map(k => [k.c, k.t]);
  const kindRank = n => { const i = KINDS.findIndex(k => k.c === (n.color || 'y')); return i < 0 ? 9 : i; };
  const kindTag = n => { const k = KINDS.find(x => x.c === (n.color || 'y')); return k ? `<span class="nb-urg nb-kt-${k.c}">${k.t.toUpperCase()}</span>` : ''; };
  // who a sticky can go to, for now (owner 2026-12-06): Me, Deacon, Keith, Kelika, All Dispatch, All Office
  const QUICK_TO = [{ l: 'Deacon', t: { p: 'Deacon' } }, { l: 'Keith', t: { p: 'Keith' } }, { l: 'Kelika', t: { p: 'Kelika' } }, { l: '👥 All Dispatch', t: { d: 'Dispatch' } }, { l: '👥 All Office', t: { d: 'Office' } }];
  // until Office / Dispatch are set in ⚙ People & departments, these are who is in them
  const DEFAULT_DEPTS = [{ name: 'Deacon', depts: ['Dispatch'] }, { name: 'Keith', depts: ['Dispatch'] }, { name: 'Kelika', depts: ['Office'] }, { name: 'Chris Office', depts: ['Office'] }];
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const me = () => String(H()?.me?.() || '').trim();
  const owner = () => !!H()?.isOwner?.();
  const allNotes = () => (H()?.list?.() || []).filter(n => n && !n.deleted);
  // the weekly meeting notepads (meet: true) live only in the right-hand panel, never in the tabs / pop-ups / counts
  const notes = () => allNotes().filter(n => !n.meet);
  // "Keith" on a sticky reaches "Keith Smith" too (a one-word name = the first name)
  const first = s => String(s || '').trim().toLowerCase().split(/\s+/)[0];
  // "ChrisOffice" and "Chris Office" are the same person (spaces ignored)
  const samePerson = (a, b) => same(a, b) || same(String(a || '').replace(/\s+/g, ''), String(b || '').replace(/\s+/g, '')) || (!!first(a) && first(a) === first(b) && (!/\s/.test(String(a).trim()) || !/\s/.test(String(b).trim())));
  const people = () => {
    const l = H()?.people?.() || [];
    if (l.some(p => (p.depts || []).some(d => d === 'Office' || d === 'Dispatch'))) return l;
    const out = l.map(p => { const d = DEFAULT_DEPTS.find(x => samePerson(x.name, p.name)); return d ? { ...p, depts: [...new Set([...(p.depts || []), ...d.depts])] } : p; });
    DEFAULT_DEPTS.forEach(d => { if (!out.some(p => samePerson(p.name, d.name))) out.push({ id: 'pp_def_' + d.name, ...d }); });
    return out;
  };
  const deptsOf = name => people().filter(p => samePerson(p.name, name)).flatMap(p => p.depts || []);
  const inTargets = (t, name) => !!name && (t || []).some(x => x.p ? samePerson(x.p, name) : (x.d === 'Everyone' || deptsOf(name).includes(x.d)));
  const namesOf = t => { const out = []; (t || []).forEach(x => { if (x.p) out.push(x.p); else people().filter(p => x.d === 'Everyone' || (p.depts || []).includes(x.d)).forEach(p => out.push(p.name)); }); return [...new Set(out.map(s => s.trim()).filter(Boolean))]; };
  const tLabel = t => (t || []).map(x => x.p || x.d).join(', ') || 'no one';
  const when = at => { if (!at) return ''; const d = new Date(at), now = new Date(); const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const y = new Date(now); y.setDate(y.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return t;
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + t;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + t; };

  // ---------- who sees / does what ----------
  // A screen can also stand in for someone (owner 2026-12-06): a computer on the Keith Board gets Keith's stickies,
  // like a note left on his desk, even when someone else is covering it that day (H().alsoMe() = those names)
  const meAll = () => [...new Set([me(), ...(H()?.alsoMe?.() || [])].map(s => String(s || '').trim()).filter(Boolean))];
  const isFor = (n, name) => n.kind === 'sticky' && (name ? inTargets(n.to, name) : meAll().some(x => inTargets(n.to, x)));
  // the name this screen answers a sticky as (me first, else the board's person); Done is kept under that name
  const forName = n => meAll().find(x => inTargets(n.to, x)) || me();
  const myDone = n => didIt(n, forName(n));
  const canWrite = (n, name = me()) => n.kind === 'pad' && (inTargets(n.writers, name) || (same(n.from, name) && !(n.passes || []).length));
  const onPad = (n, name = me()) => n.kind === 'pad' && (canWrite(n, name) || (n.prev || []).some(x => same(x, name)) || same(n.from, name) || inTargets(n.passTo, name));
  const passedToMe = (n, name = me()) => n.kind === 'pad' && (n.passes || []).length && inTargets(n.writers, name);
  const canSee = n => owner() || same(n.from, me()) || isFor(n) || onPad(n);
  const stickyOpen = n => isFor(n) && !myDone(n);
  const padNeedsMe = n => passedToMe(n) && !(n.reviewed || {})[me()];
  const didIt = (n, x) => Object.keys(n.done || {}).some(k => samePerson(k, x));
  const doneCount = n => { const names = n.toNames || namesOf(n.to); return { names, done: names.filter(x => didIt(n, x)) }; };
  NB.count = () => me() ? notes().filter(n => stickyOpen(n) || padNeedsMe(n)).length : 0;

  async function put(n) { n.edited = new Date().toISOString(); await H().save(n); draw(); }

  // ---------- styles (one block, both CRMs) ----------
  const CSS = `
  .nb{--nv:#0d3a66;--nv2:#1f5fa8}
  .nb-top{display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap}
  .nb-top h1{margin:0;font-size:22px;color:#0b2f57;flex:1;min-width:180px}
  .nb-search{border:1px solid #c9d4e3;border-radius:9px;padding:8px 12px;width:260px;max-width:100%;font:inherit;font-size:13px}
  .nb-btn{border:1px solid #c9d4e3;background:#fff;border-radius:8px;padding:7px 12px;font:inherit;font-weight:600;font-size:13px;cursor:pointer;color:#1d2433}
  .nb-btn.pri{background:#1f5fa8;color:#fff;border-color:#1f5fa8}.nb-btn.ok{background:#15803d;color:#fff;border-color:#15803d}
  .nb-btn.red{color:#b91c1c;border-color:#f1b4b4}.nb-btn.sm{padding:4px 9px;font-size:12px}
  .nb-sub{display:flex;gap:2px;border-bottom:2px solid #dde4ee;margin-bottom:14px;overflow-x:auto}
  .nb-sub button{border:0;background:none;padding:9px 14px;font:inherit;font-weight:600;color:#5b6577;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px;white-space:nowrap}
  .nb-sub button.on{color:#0b2f57;border-color:#1f5fa8}
  .nb-sub i{font-style:normal;background:#dc2626;color:#fff;border-radius:9px;font-size:11px;padding:0 6px;margin-left:4px}
  .nb-sec{font-size:12px;font-weight:800;color:#5b6577;letter-spacing:.6px;text-transform:uppercase;margin:6px 0 10px;display:flex;align-items:center;gap:8px}
  .nb-sec::after{content:"";flex:1;height:1px;background:#dde4ee}
  .nb-grid{display:flex;flex-wrap:wrap;gap:22px 20px;margin-bottom:26px;padding-top:8px}
  .nb-empty{color:#7b8798;font-size:13px;padding:4px 0 18px}
  .nb-stk{width:210px;min-height:160px;padding:14px 14px 10px;border-radius:3px 3px 14px 3px;box-shadow:0 3px 8px #0002,0 1px 2px #0001;position:relative;display:flex;flex-direction:column;font-size:13.5px;cursor:pointer;text-align:left;border:0;font-family:inherit;color:#1d2433}
  .nb-stk::before{content:"";position:absolute;top:-7px;left:50%;width:56px;height:16px;margin-left:-28px;background:#ffffffaa;box-shadow:0 1px 2px #0001;transform:rotate(-2deg)}
  .nb-stk.faded{opacity:.55}
  .nb-y{background:#fff3a8}.nb-b{background:#cfe6ff}.nb-g{background:#d4f5d8}.nb-p{background:#ffd9e6}.nb-r{background:#ffd0cc}
  .nb-urg{display:inline-block;background:#dc2626;color:#fff;font-size:10px;font-weight:800;border-radius:4px;padding:1px 6px;margin-bottom:5px;letter-spacing:.4px;align-self:flex-start}
  .nb-from{font-size:11.5px;color:#55553a;margin-bottom:6px;font-weight:600}
  .nb-txt{flex:1;line-height:1.4;font-family:"Segoe Print","Segoe UI",sans-serif;font-size:13px;white-space:pre-wrap;word-break:break-word;overflow:hidden;max-height:9.5em}
  .nb-job{font-size:11px;background:#ffffffa0;border-radius:5px;padding:2px 6px;margin-top:8px;align-self:flex-start;color:#1f5fa8;font-weight:600}
  .nb-foot{display:flex;justify-content:space-between;align-items:center;margin-top:8px;font-size:11px;color:#66664f;gap:6px}
  .nb-who{display:flex;gap:3px;margin-top:6px;flex-wrap:wrap}
  .nb-who span{font-size:10.5px;border-radius:9px;padding:1px 7px;background:#ffffffb0;font-weight:600;color:#8a6d00}
  .nb-who span.dn{color:#15803d}.nb-who span.dn::before{content:"✓ "}
  .nb-pad{width:300px;background:#fff;border-radius:6px;box-shadow:0 3px 10px #0002;overflow:hidden;cursor:pointer;border:0;padding:0;text-align:left;font-family:inherit;color:#1d2433;display:flex;flex-direction:column}
  .nb-pad .pt{background:#0d3a66;color:#fff;padding:10px 14px 12px;position:relative}
  .nb-pad .pt::after,.nb-pw .pwh::after{content:"";position:absolute;left:0;right:0;bottom:-6px;height:8px;background:radial-gradient(circle at 8px 0,#0d3a66 5px,transparent 6px) 0 0/18px 8px repeat-x}
  .nb-pad .pt b{display:block;font-size:14.5px}.nb-pad .pt small{color:#a9c4e4;font-size:11.5px}
  .nb-lines{padding:14px 14px 6px 46px;background:repeating-linear-gradient(#fff 0 25px,#d6e4f5 25px 26px);background-position:0 8px;position:relative;font-size:12.5px;line-height:26px;min-height:140px;flex:1}
  .nb-lines::before{content:"";position:absolute;left:36px;top:0;bottom:0;width:1px;background:#f3a6a6}
  .nb-lines .e{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nb-lines .e em{font-style:normal;color:#1f5fa8;font-weight:700;margin-right:5px}
  .nb-pf{display:flex;align-items:center;gap:6px;padding:8px 12px;border-top:1px solid #e3e8ef;font-size:11.5px;color:#5b6577;background:#fafbfd}
  .nb-pf .sp{flex:1}
  .nb-tag{font-size:10.5px;font-weight:800;border-radius:5px;padding:2px 6px;white-space:nowrap}
  .nb-tag.rec{background:#ede9fe;color:#5b21b6}.nb-tag.pass{background:#fef3c7;color:#92400e}.nb-tag.rev{background:#dcfce7;color:#166534}.nb-tag.ro{background:#eef2f7;color:#5b6577}
  .nb-rows{background:#fff;border-radius:12px;box-shadow:0 1px 3px #0002;overflow:hidden}
  .nb-row{display:flex;gap:10px;padding:10px 13px;border-bottom:1px solid #edf1f6;cursor:pointer;align-items:center}
  .nb-row:hover{background:#f5f8fc}
  .nb-sw{width:28px;height:28px;border-radius:4px 4px 9px 4px;flex-shrink:0;box-shadow:0 1px 2px #0002}
  .nb-pw0{width:28px;height:28px;border-radius:4px;flex-shrink:0;background:repeating-linear-gradient(#fff 0 6px,#bcd3ee 6px 7px);border-top:6px solid #0d3a66}
  .nb-row b{font-size:13.5px;display:block}.nb-row small{color:#6b7280;font-size:12px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60vw}
  .nb-row .t{margin-left:auto;font-size:11px;color:#8a94a6;white-space:nowrap;text-align:right}
  /* page = tiles on the left, the weekly meeting notepad on the right */
  .nb-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(380px,560px);gap:26px;align-items:start}
  .nb-meet{position:sticky;top:12px;display:flex;flex-direction:column;height:calc(100dvh - 300px);min-height:380px;background:#fffbea;border-radius:4px 4px 8px 8px;box-shadow:0 6px 18px #0002,4px 4px 0 #e9dcb4;overflow:hidden}
  .nb-meet .mh{background:#b9a172;color:#3b2f17;display:flex;align-items:center;gap:6px;padding:10px 8px 12px;position:relative}
  .nb-meet .mh::after{content:"";position:absolute;left:0;right:0;bottom:-6px;height:8px;background:radial-gradient(circle at 8px 0,#b9a172 5px,transparent 6px) 0 0/18px 8px repeat-x}
  .nb-meet .mt{flex:1;text-align:center;min-width:0}.nb-meet .mt b{display:block;font-size:15px}.nb-meet .mt small{font-size:12px;color:#5a4a26}
  .nb-meet .mar{width:34px;height:34px;border-radius:50%;border:0;background:#ffffff55;font-size:22px;line-height:1;font-weight:800;cursor:pointer;color:#3b2f17;padding:0 0 3px}
  .nb-meet .mar:hover{background:#ffffff88}
  .nb-meet .mnow{margin:12px auto 0;border:1px solid #d9c99c;background:#fff;border-radius:14px;padding:3px 11px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;color:#6b5420}
  .nb-meet .mp{flex:1;overflow:auto;padding:14px 14px 10px 56px;background:repeating-linear-gradient(#fffbea 0 27px,#d6e4f5 27px 28px);background-position:0 10px;background-attachment:local;position:relative;font-size:13.5px;line-height:28px}
  .nb-meet .mp::before{content:"";position:absolute;left:48px;top:0;bottom:0;width:1px;background:#f3a6a6;min-height:100%}
  .nb-meet .me{position:relative;min-height:28px;padding-right:16px}
  .nb-meet .md{position:absolute;left:-54px;width:44px;text-align:right;font-size:11px;color:#8a7a52;font-weight:600}
  .nb-meet .mx{white-space:pre-wrap;word-break:break-word;font-family:"Segoe Print","Segoe UI",sans-serif;font-size:13px;color:#1d2433}
  .nb-meet .mby{font-style:italic;font-size:11.5px;color:#a7aebb;white-space:nowrap;margin-left:10px}
  .nb-meet .mdel{position:absolute;right:0;top:0;line-height:28px;border:0;background:none;color:#c4cad3;cursor:pointer;font-size:11px;padding:0 2px;opacity:0}
  .nb-meet .me:hover .mdel{opacity:1}.nb-meet .mdel:hover{color:#b91c1c}
  @media (hover:none){.nb-meet .mdel{opacity:.7}}
  .nb-meet .mline{height:28px;cursor:text}
  .nb-meet .min{display:block;width:100%;height:28px;border:0;background:none;padding:0;margin:0;font-family:"Segoe Print","Segoe UI",sans-serif;font-size:13px;color:#1d2433;line-height:28px;outline:none;box-sizing:border-box}
  .nb-meet .min::placeholder{color:#c5b98f;font-style:italic}
  .nb-meet .min:focus{background:#fff6c8}
  .nb-meet .mempty{color:#8a94a6;font-size:13px}
  @media (max-width:1000px){.nb-cols{grid-template-columns:1fr}.nb-meet{position:static;height:auto;max-height:70dvh;min-height:320px;order:-1}}
  /* kanban: My notes · Sent · Done */
  .nb-kan{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:start}
  .nb-kcol{background:#e9eef5;border-radius:12px;padding:10px 10px 14px;min-height:calc(100dvh - 300px);box-sizing:border-box}
  .nb-kcol .kh{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:2px 4px 10px}
  .nb-kcol .kh b{font-size:15px;color:#0b2f57}.nb-kcol .kh small{width:100%;font-size:11.5px;color:#6b7280}
  .nb-kcol .kn{background:#1f5fa8;color:#fff;border-radius:10px;font-size:11.5px;font-weight:800;padding:1px 8px}
  .nb-k-sent .kn{background:#a16207}.nb-k-done .kn{background:#15803d}
  .nb-kcol .kb{display:flex;flex-wrap:wrap;gap:18px 14px;justify-content:center;padding-top:8px}
  .nb-kcol .nb-stk{width:min(220px,100%)}
  .nb-kcol .nb-empty{width:100%;text-align:center;padding:24px 0}
  @media (max-width:1300px) and (min-width:1001px){.nb-kan{gap:10px}.nb-kcol{padding:8px}}
  @media (max-width:700px){.nb-kan{grid-template-columns:1fr}.nb-kcol{min-height:0}}
  /* kind tags on the stickies */
  .nb-urg.nb-kt-g{background:#15803d}.nb-urg.nb-kt-b{background:#1f5fa8}.nb-urg.nb-kt-y{background:#a16207}
  /* ＋ Sticky note: 4 cards, type straight on one */
  .nb-win.nb-qwin{width:min(900px,100%)}
  .nb-qgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:10px}
  .nb-qc{border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;box-shadow:0 1px 3px #0002}
  .nb-qc.nb-r{background:#fde2e2}.nb-qc.nb-g{background:#ddf0d8}.nb-qc.nb-b{background:#dce9fb}.nb-qc.nb-y{background:#fff0a8}
  /* 🗒️ Dashboard sticky note widget: a post-it (tape on top, folded corner), kind tabs across the top */
  .nb-wpost{position:relative;border-radius:3px 3px 26px 3px;padding:20px 16px 16px;box-shadow:0 6px 14px #0002,0 1px 3px #0001;transition:background .15s}
  .nb-wpost::before{content:"";position:absolute;top:-8px;left:50%;width:84px;height:18px;margin-left:-42px;background:#ffffffaa;box-shadow:0 1px 2px #0001;transform:rotate(-2deg)}
  .nb-wpost::after{content:"";position:absolute;right:0;bottom:0;width:26px;height:26px;background:linear-gradient(135deg,#0000 50%,#0000001a 50%);border-radius:0 0 26px 0}
  .nb-wpost .wtabs{display:flex;flex-wrap:wrap;gap:6px}
  .nb-wpost .wtab{border:1.5px solid transparent;border-radius:16px;padding:5px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;color:#1d2433}
  .nb-wpost .wt-g{background:#c5ebbd}.nb-wpost .wt-r{background:#fbc8c8}.nb-wpost .wt-b{background:#c4dbf8}.nb-wpost .wt-y{background:#fde68a}
  .nb-wpost .wtab.on{border-color:#1d2433;box-shadow:0 1px 3px #0003;transform:translateY(-1px)}
  .nb-wpost .whint{font-size:12px;color:#5b6577}
  .nb-qc .qh{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.nb-qc .qh b{font-size:17px;color:#1d2433}
  .nb-qc .qh small{width:100%;font-size:12px;color:#5b6577}
  .nb-qc .qt{width:100%;box-sizing:border-box;min-height:84px;border:1px dashed #0002;border-radius:8px;background:#ffffff70;padding:8px 10px;font-family:"Segoe Print","Segoe UI",sans-serif;font-size:13.5px;resize:vertical;color:#1d2433}
  .nb-qc .qt:focus{outline:2px solid #1f5fa8;background:#ffffffb0}
  .nb-qc .qto{display:flex;flex-wrap:wrap;gap:5px;align-items:center}.nb-qc .qto>span{font-size:12px;font-weight:700;color:#5b6577;margin-right:2px}
  .nb-qc .nb-chip{padding:4px 9px;font-size:12px;background:#ffffffb0}.nb-qc .nb-chip.on{background:#1f5fa8;color:#fff}
  .nb-qc .nb-tools{margin-top:0}.nb-qc .nb-ico{width:32px;height:32px;font-size:14px;background:#ffffffb0}
  .nb-jsr{position:relative;flex:1;min-width:150px}.nb-jsr .nb-in{width:100%;box-sizing:border-box;margin:0}.nb-qc .nb-jsr .nb-in{padding:6px 9px;font-size:13px;background:#ffffffc0}
  .nb-jsr .nb-in.picked{border-color:#15803d;background:#effaf0;font-weight:600}
  .nb-jsl{position:absolute;left:0;right:0;top:100%;margin-top:3px;background:#fff;border:1px solid #c9d4e3;border-radius:8px;box-shadow:0 6px 18px #0003;z-index:30;max-height:260px;overflow:auto}
  .nb-jsl button{display:block;width:100%;text-align:left;border:0;background:none;padding:8px 11px;font:inherit;font-size:13px;cursor:pointer;color:#1d2433}
  .nb-jsl button.on,.nb-jsl button:hover{background:#e8f0fb}.nb-jsl .no{padding:8px 11px;font-size:12.5px;color:#7b8798}
  .nb-qc .qsend{margin-top:auto;border:1px solid #0001;background:#ffffffc8;border-radius:9px;padding:10px;font:inherit;font-weight:800;font-size:14px;cursor:pointer;color:#1d2433}
  .nb-qc .qsend:hover{background:#fff}
  @media (max-width:700px){.nb-qgrid{grid-template-columns:1fr}}
  /* windows */
  .nb-ov{position:fixed;inset:0;background:#0b1a2b88;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:14px}
  .nb-win{background:#fff;border-radius:14px;box-shadow:0 20px 60px #0006;width:min(620px,100%);max-height:calc(100dvh - 28px);display:flex;flex-direction:column;overflow:hidden;color:#1d2433;font-size:14px}
  .nb-win.wide{width:min(860px,100%)}
  .nb-wh{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #e3e8ef}
  .nb-wh h2{margin:0;font-size:17px;color:#0b2f57;flex:1;min-width:0}
  .nb-x,.nb-back{border:0;background:#f1f4f8;border-radius:8px;padding:6px 10px;font:inherit;font-weight:700;cursor:pointer;color:#1d2433}
  .nb-back{font-size:18px;line-height:1;padding:4px 10px}
  .nb-wb{padding:14px 16px;overflow:auto;flex:1}
  .nb-wf{display:flex;gap:8px;justify-content:flex-end;padding:10px 14px;border-top:1px solid #e3e8ef;flex-wrap:wrap;align-items:center}
  .nb-wf .sp{flex:1}
  .nb-lbl{display:block;font-size:12px;font-weight:700;color:#5b6577;margin:12px 0 5px}
  .nb-lbl:first-child{margin-top:0}
  .nb-in,.nb-ta{width:100%;border:1px solid #c9d4e3;border-radius:9px;padding:9px 11px;font:inherit;font-size:14px;box-sizing:border-box;background:#fff;color:#1d2433}
  .nb-ta{min-height:110px;resize:vertical;font-family:"Segoe Print","Segoe UI",sans-serif}
  .nb-chips{display:flex;flex-wrap:wrap;gap:6px}
  .nb-chip{border:1px solid #c9d4e3;background:#fff;border-radius:16px;padding:5px 11px;font:inherit;font-size:12.5px;cursor:pointer;color:#1d2433}
  .nb-chip.on{background:#1f5fa8;color:#fff;border-color:#1f5fa8}
  .nb-chip.dept{font-weight:700}
  .nb-colors{display:flex;gap:8px}
  .nb-cl{width:38px;height:34px;border-radius:4px 4px 10px 4px;border:2px solid transparent;cursor:pointer;box-shadow:0 1px 3px #0002}
  .nb-cl.on{border-color:#0d3a66;transform:translateY(-2px)}
  .nb-files{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
  .nb-file{position:relative;border:1px solid #d6dee9;border-radius:8px;background:#f7f9fc;font-size:12px;display:flex;align-items:center;gap:6px;padding:4px 8px;max-width:220px;cursor:pointer}
  .nb-file img{width:64px;height:48px;object-fit:cover;border-radius:5px;display:block}
  .nb-file .rm{border:0;background:#fff;border-radius:50%;width:20px;height:20px;cursor:pointer;font-weight:800;color:#b91c1c;padding:0}
  .nb-tools{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}
  .nb-ico{width:36px;height:36px;border-radius:50%;border:1px solid #c9d4e3;background:#fff;display:inline-grid;place-items:center;font-size:15px;cursor:pointer;padding:0}
  .nb-ico.rec{background:#dc2626;color:#fff;border-color:#dc2626;animation:nbpulse 1s infinite}
  @keyframes nbpulse{50%{opacity:.6}}
  .nb-hint{font-size:12px;color:#7b8798;margin-top:6px}
  .nb-row2{display:flex;gap:10px;flex-wrap:wrap}.nb-row2>*{flex:1;min-width:150px}
  /* notepad window */
  .nb-pw .pwh{background:#0d3a66;color:#fff;position:relative;padding:12px 14px 14px;display:flex;gap:8px;align-items:center}
  .nb-pw .pwh h2{color:#fff}
  .nb-pw .pwh .nb-x,.nb-pw .pwh .nb-back{background:#ffffff22;color:#fff}
  .nb-ppl{padding:12px 16px 8px;font-size:12.5px;color:#5b6577;display:flex;gap:16px;flex-wrap:wrap;border-bottom:1px solid #eef2f7}
  .nb-ppl b{color:#1d2433}
  .nb-paper{flex:1;overflow:auto;padding:12px 18px 12px 66px;background:repeating-linear-gradient(#fffef9 0 31px,#d6e4f5 31px 32px);background-position:0 4px;position:relative;font-size:14px;line-height:32px;min-height:200px}
  .nb-paper::before{content:"";position:absolute;left:54px;top:0;bottom:0;width:2px;background:#f3a6a6}
  .nb-ent{display:flex;gap:10px}
  .nb-ent .st{font-size:11.5px;color:#7b8798;white-space:nowrap;width:140px;flex-shrink:0}
  .nb-ent .st b{color:#1f5fa8}
  .nb-ent .tx{flex:1;white-space:pre-wrap;word-break:break-word}
  .nb-ent .del{border:0;background:none;color:#b0b8c4;cursor:pointer;font-size:12px}
  .nb-ent .nb-files{margin:2px 0 6px}
  .nb-add{display:flex;gap:8px;padding:10px 14px;border-top:1px solid #e3e8ef;background:#fafbfd;align-items:flex-end}
  .nb-add textarea{flex:1;border:1px solid #c9d4e3;border-radius:10px;padding:9px 11px;font:inherit;min-height:42px;max-height:160px;resize:none;box-sizing:border-box}
  .nb-send{width:40px;height:40px;border-radius:50%;background:#1f5fa8;color:#fff;border:0;font-weight:900;cursor:pointer;flex-shrink:0}
  .nb-banner{margin:10px 14px 0;padding:9px 12px;border-radius:9px;font-size:13px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .nb-banner.pass{background:#fff8e1;border:1px solid #f5d77a}
  .nb-banner.ro{background:#f1f4f8;border:1px solid #dde4ee}
  .nb-banner .sp{flex:1}
  .nb-replies{margin-top:12px;border-top:1px dashed #c9d4e3;padding-top:8px}
  .nb-rep{font-size:13px;margin:4px 0}.nb-rep b{color:#1f5fa8}
  .nb-status{font-size:12.5px;margin-top:10px;color:#5b6577}
  .nb-status .dn{color:#15803d;font-weight:700}.nb-status .wt{color:#a16207;font-weight:700}
  /* ON-SCREEN stickies (Option A) */
  #nbFloat{position:fixed;inset:0;pointer-events:none;z-index:2147482000}
  body:has(.nb-ov) #nbFloat{display:none}
  #nbFloat>*{pointer-events:auto}
  .nb-fs{position:fixed;width:250px;touch-action:none}
  .nb-fs .nb-stk{width:250px;min-height:190px;cursor:default;box-shadow:0 14px 30px #0004,0 2px 6px #0002}
  .nb-fs .bar{position:absolute;top:6px;right:8px;display:flex;gap:4px;z-index:2}
  .nb-fs .bar button{width:26px;height:26px;border-radius:6px;border:0;background:#ffffffaa;font-size:13px;cursor:pointer;font-weight:800;color:#444;padding:0}
  .nb-fs .drag{position:absolute;top:4px;left:4px;right:72px;height:26px;cursor:grab;color:#0005;font-size:13px;letter-spacing:-2px;padding:4px 6px;user-select:none}
  .nb-fs.dragging .drag{cursor:grabbing}
  .nb-fs .nb-txt{max-height:12em;overflow-y:auto;cursor:pointer;flex:0 0 auto;line-height:1.55;padding-bottom:3px}
  .nb-fs.nb-fpass .pt .drag{position:static;color:#fff;letter-spacing:0;height:auto;padding:0;font-size:13px}
  .nb-fs .reply{display:flex;gap:5px;margin-top:8px}
  .nb-fs .reply input{flex:1;min-width:0;background:#ffffffc0;border:0;border-radius:6px;padding:6px 8px;font:inherit;font-size:12px}
  .nb-fs .reply button{border:0;border-radius:6px;background:#1f5fa8;color:#fff;font-weight:900;cursor:pointer;padding:0 9px}
  .nb-fs .acts{display:flex;gap:6px;margin-top:8px;position:relative}
  .nb-fs .acts .done{flex:1;background:#15803d;color:#fff;border-radius:7px;border:0;padding:8px;font:inherit;font-weight:800;font-size:13px;cursor:pointer}
  .nb-fs .acts .snz{background:#ffffffcc;border-radius:7px;border:0;padding:8px 10px;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
  .nb-snzm{position:absolute;bottom:40px;left:0;background:#fff;border-radius:9px;box-shadow:0 8px 20px #0004;padding:5px;display:flex;flex-direction:column;z-index:3}
  .nb-snzm button{border:0;background:none;text-align:left;padding:7px 10px;font:inherit;font-size:13px;cursor:pointer;border-radius:6px;white-space:nowrap}
  .nb-snzm button:hover{background:#eef3fa}
  .nb-fpass{width:290px;background:#fff;border-radius:8px;box-shadow:0 14px 30px #0004;overflow:hidden}
  .nb-fpass .pt{background:#0d3a66;color:#fff;padding:8px 10px 8px 12px;font-weight:700;font-size:13px;display:flex;gap:6px;align-items:center}
  .nb-fpass .pt .drag{flex:1;cursor:grab;user-select:none}
  .nb-fpass .pt button{border:0;background:#ffffff22;color:#fff;border-radius:5px;width:24px;height:24px;cursor:pointer;font-weight:800;padding:0}
  .nb-fpass .pb{padding:10px 12px 12px 34px;background:repeating-linear-gradient(#fff 0 21px,#d6e4f5 21px 22px);font-size:12.5px;line-height:22px;position:relative}
  .nb-fpass .pb::before{content:"";position:absolute;left:24px;top:0;bottom:0;width:1px;background:#f3a6a6}
  .nb-fpass .pa{display:flex;gap:6px;padding:9px 12px;border-top:1px solid #e3e8ef}
  .nb-edge{position:fixed;right:0;bottom:110px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
  .nb-tab{width:130px;padding:7px 10px 7px 12px;border-radius:9px 0 0 9px;font-size:12px;font-weight:700;box-shadow:-2px 2px 6px #0003;cursor:pointer;border:0;text-align:left;font-family:inherit;color:#1d2433}
  .nb-tab small{font-weight:500;color:#555;display:block;font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .nb-tab.pad{background:#0d3a66;color:#fff}.nb-tab.pad small{color:#bcd3ee}
  @media (max-width:700px){
    .nb-grid{gap:18px 12px;justify-content:center}.nb-stk{width:calc(50% - 8px);min-width:150px}.nb-pad{width:100%}
    .nb-fs,.nb-fs .nb-stk,.nb-fpass{width:min(270px,88vw)}
    .nb-ent{flex-direction:column;gap:0}.nb-ent .st{width:auto}
    .nb-paper{padding-left:40px}.nb-paper::before{left:30px}
    .nb-edge{top:auto;bottom:90px}
  }`;
  function css() { if (document.getElementById('nbCss')) return; const s = document.createElement('style'); s.id = 'nbCss'; s.textContent = CSS; document.head.appendChild(s); }

  // ---------- tiles ----------
  const stickyTile = (n, faded) => { const dc = doneCount(n);
    return `<button type="button" class="nb-stk nb-${n.color || 'y'} ${faded ? 'faded' : ''}" data-nb-open="${n.id}">
      ${kindTag(n)}
      <div class="nb-from">${same(n.from, me()) ? 'To ' + esc(tLabel(n.to)) : 'From ' + esc(n.from)} · ${esc(when(n.at))}</div>
      <div class="nb-txt">${esc(n.text)}</div>
      ${n.jobName ? `<span class="nb-job">📁 ${esc(n.jobName)}</span>` : ''}
      ${dc.names.length > 1 ? `<div class="nb-who">${dc.names.slice(0, 6).map(x => `<span class="${didIt(n, x) ? 'dn' : ''}">${esc(x)}</span>`).join('')}</div>` : ''}
      <div class="nb-foot"><span>${(n.files || []).length ? '📎 ' + n.files.length : ''}${(n.replies || []).length ? ' 💬 ' + n.replies.length : ''}${dc.names.length > 1 ? ` ${dc.done.length} of ${dc.names.length} done` : ''}</span>
        <span>${isFor(n) ? (myDone(n) ? '✓ Done' : '☐ To do') : (dc.done.length === dc.names.length && dc.names.length ? '✓ All done' : '')}</span></div></button>`; };
  const padSub = n => {
    if (n.kind === 'tpl') return `Starts ${DOW[n.startDow]} ${tm(n.startTime)} · passes ${DOW[n.passDow]} ${tm(n.passTime)} to ${tLabel(n.passTo)}`;
    const p = (n.passes || []).slice(-1)[0];
    if (p) return `Passed to ${tLabel(n.writers)} by ${p.by} · ${when(p.at)}`;
    return `${tLabel(n.writers)} writing${(n.passTo || []).length ? ` · passes to ${tLabel(n.passTo)}${n.passAt ? ' ' + when(n.passAt) : ''}` : ''}`;
  };
  const padTile = n => { const es = (n.entries || []).slice(-4);
    let tag = '';
    if (n.kind === 'tpl') tag = `<span class="nb-tag rec">🔁 Repeating${n.off ? ' · off' : ''}</span>`;
    else if (padNeedsMe(n)) tag = '<span class="nb-tag pass">✋ Passed to you</span>';
    else if (passedToMe(n) && (n.reviewed || {})[me()]) tag = '<span class="nb-tag rev">✓ Reviewed</span>';
    else if (!canWrite(n) && onPad(n)) tag = '<span class="nb-tag ro">Read only</span>';
    if (n.tpl && n.kind === 'pad') tag += ' <span class="nb-tag rec">🔁</span>';
    return `<button type="button" class="nb-pad" data-nb-open="${n.id}"><div class="pt"><b>${n.kind === 'tpl' ? '🔁 ' : '📝 '}${esc(n.title || 'Notepad')}</b><small>${esc(padSub(n))}</small></div>
      <div class="nb-lines">${n.kind === 'tpl' ? `<div class="e" style="color:#8a94a6">A new notepad starts by itself every ${DOW[n.startDow]}</div>` :
        es.length ? es.map(e => `<div class="e"><em>${esc(shortWhen(e.at))} · ${esc(e.by)}</em>${esc(e.text || (e.files || []).length ? e.text || '📎 attachment' : '')}</div>`).join('') + ((n.entries || []).length > 4 ? `<div class="e" style="color:#8a94a6">+ ${(n.entries.length - 4)} more</div>` : '')
        : '<div class="e" style="color:#8a94a6">Nothing written yet</div>'}</div>
      <div class="nb-pf">${tag}<span class="sp"></span><span>${n.kind === 'tpl' ? '' : (n.entries || []).length + ' entries'}</span>${n.jobName ? ` · 📁 ${esc(n.jobName)}` : ''}</div></button>`; };
  const shortWhen = at => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { weekday: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const tm = t => { const [h, m] = String(t || '07:00').split(':').map(Number); const d = new Date(); d.setHours(h || 0, m || 0); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const rowHtml = n => `<div class="nb-row" data-nb-open="${n.id}">${n.kind === 'sticky' ? `<span class="nb-sw nb-${n.color || 'y'}"></span>` : '<span class="nb-pw0"></span>'}
    <div style="min-width:0"><b>${n.kind === 'sticky' ? `${esc(n.from)} → ${esc(tLabel(n.to))}${n.color === 'r' ? ' · URGENT' : ''}` : (n.kind === 'tpl' ? '🔁 ' : '📝 ') + esc(n.title || 'Notepad')}</b>
    <small>${esc(n.kind === 'sticky' ? n.text : padSub(n))}${n.jobName ? ' · 📁 ' + esc(n.jobName) : ''}</small></div>
    <span class="t">${esc(when(n.edited || n.at))}<br>${n.kind === 'sticky' ? (() => { const d = doneCount(n); return d.names.length && d.done.length === d.names.length ? '✓ Done' : `${d.done.length} of ${d.names.length} done`; })() : n.kind === 'pad' ? (n.entries || []).length + ' entries' : ''}</span></div>`;

  // ---------- the page ----------
  const st = { tab: 'mine', q: '' };
  const match = n => { const q = st.q.trim().toLowerCase(); if (!q) return true;
    return [n.text, n.title, n.from, n.jobName, tLabel(n.to), tLabel(n.writers), ...(n.entries || []).map(e => e.text + ' ' + e.by), ...(n.replies || []).map(r => r.text + ' ' + r.by)].join(' ').toLowerCase().includes(q); };
  const pageSig = () => JSON.stringify([me(), allNotes().map(n => [n.id, n.edited, (n.entries || []).length, Object.keys(n.done || {}).length, Object.keys(n.reviewed || {}).length]), people().length]);
  const newest = (a, b) => String(b.edited || b.at).localeCompare(String(a.edited || a.at));
  NB.pageHtml = () => {
    css();
    // Kanban (owner 2026-12-06): ① My notes = stickies for me (from others or left for myself) not done yet,
    // ② Sent = stickies I sent to others that someone still has to do, ③ Done = mine checked Done + my sent ones everyone finished
    const all = notes().filter(n => n.kind === 'sticky').filter(canSee).filter(match).sort(newest);
    const allDone = n => { const d = doneCount(n); return d.names.length > 0 && d.done.length === d.names.length; };
    const toOthers = n => (n.toNames || namesOf(n.to)).some(x => !same(x, me()));
    const byKind = (a, b) => kindRank(a) - kindRank(b) || newest(a, b);   // Urgent, Action, Info, General
    const mine = all.filter(stickyOpen).sort(byKind);
    const sent = all.filter(n => same(n.from, me()) && toOthers(n) && !allDone(n)).sort(byKind);
    const doneAt = n => (n.done || {})[forName(n)] || Object.values(n.done || {}).sort().pop() || n.edited || n.at;
    const done = all.filter(n => (isFor(n) && myDone(n)) || (same(n.from, me()) && toOthers(n) && allDone(n)))
      .sort((a, b) => String(doneAt(b)).localeCompare(String(doneAt(a))));
    const doneShown = st.doneAll ? done : done.slice(0, 24);
    const col = (k, title, sub, list, empty, faded, more) => `<section class="nb-kcol nb-k-${k}"><div class="kh"><b>${title}</b><span class="kn">${list.length}</span><small>${sub}</small></div>
      <div class="kb">${list.length ? list.map(n => stickyTile(n, faded)).join('') : `<div class="nb-empty">${empty}</div>`}${more || ''}</div></section>`;
    const body = `<div class="nb-kan">
      ${col('mine', '📌 My notes', 'From others, or left for myself', mine, 'Nothing on your desk. 🎉')}
      ${col('sent', '📤 Sent', 'Notes I sent that are not done yet', sent, 'Nothing waiting on anyone.')}
      ${col('done', '✓ Done', 'Mine checked done, and sent ones finished', doneShown, 'Nothing done yet.', true,
        done.length > doneShown.length ? `<button type="button" class="nb-btn sm" data-nb-doneall style="align-self:center">Show all ${done.length}</button>` : '')}</div>`;
    return `<div class="nb" data-sig="${esc(pageSig())}"><div class="nb-top"><h1>📒 Office Notebook</h1>
      <input type="search" class="nb-search" data-nb-q placeholder="🔍 Search notes, people…" value="${esc(st.q)}">
      <button type="button" class="nb-btn pri" data-nb-new="sticky">＋ Sticky note</button>
      <button type="button" class="nb-btn" data-nb-people title="People and departments">⚙</button></div>
      <div class="nb-cols"><div class="nb-main">
      ${me() ? "" : `<div class="nb-banner pass" style="margin:0 0 14px">👤 Pick your name so your notes reach you.<span class="sp"></span>${H().pickMe ? `<button type="button" class="nb-btn pri sm" data-nb-pickme>Pick my name</button>` : ""}</div>`}
      <div data-nb-body>${body}</div></div>${meetHtml()}</div></div>`;
  };

  // ---------- 🗓 Weekly meeting notes (owner 2026-12-06): one notepad per week (Monday – Sunday) that always sits on the
  // right of the page in both CRMs. Anyone writes a line; everyone sees it with the writer's name. ‹ › = other weeks.
  // Saved as a normal notepad, id nbp_meet_<Monday YYYY-MM-DD>, meet: true (made on the first line written that week).
  const weekStart = off => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + off * 7); return d; };
  const dKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const meetId = off => 'nbp_meet_' + dKey(weekStart(off));
  const md = d => d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  st.week = 0;
  function meetHtml() {
    const s = weekStart(st.week), e = new Date(s); e.setDate(s.getDate() + 6);
    const n = allNotes().find(x => x.id === meetId(st.week)), ents = n?.entries || [];
    const lbl = st.week === 0 ? 'This week' : st.week === -1 ? 'Last week' : st.week === 1 ? 'Next week' : st.week < 0 ? `${-st.week} weeks ago` : `In ${st.week} weeks`;
    // owner 2026-12-06: date as a plain 12/6 in the margin, the note, then the name faint + slanted at the end;
    // the next empty line is where you write (click any empty line), Enter = saved
    const stamp = at => { const d = new Date(at); return (d.getMonth() + 1) + '/' + d.getDate(); };
    const line = x => `<div class="me"><span class="md">${esc(stamp(x.at))}</span><span class="mx">${esc(x.text)}</span><span class="mby">${esc(x.by)}</span>${same(x.by, me()) || owner() ? `<button type="button" class="mdel" data-nb-mdel="${x.id}" title="Take it out">✕</button>` : ''}</div>`;
    return `<aside class="nb-meet"><div class="mh"><button type="button" class="mar" data-nb-wk="-1" title="Week before">‹</button>
      <div class="mt"><b>🗓 Weekly meeting notes</b><small>${lbl} · ${md(s)} – ${md(e)}</small></div>
      <button type="button" class="mar" data-nb-wk="1" title="Week after">›</button></div>
      ${st.week ? '<button type="button" class="mnow" data-nb-wk="0">↺ Back to this week</button>' : ''}
      <div class="mp" data-nb-mp>${ents.map(line).join('')}
        ${me() ? `<input class="min" data-nb-meetin enterkeyhint="done" autocomplete="off" placeholder="${ents.length ? 'Click a line to write…' : 'Nothing yet · click a line to write a note for the meeting…'}">`
          : `<div class="mempty">${ents.length ? '' : 'Nothing written for this week yet. '}Pick your name to write here.</div>`}
        ${'<div class="mline" data-nb-mline></div>'.repeat(40)}</div></aside>`;
  }
  async function meetAdd(ta) {
    const text = ta.value.trim(); if (!text) return;
    const id = meetId(st.week), s = weekStart(st.week);
    let n = (H().list() || []).find(x => x.id === id);
    if (!n) n = { id, kind: 'pad', meet: true, title: 'Weekly meeting notes · week of ' + md(s), from: me(), at: s.toISOString(), color: 'y', writers: [{ d: 'Everyone' }], entries: [], reviewed: {}, done: {} };
    n.deleted = false;
    n.entries = [...(n.entries || []), { id: nid('e'), by: me(), at: new Date().toISOString(), text, files: [] }];
    ta.value = '';
    try { await put(n); } catch (e) { ta.value = text; H().toast('⚠ Not saved: ' + (e.message || e)); return; }
    const box = document.querySelector('.nb-meet [data-nb-meetin]'); box?.focus();
  }
  async function meetDel(eid) {
    if (!(await H().ask({ title: 'Take this note out?', html: '<p>It goes away for everyone.</p>', yes: '🗑 Take it out', no: 'Go back', danger: true }))) return;
    const n = (H().list() || []).find(x => x.id === meetId(st.week)); if (!n) return;
    n.entries = (n.entries || []).filter(e => e.id !== eid);
    await put(n);
  }
  // show the line being written on (the empty lines under it are only paper)
  const meetBottom = root => { const p = root.querySelector('[data-nb-mp]'), i = p?.querySelector('[data-nb-meetin]'); if (p && i) p.scrollTop = Math.max(0, i.offsetTop - p.clientHeight + 90); };
  NB.wirePage = root => {
    root = root || document;
    const box = root.querySelector('.nb'); if (!box || box._nb) return; box._nb = 1;
    box.addEventListener('click', e => {
      if (e.target.closest('[data-nb-pickme]')) { Promise.resolve(H().pickMe()).then(() => { lastSig = ''; redrawPage(); draw(); }); return; }
      if (e.target.closest('[data-nb-doneall]')) { st.doneAll = true; redrawPage(); return; }
      const wk = e.target.closest('[data-nb-wk]');
      if (wk) { st.week = +wk.dataset.nbWk === 0 ? 0 : st.week + +wk.dataset.nbWk; redrawPage(); return; }
      if (e.target.closest('[data-nb-meetgo]')) { meetAdd(box.querySelector('[data-nb-meetin]')); return; }
      const md0 = e.target.closest('[data-nb-mdel]'); if (md0) { meetDel(md0.dataset.nbMdel); return; }
      const t = e.target.closest('[data-nb-tab],[data-nb-new],[data-nb-open],[data-nb-people]'); if (!t) return;
      if (t.dataset.nbTab) { st.tab = t.dataset.nbTab; redrawPage(); }
      else if (t.dataset.nbNew) (t.dataset.nbNew === 'sticky' ? quickCompose() : compose(t.dataset.nbNew));
      else if (t.dataset.nbOpen) openNote(t.dataset.nbOpen);
      else if ('nbPeople' in t.dataset) peopleWin();
    });
    const mi = box.querySelector('[data-nb-meetin]');
    if (mi) {
      box.querySelectorAll('[data-nb-mline]').forEach(l => l.onclick = () => mi.focus());

      mi.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); meetAdd(mi); } });
    }
    meetBottom(box);
    const q = box.querySelector('[data-nb-q]');
    q?.addEventListener('input', () => { st.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { redrawPage(); const n = document.querySelector('.nb [data-nb-q]'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length); }, 250); });
  };
  function redrawPage() {
    const b = document.querySelector('.nb'); if (!b) return; const host = b.parentNode;
    // keep what is being typed in the meeting box, and where the meeting paper was scrolled to
    const oi = b.querySelector('[data-nb-meetin]'), op = b.querySelector('[data-nb-mp]');
    const typed = oi?.value || '', focused = oi && document.activeElement === oi, wk = b.querySelector('.nb-meet small')?.textContent;
    const atEnd = !op || !oi || op.scrollTop + op.clientHeight >= oi.offsetTop + 20, top = op?.scrollTop || 0;
    const tmp = document.createElement('div'); tmp.innerHTML = NB.pageHtml(); host.replaceChild(tmp.firstElementChild, b); NB.wirePage(host);
    const ni = host.querySelector('.nb [data-nb-meetin]'), np = host.querySelector('.nb [data-nb-mp]');
    const sameWk = wk === host.querySelector('.nb-meet small')?.textContent;
    if (ni && typed && sameWk) { ni.value = typed; ni.dispatchEvent(new Event('input')); }
    if (ni && focused) { ni.focus(); ni.setSelectionRange(ni.value.length, ni.value.length); }
    if (np && !atEnd && sameWk) np.scrollTop = top;
  }

  // ---------- windows ----------
  const stack = [];   // ‹ goes back ONE window
  function win(title, body, foot, o = {}) {
    css();
    const ov = document.createElement('div'); ov.className = 'nb-ov';
    ov.innerHTML = `<div class="nb-win ${o.wide ? 'wide' : ''} ${o.cls || ''}" role="dialog" aria-label="${esc(title)}">
      <div class="nb-wh ${o.headCls || ''}">${stack.length || o.back ? '<button type="button" class="nb-back" data-nb-back aria-label="Back">‹</button>' : ''}<h2>${title}</h2><button type="button" class="nb-x" data-nb-x>✕ Close</button></div>
      ${body}${foot ? `<div class="nb-wf">${foot}</div>` : ''}</div>`;
    // over the host's own open <dialog> (it would make this unclickable), else on the body
    const top = [...document.querySelectorAll('dialog[open]')].pop();
    (top || document.body).appendChild(ov);
    const close = (all) => { ov.remove(); const i = stack.indexOf(ov); if (i >= 0) stack.splice(i, 1); if (!all && ov._back) ov._back(); o.onClose?.(); draw(); };
    ov._close = close; ov._back = o.back || null;
    ov.querySelector('[data-nb-x]').onclick = () => close(true);
    ov.querySelector('[data-nb-back]')?.addEventListener('click', () => close(false));
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(true); });
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } });
    stack.push(ov);
    return ov;
  }

  // recipient chips (departments + people) + a box to type any name
  function targetsHtml(name, sel, label) {
    const ppl = [...new Set([...people().map(p => p.name), ...notes().map(n => n.from)].filter(Boolean))].filter(x => !same(x, me())).sort();
    const on = t => (sel || []).some(x => (x.d && x.d === t.d) || (x.p && same(x.p, t.p)));
    const extra = (sel || []).filter(x => x.p && !ppl.some(p => same(p, x.p)) && !same(x.p, me()));
    return `<label class="nb-lbl">${label}</label><div class="nb-chips" data-nb-tg="${name}">
      ${name === 'to' && me() ? `<button type="button" class="nb-chip ${on({ p: me() }) ? 'on' : ''}" data-p="${esc(me())}">📌 Me (a note to myself)</button>` : ''}
      ${DEPTS.map(d => `<button type="button" class="nb-chip dept ${on({ d }) ? 'on' : ''}" data-d="${esc(d)}">👥 ${esc(d)}</button>`).join('')}
      ${[...ppl, ...extra.map(x => x.p)].map(p => `<button type="button" class="nb-chip ${on({ p }) ? 'on' : ''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}
      <input class="nb-in" style="width:150px;padding:5px 9px;font-size:12.5px" placeholder="+ Type a name" data-nb-tgadd></div>`;
  }
  function wireTargets(root) {
    root.querySelectorAll('[data-nb-tg]').forEach(g => {
      g.addEventListener('click', e => { const c = e.target.closest('.nb-chip'); if (c) c.classList.toggle('on'); });
      const inp = g.querySelector('[data-nb-tgadd]');
      const add = () => { const v = inp.value.trim(); if (!v) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'nb-chip on'; b.dataset.p = v; b.textContent = v; g.insertBefore(b, inp); inp.value = ''; };
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } });
      inp.addEventListener('blur', add);
    });
  }
  const readTargets = (root, name) => [...root.querySelectorAll(`[data-nb-tg="${name}"] .nb-chip.on`)].map(c => c.dataset.d ? { d: c.dataset.d } : { p: c.dataset.p });

  // attachments: pictures are made small (1400 px JPEG); other files up to 1.5 MB; screenshots can be pasted (Ctrl+V)
  async function readFile(f) {
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
    if (/^image\//.test(f.type) && !/gif|svg/.test(f.type)) {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = data; });
      const k = Math.min(1, 1400 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { id: nid('f'), name: f.name || 'Screenshot.jpg', type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.8) };
    }
    if (f.size > 1.5e6) { H().toast('⚠ ' + (f.name || 'That file') + ' is too big (1.5 MB at most). Pictures are fine at any size.'); return null; }
    return { id: nid('f'), name: f.name || 'File', type: f.type, data };
  }
  const filesHtml = (files, rm) => (files || []).length ? `<div class="nb-files">${files.map(f => `<span class="nb-file" data-nb-file="${f.id}">${/^image/.test(f.type) ? `<img src="${f.data}" alt="">` : '📄'}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name)}</span>${rm ? `<button type="button" class="rm" data-nb-rmfile="${f.id}" title="Remove">✕</button>` : ''}</span>`).join('')}</div>` : '';
  function openFile(f) {
    if (!f) return;
    if (/^image/.test(f.type)) { const w = win(esc(f.name), `<div class="nb-wb" style="text-align:center;background:#111"><img src="${f.data}" style="max-width:100%;max-height:75vh" alt=""></div>`, `<a class="nb-btn" href="${f.data}" download="${esc(f.name)}">⬇ Download</a>`, { wide: true }); return w; }
    const a = document.createElement('a'); a.href = f.data; a.download = f.name; a.click();
  }
  // 📎 📷 🎤 under a box; files go into list (array) and redraw with draw()
  function toolsHtml() { return `<div class="nb-tools"><button type="button" class="nb-ico" data-nb-attach title="Attach a file">📎</button><button type="button" class="nb-ico" data-nb-pic title="Add a picture">📷</button><button type="button" class="nb-ico" data-nb-mic title="Talk to type">🎤</button><span class="nb-hint">Paste a screenshot with Ctrl+V</span>
    <input type="file" hidden multiple data-nb-fin><input type="file" hidden accept="image/*" multiple data-nb-pin></div>`; }
  function wireTools(root, ta, list, redraw) {
    const fin = root.querySelector('[data-nb-fin]'), pin = root.querySelector('[data-nb-pin]');
    const take = async fs => { for (const f of fs) { const x = await readFile(f).catch(() => null); if (x) list.push(x); } redraw(); };
    root.querySelector('[data-nb-attach]').onclick = () => fin.click();
    root.querySelector('[data-nb-pic]').onclick = () => pin.click();
    fin.onchange = () => { take([...fin.files]); fin.value = ''; };
    pin.onchange = () => { take([...pin.files]); pin.value = ''; };
    ta.addEventListener('paste', e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); take(fs); } });
    root.addEventListener('click', e => { const r = e.target.closest('[data-nb-rmfile]'); if (r) { e.stopPropagation(); const i = list.findIndex(f => f.id === r.dataset.nbRmfile); if (i >= 0) list.splice(i, 1); redraw(); } });
    const mic = root.querySelector('[data-nb-mic]');
    mic.onclick = () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { ta.focus(); H().toast('Tap the 🎤 on your keyboard to talk.'); return; }
      if (mic._rec) { mic._rec.stop(); return; }
      const rec = new SR(); rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = true;
      const start = ta.value;
      rec.onresult = e => { const said = [...e.results].map(r => r[0].transcript).join(' '); ta.value = (start ? start.replace(/\s*$/, ' ') : '') + said; ta.dispatchEvent(new Event('input')); };
      rec.onend = () => { mic._rec = null; mic.classList.remove('rec'); };
      rec.onerror = () => { H().toast('The microphone is not available here. Tap the 🎤 on your keyboard to talk.'); };
      mic._rec = rec; mic.classList.add('rec'); rec.start();
    };
  }
  const jobHtml = (jobId) => { const jobs = H().jobs?.() || []; if (!jobs.length) return '';
    const cur = jobs.find(j => j.id === jobId);
    return `<label class="nb-lbl">Job (optional)</label>${jobBoxHtml(cur?.name)}
      <div class="nb-hint">A note tied to a job also shows in that job's Notes.</div>`; };
  // 🔍 Job search box (owner 2026-12-06: "just have a search bar and the customer auto populates as you type"):
  // our own list under the box (every word must match the job name), tap one to pick it
  const jobBoxHtml = (val = '') => `<div class="nb-jsr"><input class="nb-in" data-nb-job autocomplete="off" placeholder="🔍 Search a customer / job (optional)" value="${esc(val)}"><div class="nb-jsl" hidden></div></div>`;
  function wireJobBoxes(root) {
    root.querySelectorAll('.nb-jsr').forEach(box => {
      const inp = box.querySelector('[data-nb-job]'), list = box.querySelector('.nb-jsl'); let hit = [], at = 0;
      const show = () => {
        const words = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (!words.length) { list.hidden = true; return; }
        hit = (H().jobs?.() || []).filter(j => { const s = j.name.toLowerCase(); return words.every(w => s.includes(w)); })
          .sort((a, b) => (b.name.toLowerCase().startsWith(words[0]) - a.name.toLowerCase().startsWith(words[0])) || a.name.localeCompare(b.name)).slice(0, 8);
        if (hit.length === 1 && same(hit[0].name, inp.value)) { list.hidden = true; return; }
        at = 0;
        list.innerHTML = hit.length ? hit.map((j, i) => `<button type="button" data-i="${i}" class="${i ? '' : 'on'}">${esc(j.name)}</button>`).join('') : '<div class="no">No job matches that</div>';
        list.hidden = false;
        list.querySelectorAll('[data-i]').forEach(b => b.onmousedown = e => { e.preventDefault(); pick(hit[+b.dataset.i]); });
      };
      const pick = j => { if (!j) return; inp.value = j.name; list.hidden = true; inp.classList.add('picked'); };
      inp.addEventListener('input', () => { inp.classList.remove('picked'); show(); });
      inp.addEventListener('focus', show);
      inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
      inp.addEventListener('keydown', e => {
        if (list.hidden || !hit.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : hit.length - 1)) % hit.length; list.querySelectorAll('[data-i]').forEach((b, i) => b.classList.toggle('on', i === at)); }
        else if (e.key === 'Enter') { e.preventDefault(); pick(hit[at]); }
        else if (e.key === 'Escape') { e.stopPropagation(); list.hidden = true; }
      });
    });
  }
  const readJob = root => { const v = root.querySelector('[data-nb-job]')?.value.trim(); if (!v) return {}; const j = (H().jobs?.() || []).find(x => same(x.name, v)); return j ? { jobId: j.id, jobName: j.name } : { jobName: v }; };

  // ＋ Sticky note / 📝 New notepad (also editing my own). ONE window: its button is the check.
  function compose(kind, n, o = {}) {
    if (!me()) { H().toast('Pick your name first.'); return; }
    const edit = !!n; n = n ? JSON.parse(JSON.stringify(n)) : (kind === 'sticky' ? { kind, color: 'y', to: o.to || [], files: [] } : { kind, color: 'b', writers: [{ p: me() }], passTo: [] });
    const files = n.files || [];
    const isTpl = n.kind === 'tpl';
    const body = kind === 'sticky' ? `<div class="nb-wb">
        ${targetsHtml('to', n.to, 'Send to · tap departments or people')}
        <label class="nb-lbl">Note</label><textarea class="nb-ta" data-nb-text placeholder="Write it like a sticky note…">${esc(n.text || '')}</textarea>
        ${toolsHtml()}<div data-nb-files>${filesHtml(files, true)}</div>
        <label class="nb-lbl">Color</label><div class="nb-colors">${COLORS.map(([c, l]) => `<button type="button" class="nb-cl nb-${c} ${n.color === c ? 'on' : ''}" data-c="${c}" title="${l}"></button>`).join('')}<span class="nb-hint" style="margin:8px 0 0 6px">Red = urgent (it can only be snoozed 15 min)</span></div>
        ${jobHtml(n.jobId)}</div>`
      : `<div class="nb-wb">
        <label class="nb-lbl">Name of the notepad</label><input class="nb-in" data-nb-title placeholder="e.g. Weekend Dispatch Notepad, Company Meeting…" value="${esc(n.title || '')}">
        ${targetsHtml('writers', n.writers, 'Who writes in it')}
        ${targetsHtml('passTo', n.passTo, 'Pass it to (optional) · they get it on their screen')}
        ${edit && !isTpl ? '' : `<label class="nb-lbl"><input type="checkbox" data-nb-rep ${isTpl ? 'checked' : ''}> 🔁 Repeat every week (a fresh notepad starts by itself)</label>`}
        <div data-nb-once ${isTpl ? 'hidden' : ''}><label class="nb-lbl">Pass it on by itself (optional)</label><input type="datetime-local" class="nb-in" data-nb-passat value="${n.passAt ? toLocal(n.passAt) : ''}"></div>
        <div data-nb-recur ${isTpl ? '' : 'hidden'}><div class="nb-row2">
          <div><label class="nb-lbl">A new one starts every</label><select class="nb-in" data-nb-sdow>${DOW.map((d, i) => `<option value="${i}" ${(n.startDow ?? 5) == i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
          <div><label class="nb-lbl">at</label><input type="time" class="nb-in" data-nb-stime value="${esc(n.startTime || '17:00')}"></div></div>
          <div class="nb-row2"><div><label class="nb-lbl">It passes on every</label><select class="nb-in" data-nb-pdow>${DOW.map((d, i) => `<option value="${i}" ${(n.passDow ?? 1) == i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
          <div><label class="nb-lbl">at</label><input type="time" class="nb-in" data-nb-ptime value="${esc(n.passTime || '07:00')}"></div></div>
          ${edit && isTpl ? `<label class="nb-lbl"><input type="checkbox" data-nb-off ${n.off ? 'checked' : ''}> Paused (no new notepads for now)</label>` : ''}</div>
        <label class="nb-lbl">Color</label><div class="nb-colors">${COLORS.slice(0, 4).map(([c, l]) => `<button type="button" class="nb-cl nb-${c} ${n.color === c ? 'on' : ''}" data-c="${c}" title="${l}"></button>`).join('')}</div>
        ${jobHtml(n.jobId)}</div>`;
    const btn = edit ? '💾 Save changes' : kind === 'sticky' ? '📤 Send sticky note' : isTpl ? '🔁 Save repeating notepad' : '📝 Start notepad';
    const w = win(kind === 'sticky' ? (edit ? 'Change sticky note' : '＋ Sticky note') : edit ? (isTpl ? 'Change repeating notepad' : 'Change notepad') : '📝 New notepad', body,
      `${edit ? '<button type="button" class="nb-btn red" data-nb-del>🗑 Delete</button><span class="sp"></span>' : ''}<button type="button" class="nb-btn" data-nb-cancel>Cancel</button><button type="button" class="nb-btn pri" data-nb-go>${btn}</button>`, { back: o.back });
    wireTargets(w); wireJobBoxes(w);
    w.querySelector('[data-nb-cancel]').onclick = () => w._close(false);
    w.querySelectorAll('.nb-cl').forEach(b => b.onclick = () => { w.querySelectorAll('.nb-cl').forEach(x => x.classList.toggle('on', x === b)); });
    const rep = w.querySelector('[data-nb-rep]');
    const btnGo = w.querySelector('[data-nb-go]');
    rep?.addEventListener('change', () => { w.querySelector('[data-nb-recur]').hidden = !rep.checked; w.querySelector('[data-nb-once]').hidden = rep.checked; if (!edit) btnGo.textContent = rep.checked ? '🔁 Save repeating notepad' : '📝 Start notepad'; });
    const ta = w.querySelector('[data-nb-text]');
    if (ta) wireTools(w, ta, files, () => { w.querySelector('[data-nb-files]').innerHTML = filesHtml(files, true); });
    (ta || w.querySelector('[data-nb-title]')).focus();
    w.querySelector('[data-nb-del]')?.addEventListener('click', async () => { if (await H().ask({ title: 'Delete this ' + (kind === 'sticky' ? 'sticky note' : 'notepad') + '?', html: '<p>It goes away for everyone.</p>', yes: '🗑 Delete', no: 'Go back', danger: true })) { n.deleted = true; await put(n); stack.slice().forEach(x => x._close(true)); } });
    btnGo.onclick = async () => {
      const color = w.querySelector('.nb-cl.on')?.dataset.c || 'y';
      Object.assign(n, readJob(w), { color });
      if (!w.querySelector('[data-nb-job]')?.value.trim()) { delete n.jobId; delete n.jobName; }
      if (kind === 'sticky') {
        n.to = readTargets(w, 'to'); n.text = ta.value.trim(); n.files = files;
        if (!n.to.length) { H().toast('Tap who it goes to.'); return; }
        if (!n.text && !files.length) { H().toast('Write the note first.'); ta.focus(); return; }
        n.toNames = namesOf(n.to);
      } else {
        n.title = w.querySelector('[data-nb-title]').value.trim(); n.writers = readTargets(w, 'writers'); n.passTo = readTargets(w, 'passTo');
        if (!n.title) { H().toast('Give the notepad a name.'); return; }
        if (!n.writers.length) n.writers = [{ p: me() }];
        if (rep?.checked || isTpl) {
          n.kind = 'tpl'; n.startDow = +w.querySelector('[data-nb-sdow]').value; n.startTime = w.querySelector('[data-nb-stime]').value || '17:00';
          n.passDow = +w.querySelector('[data-nb-pdow]').value; n.passTime = w.querySelector('[data-nb-ptime]').value || '07:00';
          n.off = !!w.querySelector('[data-nb-off]')?.checked;
          if (!n.passTo.length) { H().toast('Pick who it passes to.'); return; }
        } else { const v = w.querySelector('[data-nb-passat]').value; n.passAt = v ? new Date(v).toISOString() : ''; n.entries ||= []; }
      }
      if (!edit) { n.id = nid(n.kind === 'sticky' ? 'nbs_' : n.kind === 'tpl' ? 'nbt_' : 'nbp_'); n.from = me(); n.at = new Date().toISOString(); n.done = {}; n.reviewed = {}; }
      btnGo.disabled = true;
      try { await put(n); } catch (e) { btnGo.disabled = false; H().toast('⚠ Not saved: ' + (e.message || e)); return; }
      w._close(true);
      H().toast(edit ? '✓ Saved' : kind === 'sticky' ? '📤 Sent to ' + tLabel(n.to) : n.kind === 'tpl' ? '🔁 Saved. The first one starts ' + DOW[n.startDow] : '📝 Notepad started');
      if (!edit) { if (kind === 'sticky') st.tab = 'sent'; else st.tab = 'shared'; redrawPage(); if (n.kind === 'tpl') sweep(); }
    };
    return w;
  }
  // ＋ Sticky note (owner 2026-12-06): ONE pop-up with the 4 kinds side by side. Type straight on the one you want,
  // tap who it goes to, 📎 📷 🎤 📁 job if needed, then 📤 Send note on that card. That card is sent, the others are ignored.
  function quickCompose() {
    if (!me()) { H().toast('Pick your name first.'); return; }
    const to = [{ l: '📌 Me', t: { p: me() } }, ...QUICK_TO.filter(x => !(x.t.p && samePerson(x.t.p, me())))];
    const jobs = H().jobs?.() || [];
    const card = k => `<div class="nb-qc nb-${k.c}" data-qc="${k.c}">
        <div class="qh"><span class="qi">${k.ico}</span><b>${k.t}</b><small>${k.hint}</small></div>
        <textarea class="qt" data-nb-text placeholder="Write it here…"></textarea>
        <div data-nb-files></div>
        <div class="qto"><span>To</span>${to.map((x, i) => `<button type="button" class="nb-chip" data-qto="${i}">${esc(x.l)}</button>`).join('')}</div>
        ${toolsHtml().replace('<span class="nb-hint">Paste a screenshot with Ctrl+V</span>', jobs.length ? jobBoxHtml() : '')}
        <button type="button" class="qsend" data-qsend>📤 Send note</button></div>`;
    const w = win('＋ Sticky note', `<div class="nb-wb"><div class="nb-qgrid">${KINDS.map(card).join('')}</div>
      <div class="nb-hint" style="text-align:center">Type on the card you want, pick who it goes to, then 📤 Send note. Paste a screenshot with Ctrl+V.</div></div>`, '', { cls: 'nb-qwin' });
    w.querySelectorAll('[data-qc]').forEach(c => {
      const files = [], ta = c.querySelector('[data-nb-text]');
      wireTools(c, ta, files, () => { c.querySelector('[data-nb-files]').innerHTML = filesHtml(files, true); });
      c.querySelectorAll('[data-qto]').forEach(b => b.onclick = () => b.classList.toggle('on'));
      wireJobBoxes(c);
      const send = c.querySelector('[data-qsend]');
      send.onclick = async () => {
        const text = ta.value.trim(), tgt = [...c.querySelectorAll('[data-qto].on')].map(b => to[+b.dataset.qto].t);
        if (!text && !files.length) { H().toast('Write the note first.'); ta.focus(); return; }
        if (!tgt.length) { H().toast('Tap who it goes to.'); return; }
        const n = { id: nid('nbs_'), kind: 'sticky', from: me(), at: new Date().toISOString(), color: c.dataset.qc, to: tgt, toNames: namesOf(tgt), text, files, done: {}, reviewed: {}, ...readJob(c) };
        send.disabled = true;
        try { await put(n); } catch (e) { send.disabled = false; H().toast('⚠ Not saved: ' + (e.message || e)); return; }
        w._close(true); H().toast('📤 Sent to ' + tLabel(tgt));
      };
    });
    if (!H().phone?.()) w.querySelector('[data-nb-text]').focus();
    return w;
  }
  // 🗒️ Sticky note widget (owner 2026-12-06, Office Dashboard): ONE post-it card. The kinds are tabs across the top
  // (Action first, then Urgent, Info, General), each in its own color; picking one turns the whole note that color.
  // Same To / 📎 📷 🎤 / job search / 📤 Send note as the ＋ Sticky note window.
  const W_KINDS = ['g', 'r', 'b', 'y'].map(c => KINDS.find(k => k.c === c));
  let wColor = 'g';
  NB.widgetHtml = (attrs = '') => {
    css();
    const to = [{ l: '📌 Me', t: { p: me() } }, ...QUICK_TO.filter(x => !(x.t.p && samePerson(x.t.p, me())))];
    const k = W_KINDS.find(x => x.c === wColor) || W_KINDS[0], jobs = H()?.jobs?.() || [];
    return `<div class="nb-wpost nb-qc nb-${k.c}" data-nb-widget ${attrs}>
      <div class="wtabs">${W_KINDS.map(x => `<button type="button" class="wtab wt-${x.c} ${x.c === k.c ? 'on' : ''}" data-wkind="${x.c}">${x.ico} ${x.t}</button>`).join('')}</div>
      <small class="whint">${k.hint}</small>
      <textarea class="qt" data-nb-text placeholder="${me() ? 'Write it here…' : 'Pick your name first (top right) to send notes'}"></textarea>
      <div data-nb-files></div>
      <div class="qto"><span>To</span>${to.map((x, i) => `<button type="button" class="nb-chip" data-qto="${i}">${esc(x.l)}</button>`).join('')}</div>
      ${toolsHtml().replace('<span class="nb-hint">Paste a screenshot with Ctrl+V</span>', jobs.length ? jobBoxHtml() : '')}
      <button type="button" class="qsend" data-qsend>📤 Send note</button></div>`;
  };
  NB.wireWidget = root => {
    const c = (root || document).querySelector('[data-nb-widget]'); if (!c || c._nb) return; c._nb = 1;
    const to = [{ l: '📌 Me', t: { p: me() } }, ...QUICK_TO.filter(x => !(x.t.p && samePerson(x.t.p, me())))];
    const files = [];
    const ta = c.querySelector('[data-nb-text]');
    const drawFiles = () => { c.querySelector('[data-nb-files]').innerHTML = filesHtml(files, true); };
    wireTools(c, ta, files, drawFiles);
    wireJobBoxes(c);
    c.querySelectorAll('[data-wkind]').forEach(b => b.onclick = () => {
      wColor = b.dataset.wkind; const k = W_KINDS.find(x => x.c === wColor);
      KINDS.forEach(x => c.classList.remove('nb-' + x.c)); c.classList.add('nb-' + wColor);
      c.querySelectorAll('[data-wkind]').forEach(x => x.classList.toggle('on', x === b));
      c.querySelector('.whint').textContent = k.hint; ta.focus();
    });
    c.querySelectorAll('[data-qto]').forEach(b => b.onclick = () => b.classList.toggle('on'));
    const send = c.querySelector('[data-qsend]');
    send.onclick = async () => {
      if (!me()) { H().toast('Pick your name first.'); return; }
      const text = ta.value.trim(), tgt = [...c.querySelectorAll('[data-qto].on')].map(b => to[+b.dataset.qto].t);
      if (!text && !files.length) { H().toast('Write the note first.'); ta.focus(); return; }
      if (!tgt.length) { H().toast('Tap who it goes to.'); return; }
      const n = { id: nid('nbs_'), kind: 'sticky', from: me(), at: new Date().toISOString(), color: wColor, to: tgt, toNames: namesOf(tgt), text, files: files.slice(), done: {}, reviewed: {}, ...readJob(c) };
      send.disabled = true;
      try { await put(n); } catch (e) { H().toast('⚠ Not saved: ' + (e.message || e)); send.disabled = false; return; }
      send.disabled = false; ta.value = ''; files.splice(0); drawFiles();
      c.querySelectorAll('[data-qto].on').forEach(b => b.classList.remove('on'));
      const jb = c.querySelector('[data-nb-job]'); if (jb) { jb.value = ''; jb.classList.remove('picked'); }
      H().toast('📤 Sent to ' + tLabel(tgt));
    };
  };
  const toLocal = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  function openNote(id, o = {}) {
    const n = notes().find(x => x.id === id); if (!n) { H().toast('That note is gone.'); return; }
    if (n.kind === 'sticky') return stickyWin(n, o);
    if (n.kind === 'tpl') return compose('pad', n, o);
    return padWin(n, o);
  }
  NB.open = openNote;

  function stickyWin(n, o = {}) {
    const mine = same(n.from, me()), dc = doneCount(n), forMe = isFor(n);
    const body = `<div class="nb-wb"><div style="display:flex;justify-content:center;padding:8px 0 4px"><div class="nb-stk nb-${n.color || 'y'}" style="width:min(380px,100%);cursor:default;min-height:180px">
      ${kindTag(n)}<div class="nb-from">From ${esc(n.from)} → ${esc(tLabel(n.to))} · ${esc(when(n.at))}</div>
      <div class="nb-txt" style="max-height:none">${esc(n.text)}</div>${filesHtml(n.files)}
      ${n.jobName ? `<span class="nb-job" ${n.jobId ? `data-nb-job-open="${n.jobId}" style="cursor:pointer"` : ''}>📁 ${esc(n.jobName)}</span>` : ''}</div></div>
      ${dc.names.length ? `<div class="nb-status">${dc.done.length ? `<span class="dn">✓ Done: ${esc(dc.done.join(', '))}</span><br>` : ''}${dc.names.length > dc.done.length ? `<span class="wt">⏳ Not yet: ${esc(dc.names.filter(x => !didIt(n, x)).join(', '))}</span>` : ''}</div>` : ''}
      ${(n.replies || []).length ? `<div class="nb-replies">${n.replies.map(r => `<div class="nb-rep"><b>${esc(r.by)}</b> · <span style="color:#7b8798;font-size:11.5px">${esc(when(r.at))}</span><br>${esc(r.text)}</div>`).join('')}</div>` : ''}
      <label class="nb-lbl" style="margin-top:14px">Write back</label><div style="display:flex;gap:6px"><input class="nb-in" data-nb-rep placeholder="Your answer goes back to ${esc(mine ? 'everyone on it' : n.from)}…"><button type="button" class="nb-btn pri" data-nb-repgo>➤</button></div></div>`;
    const foot = `${mine || owner() ? '<button type="button" class="nb-btn" data-nb-edit>✏️ Change</button>' : ''}<span class="sp"></span>
      ${forMe ? (myDone(n) ? '<button type="button" class="nb-btn" data-nb-undone>↩ Not done</button>' : '<button type="button" class="nb-btn ok" data-nb-done>✓ Done</button>') : ''}`;
    const w = win('🗒️ Sticky note', body, foot, { back: o.back });
    w.querySelector('[data-nb-edit]')?.addEventListener('click', () => { w._close(true); compose('sticky', n); });
    w.querySelector('[data-nb-done]')?.addEventListener('click', async () => { await setDone(n, true); w._close(true); });
    w.querySelector('[data-nb-undone]')?.addEventListener('click', async () => { await setDone(n, false); w._close(true); });
    w.querySelector('[data-nb-job-open]')?.addEventListener('click', () => { w._close(true); H().openJob?.(n.jobId); });
    w.querySelectorAll('[data-nb-file]').forEach(f => f.onclick = () => openFile((n.files || []).find(x => x.id === f.dataset.nbFile)));
    const ri = w.querySelector('[data-nb-rep]');
    const go = async () => { if (await reply(n, ri.value)) w._close(true); };
    w.querySelector('[data-nb-repgo]').onclick = go; ri.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }
  async function setDone(n, on) {
    const cur = notes().find(x => x.id === n.id) || n;
    const k = forName(cur); cur.done = { ...(cur.done || {}) };
    if (on) cur.done[k] = new Date().toISOString(); else Object.keys(cur.done).filter(x => samePerson(x, k)).forEach(x => delete cur.done[x]);
    await put(cur); if (on) H().toast('✓ Done · it is off your screen');
  }
  // A reply = a line on the sticky + a new sticky back to the sender (so it pops up on THEIR screen)
  async function reply(n, text) {
    text = String(text || '').trim(); if (!text) return false;
    const cur = notes().find(x => x.id === n.id) || n;
    cur.replies = [...(cur.replies || []), { id: nid('r'), by: me(), at: new Date().toISOString(), text }];
    await put(cur);
    const to = same(cur.from, me()) ? (cur.toNames || namesOf(cur.to)).map(p => ({ p })) : [{ p: cur.from }];
    const back = { id: nid('nbs_'), kind: 'sticky', from: me(), at: new Date().toISOString(), color: cur.color === 'r' ? 'r' : cur.color || 'y', to, toNames: namesOf(to),
      text: `↩ Re: “${String(cur.text || '').slice(0, 60)}${String(cur.text || '').length > 60 ? '…' : ''}”\n${text}`, replyTo: cur.id, jobId: cur.jobId, jobName: cur.jobName, done: {}, files: [] };
    await put(back);
    H().toast('💬 Sent back to ' + tLabel(to));
    return true;
  }

  // 📝 a notepad: lined paper, entries stamped, add / pass / mark reviewed
  function padWin(n, o = {}) {
    const write = canWrite(n);
    const files = [];
    const last = (n.passes || []).slice(-1)[0];
    const banner = padNeedsMe(n) ? `<div class="nb-banner pass">✋ <b>${esc(last.by)}</b> passed this to you · ${esc(when(last.at))}<span class="sp"></span><button type="button" class="nb-btn ok sm" data-nb-review>✓ Mark reviewed</button></div>`
      : !write ? `<div class="nb-banner ro">👁 Read only. ${last ? `It was passed to ${esc(tLabel(n.writers))}.` : `Only ${esc(tLabel(n.writers))} can write in it.`}</div>` : '';
    const rev = Object.keys(n.reviewed || {});
    const paper = () => (n.entries || []).length ? n.entries.map(e => `<div class="nb-ent"><span class="st"><b>${esc(e.by)}</b> · ${esc(shortWhen(e.at))}</span><span class="tx">${esc(e.text)}${filesHtml(e.files)}</span>${write && same(e.by, me()) ? `<button type="button" class="del" data-nb-delent="${e.id}" title="Take it out">✕</button>` : ''}</div>`).join('') : '<div style="color:#8a94a6">Nothing written yet.</div>';
    const body = `<div class="nb-ppl"><span>✍️ Writing now: <b>${esc(tLabel(n.writers))}</b></span>${(n.passTo || []).length ? `<span>➜ Passes to: <b>${esc(tLabel(n.passTo))}</b>${n.passAt ? ' · ' + esc(when(n.passAt)) : ''}</span>` : ''}${(n.prev || []).length ? `<span>Wrote before: <b>${esc(n.prev.join(', '))}</b></span>` : ''}${rev.length ? `<span>✓ Reviewed: <b>${esc(rev.join(', '))}</b></span>` : ''}${n.jobName ? `<span ${n.jobId ? `data-nb-job-open="${n.jobId}" style="cursor:pointer;color:#1f5fa8"` : ''}>📁 ${esc(n.jobName)}</span>` : ''}</div>
      ${banner}<div class="nb-paper" data-nb-paper>${paper()}</div>
      ${write ? `<div class="nb-add" style="flex-direction:column;align-items:stretch"><div style="display:flex;gap:8px;align-items:flex-end"><textarea data-nb-entry rows="1" placeholder="Add an entry… (your name and the time are added for you)"></textarea><button type="button" class="nb-send" data-nb-addent title="Add it">➤</button></div>${toolsHtml()}<div data-nb-files></div></div>` : ''}`;
    const foot = `${same(n.from, me()) || owner() ? '<button type="button" class="nb-btn" data-nb-edit>✏️ Change</button>' : ''}<span class="sp"></span>${write ? '<button type="button" class="nb-btn pri" data-nb-pass>✈ Pass it on</button>' : ''}`;
    const w = win('📝 ' + esc(n.title || 'Notepad'), body, foot, { wide: true, cls: 'nb-pw', headCls: 'pwh', back: o.back });
    const pp = w.querySelector('[data-nb-paper]'); pp.scrollTop = pp.scrollHeight;
    const wireEnt = () => {
      w.querySelectorAll('[data-nb-file]').forEach(f => f.onclick = () => openFile([...(n.entries || []).flatMap(e => e.files || []), ...files].find(x => x.id === f.dataset.nbFile)));
      w.querySelectorAll('[data-nb-delent]').forEach(b => b.onclick = async () => {
        if (!(await H().ask({ title: 'Take this entry out?', yes: '🗑 Take it out', no: 'Go back', danger: true }))) return;
        const cur = notes().find(x => x.id === n.id); cur.entries = (cur.entries || []).filter(e => e.id !== b.dataset.nbDelent); n.entries = cur.entries; await put(cur); pp.innerHTML = paper(); wireEnt(); });
    };
    wireEnt();
    w.querySelector('[data-nb-job-open]')?.addEventListener('click', () => { w._close(true); H().openJob?.(n.jobId); });
    w.querySelector('[data-nb-edit]')?.addEventListener('click', () => { w._close(true); compose('pad', n); });
    w.querySelector('[data-nb-review]')?.addEventListener('click', async () => { const cur = notes().find(x => x.id === n.id); cur.reviewed = { ...(cur.reviewed || {}), [me()]: new Date().toISOString() }; await put(cur); H().toast('✓ Marked reviewed'); w._close(true); });
    w.querySelector('[data-nb-pass]')?.addEventListener('click', () => passWin(n, w));
    const ta = w.querySelector('[data-nb-entry]');
    if (ta) {
      const fbox = w.querySelector('[data-nb-files]');
      wireTools(w, ta, files, () => { fbox.innerHTML = filesHtml(files, true); });
      ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; });
      const add = async () => {
        const text = ta.value.trim(); if (!text && !files.length) return;
        const cur = notes().find(x => x.id === n.id) || n;
        cur.entries = [...(cur.entries || []), { id: nid('e'), by: me(), at: new Date().toISOString(), text, files: files.splice(0) }];
        n.entries = cur.entries; await put(cur);
        ta.value = ''; ta.style.height = ''; fbox.innerHTML = ''; pp.innerHTML = paper(); wireEnt(); pp.scrollTop = pp.scrollHeight; ta.focus();
      };
      w.querySelector('[data-nb-addent]').onclick = add;
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !H().phone?.()) { e.preventDefault(); add(); } });
      if (!H().phone?.()) ta.focus();
    }
  }
  function passWin(n, from) {
    const w = win('✈ Pass it on · ' + esc(n.title), `<div class="nb-wb">${targetsHtml('to', (n.passTo || []).length ? n.passTo : [], 'Pass it to')}
      <p class="nb-hint">They get it on their screen and can write in it. You and the others writing now can still read it but not write in it.</p></div>`,
      `<button type="button" class="nb-btn" data-nb-cancel>Cancel</button><button type="button" class="nb-btn pri" data-nb-go>✈ Pass it on</button>`, { back: () => {} });
    wireTargets(w); wireJobBoxes(w);
    w.querySelector('[data-nb-cancel]').onclick = () => w._close(false);
    w.querySelector('[data-nb-go]').onclick = async () => {
      const to = readTargets(w, 'to'); if (!to.length) { H().toast('Tap who it goes to.'); return; }
      await passPad(n.id, to, me()); w._close(true); from?._close(true); H().toast('✈ Passed to ' + tLabel(to));
    };
  }
  async function passPad(id, to, by) {
    const cur = notes().find(x => x.id === id); if (!cur) return;
    const was = namesOf(cur.writers);
    cur.prev = [...new Set([...(cur.prev || []), ...was, cur.from].filter(Boolean))];
    cur.passes = [...(cur.passes || []), { at: new Date().toISOString(), by, from: was, to }];
    cur.writers = to; cur.passTo = []; cur.passAt = ''; cur.reviewed = {};
    await put(cur);
  }

  // ⚙ People and departments (who is in Office / Dispatch / Technicians)
  function peopleWin() {
    const list = JSON.parse(JSON.stringify(people()));
    const row = (p, i) => `<div class="nb-row" style="cursor:default;flex-wrap:wrap"><input class="nb-in" style="flex:1;min-width:140px" data-i="${i}" data-k="name" value="${esc(p.name)}">
      ${DEPTS.slice(0, 3).map(d => `<label style="font-size:12.5px;white-space:nowrap"><input type="checkbox" data-i="${i}" data-d="${d}" ${(p.depts || []).includes(d) ? 'checked' : ''}> ${d}</label>`).join('')}
      <button type="button" class="nb-btn sm red" data-rm="${i}">✕</button></div>`;
    const w = win('⚙ People & departments', `<div class="nb-wb"><p class="nb-hint" style="margin-top:0">A sticky sent to a department goes to everyone ticked here. Names must match the name people pick in the CRM.</p>
      <div class="nb-rows" data-list>${list.map(row).join('')}</div><button type="button" class="nb-btn" style="margin-top:10px" data-add>+ Add a person</button></div>`,
      `<button type="button" class="nb-btn" data-nb-cancel>Cancel</button><button type="button" class="nb-btn pri" data-nb-go>💾 Save</button>`);
    const box = w.querySelector('[data-list]');
    const read = () => { box.querySelectorAll('[data-k=name]').forEach(inp => list[+inp.dataset.i].name = inp.value.trim()); box.querySelectorAll('[data-d]').forEach(c => { const p = list[+c.dataset.i]; p.depts = (p.depts || []).filter(d => d !== c.dataset.d); if (c.checked) p.depts.push(c.dataset.d); }); };
    w.querySelector('[data-add]').onclick = () => { read(); list.push({ id: nid('pp'), name: '', depts: [] }); box.innerHTML = list.map(row).join(''); box.querySelector(`[data-i="${list.length - 1}"][data-k=name]`).focus(); };
    box.addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (!r) return; read(); list.splice(+r.dataset.rm, 1); box.innerHTML = list.map(row).join(''); });
    w.querySelector('[data-nb-cancel]').onclick = () => w._close(false);
    w.querySelector('[data-nb-go]').onclick = async () => { read(); const clean = list.filter(p => p.name); try { await H().savePeople(clean); } catch (e) { H().toast('⚠ ' + (e.message || e)); return; } w._close(true); H().toast('✓ Saved'); redrawPage(); };
  }

  // ---------- ON-SCREEN stickies (Option A) ----------
  const LS = 'nb-screen';   // per computer / phone: { id: { x, y, min, snooze } }
  const scr = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };
  const setScr = (id, patch) => { const s = scr(); s[id] = { ...(s[id] || {}), ...patch }; try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* full */ } };
  let lastSig = '';
  function draw() {
    // the page redraws only when a note / the name / the people changed (not on every tick)
    const pg = document.querySelector(".nb");
    if (pg && pg.dataset.sig !== pageSig() && !document.querySelector(".nb-ov") && !document.activeElement?.matches?.(".nb [data-nb-q]")) redrawPage();
    const host = H(); if (!host) return;
    let layer = document.getElementById('nbFloat');
    if (!host.canFloat?.() || !me()) { if (layer) layer.innerHTML = ''; return; }
    if (!layer) { css(); layer = document.createElement('div'); layer.id = 'nbFloat'; document.body.appendChild(layer); }
    const s = scr(), now = Date.now();
    const show = notes().filter(n => stickyOpen(n) || padNeedsMe(n)).filter(n => !(s[n.id]?.snooze > now)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const sig = JSON.stringify([show.map(n => [n.id, n.edited, s[n.id]?.min, s[n.id]?.x, s[n.id]?.y]), innerWidth < 700]);
    if (sig === lastSig && layer.childElementCount) return;
    if (layer.contains(document.activeElement) && document.activeElement.value) return;   // typing a reply: wait
    lastSig = sig;
    const big = show.filter(n => !s[n.id]?.min), small = show.filter(n => s[n.id]?.min);
    const W = innerWidth, phone = W < 700;
    layer.innerHTML = big.map((n, i) => {
      const p = s[n.id] || {}; const w = phone ? Math.min(270, W * .88) : n.kind === 'pad' ? 290 : 250;
      // owner 2026-12-06: new ones land in the BOTTOM-LEFT corner, each next one a little up and to the right
      // (a fanned pile); dragged ones stay where they were put. Phones stack them down the middle.
      const k = i % 6, fh = n.kind === "pad" ? 150 : 200;
      const x = Math.max(4, Math.min(W - w - 4, p.x ?? (phone ? (W - w) / 2 : 16 + k * 26)));
      const y = Math.max(60, Math.min(innerHeight - 120, p.y ?? (phone ? 80 + (i % 5) * 46 : innerHeight - fh - 14 - k * 38)));
      return n.kind === 'pad' ? `<div class="nb-fs nb-fpass" data-fs="${n.id}" style="left:${x}px;top:${y}px">
          <div class="pt"><span class="drag">⠿ 📝 Notepad passed to you</span><button type="button" data-fs-min title="Make it small">–</button></div>
          <div class="pb"><b>${esc(n.title)}</b><br>from ${esc((n.passes || []).slice(-1)[0]?.by || n.from)} · ${(n.entries || []).length} entries</div>
          <div class="pa"><button type="button" class="nb-btn pri sm" data-fs-open>Open it</button><button type="button" class="nb-btn sm" data-fs-snz>💤 Later</button></div></div>`
        : `<div class="nb-fs" data-fs="${n.id}" style="left:${x}px;top:${y}px;transform:rotate(${((i % 3) - 1) * 1.2}deg)"><div class="nb-stk nb-${n.color || 'y'}">
          <span class="drag" title="Drag me">⠿⠿</span><div class="bar"><button type="button" data-fs-min title="Make it small">–</button></div>
          <div style="height:16px"></div>${kindTag(n)}<div class="nb-from">From ${esc(n.from)}${samePerson(forName(n), me()) ? "" : " → for " + esc(forName(n))} · ${esc(when(n.at))}</div>
          <div class="nb-txt" data-fs-open title="Open it">${esc(n.text)}</div>
          ${(n.files || []).length ? `<span style="font-size:11px;margin-top:4px">📎 ${n.files.length} attached · <a href="#" data-fs-open>open</a></span>` : ''}
          ${n.jobName ? `<span class="nb-job" ${n.jobId ? 'data-fs-job style="cursor:pointer"' : ''}>📁 ${esc(n.jobName)}</span>` : ''}
          <div class="reply"><input data-fs-rep placeholder="Write back…"><button type="button" data-fs-repgo>➤</button></div>
          <div class="acts"><button type="button" class="snz" data-fs-snz>💤 ${n.color === 'r' ? '15 min' : 'Snooze'}</button><button type="button" class="done" data-fs-done>✓ Done</button></div></div></div>`;
    }).join('') + (small.length ? `<div class="nb-edge">${small.map(n => n.kind === 'pad'
      ? `<button type="button" class="nb-tab pad" data-fs-max="${n.id}">📝 Notepad<small>${esc(n.title)}</small></button>`
      : `<button type="button" class="nb-tab nb-${n.color || 'y'}" data-fs-max="${n.id}">🗒️ ${esc(n.from)}<small>${esc(n.text)}</small></button>`).join('')}</div>` : '');
    layer.querySelectorAll('[data-fs]').forEach(el => wireFloat(el, notes().find(n => n.id === el.dataset.fs)));
    layer.querySelectorAll('[data-fs-max]').forEach(b => b.onclick = () => { setScr(b.dataset.fsMax, { min: false }); lastSig = ''; draw(); });
  }
  NB.draw = draw;
  function wireFloat(el, n) {
    if (!n) return;
    const q = s => el.querySelector(s);
    q('[data-fs-min]').onclick = () => { setScr(n.id, { min: true }); lastSig = ''; draw(); };
    el.querySelectorAll('[data-fs-open]').forEach(b => b.onclick = e => { e.preventDefault(); openNote(n.id); });
    q('[data-fs-job]')?.addEventListener('click', () => H().openJob?.(n.jobId));
    q('[data-fs-done]')?.addEventListener('click', () => setDone(n, true));
    const ri = q('[data-fs-rep]');
    if (ri) { const go = async () => { if (await reply(n, ri.value)) ri.value = ''; }; q('[data-fs-repgo]').onclick = go; ri.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }); }
    const snz = q('[data-fs-snz]');
    snz.onclick = e => {
      e.stopPropagation();
      if (n.kind === 'pad') { setScr(n.id, { snooze: Date.now() + 3600e3 }); lastSig = ''; draw(); H().toast('💤 It comes back in 1 hour'); return; }
      if (n.color === 'r') { setScr(n.id, { snooze: Date.now() + 15 * 60e3 }); lastSig = ''; draw(); H().toast('💤 Back in 15 minutes'); return; }
      el.querySelector('.nb-snzm')?.remove();
      const m = document.createElement('div'); m.className = 'nb-snzm';
      const tom = new Date(); tom.setDate(tom.getDate() + 1); tom.setHours(8, 0, 0, 0);
      [['15 minutes', 15 * 60e3], ['1 hour', 3600e3], ['Tomorrow morning', tom - Date.now()]].forEach(([l, ms]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = '💤 ' + l; b.onclick = () => { setScr(n.id, { snooze: Date.now() + ms }); lastSig = ''; draw(); H().toast('💤 Snoozed · ' + l.toLowerCase()); }; m.appendChild(b); });
      snz.parentNode.appendChild(m);
      setTimeout(() => document.addEventListener('click', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
    };
    // drag by the ⠿ strip (mouse, finger or pen)
    const grip = q('.drag');
    grip.addEventListener('pointerdown', e => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId); el.classList.add('dragging');
      const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = ev => { el.style.left = Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px'; };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); el.classList.remove('dragging'); setScr(n.id, { x: parseFloat(el.style.left), y: parseFloat(el.style.top) }); lastSig = ''; };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
  }
  NB.clearScreen = () => { lastSig = ''; draw(); };

  // ---------- repeating notepads + pass at a set time (any device may do it; the ids make doubles impossible) ----------
  let sweeping = false;
  async function sweep() {
    if (sweeping || !H()?.list) return; sweeping = true;
    try {
      const now = new Date();
      for (const t of notes().filter(n => n.kind === 'tpl' && !n.off)) {
        const st0 = new Date(now); st0.setDate(now.getDate() - ((now.getDay() - t.startDow + 7) % 7));
        const [sh, sm] = String(t.startTime || '17:00').split(':').map(Number); st0.setHours(sh || 0, sm || 0, 0, 0);
        if (st0 > now) st0.setDate(st0.getDate() - 7);
        if (t.at && st0 < new Date(new Date(t.at).getTime() - 7 * 864e5)) continue;
        const day = `${st0.getFullYear()}-${String(st0.getMonth() + 1).padStart(2, '0')}-${String(st0.getDate()).padStart(2, '0')}`;
        const id = `nbp_${t.id}_${day}`;
        const pass = new Date(st0); pass.setDate(st0.getDate() + (((t.passDow - t.startDow + 7) % 7) || 7));
        const [ph, pm] = String(t.passTime || '07:00').split(':').map(Number); pass.setHours(ph || 0, pm || 0, 0, 0);
        if (pass - st0 > 7 * 864e5) pass.setDate(pass.getDate() - 7);
        const have = (H().list() || []).find(n => n.id === id);
        if (!have && now < pass && new Date(t.at || 0) <= now) {
          await H().save({ id, kind: 'pad', tpl: t.id, title: `${t.title} · ${st0.toLocaleDateString([], { month: 'short', day: 'numeric' })}`, from: t.from, at: st0.toISOString(), edited: new Date().toISOString(),
            color: t.color || 'b', writers: t.writers, passTo: t.passTo, passAt: pass.toISOString(), entries: [], reviewed: {}, jobId: t.jobId, jobName: t.jobName });
        }
      }
      for (const n of notes().filter(n => n.kind === 'pad' && n.passAt && (n.passTo || []).length && new Date(n.passAt) <= now)) await passPad(n.id, n.passTo, namesOf(n.writers).join(', ') || 'The set time');
    } catch (e) { console.warn('Notebook sweep', e); }
    sweeping = false; draw();
  }
  NB.sweep = sweep;

  // Job Notes (ServPlus Dispatch): notes / notepads tied to a job show in its Notes card
  NB.jobItems = jobId => notes().filter(n => n.jobId === jobId && n.kind !== 'tpl').map(n => ({ at: n.at, html:
    `<div class="note" data-nk="notebook" data-nb-jopen="${n.id}" style="cursor:pointer"><div class="meta">${esc(when(n.at))} · <strong>📒 Office Notebook</strong></div>${n.kind === 'sticky'
      ? `🗒️ ${esc(n.from)} → ${esc(tLabel(n.to))}: ${esc(n.text)}` : `📝 ${esc(n.title)} · ${(n.entries || []).length} entries`}</div>` }));
  document.addEventListener('click', e => { const t = e.target.closest('[data-nb-jopen]'); if (t) { e.preventDefault(); openNote(t.dataset.nbJopen); } });

  // Keep the screen in step: every 3 s (cheap: draws only when something changed), snoozes coming back, the sweep each minute
  let tick = 0;
  setInterval(() => { draw(); if (++tick % 20 === 1) sweep(); }, 3000);
  addEventListener('resize', () => { lastSig = ''; draw(); });
  setTimeout(draw, 900); setTimeout(sweep, 4000);
  addEventListener('hashchange', () => setTimeout(draw, 300));
})();
