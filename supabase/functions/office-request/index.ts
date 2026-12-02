// 📱 Staff requests by QR code (owner 2026-11-30). The PUBLIC door for the forms staff open by scanning a code on the
// office wall: no login, so it only does two things, and only with the company code printed in the QR code:
//   form → hands out that kind of form (built by the Office CRM and kept in its row "k:qrForms")
//   send → puts what they sent in its own row "qrIn|<id>"; an office computer files it into the right section.
// It never reads or returns anything else in the Office CRM.
// Deploy: Supabase (ServPlus Office) → Edge Functions → Deploy a new function → Via Editor → name "office-request" →
// paste this file → turn Verify JWT OFF. Needs (schema.sql): grant select, insert, update on public.office_rows to service_role.

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const TYPES = ["supplies", "equipment", "truck", "timeoff", "shop"];
// The shop's ONE QR code (type "shop", 2026-11-30 evening): "shop" hands out the equipment board (no prices),
// "send" takes one of these, each with only these boxes (the office computer files it, equipment.js qrShopFile).
const SHOP_ACTS: Record<string, { keys: string[]; need: string[] }> = {
  broken: { keys: ["equip", "text", "wrong", "photo"], need: ["text", "wrong"] },
  note: { keys: ["equip", "text", "photo"], need: ["equip", "text"] },
  part: { keys: ["equip", "item", "cost", "qty", "link", "why", "photo"], need: ["equip", "item"] },
  arrived: { keys: ["part", "problem", "note"], need: ["part"] },
  fixed: { keys: ["equip", "what", "tested", "parts"], need: ["equip", "what", "tested"] },
};
const MAX_PHOTO = 600000;   // the phone shrinks pictures to ~500 px first, so this is plenty

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (!["form", "send", "shop", "status"].includes(body.action) || !TYPES.includes(body.type)) return reply({ error: "This QR code isn’t right. Ask the office for a new one." }, 400);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: rows, error } = await sb.from("office_rows").select("key,data").in("key", ["k:settings", "k:qrForms"]).eq("deleted", false);
  if (error) return reply({ error: "The office server had a problem. Try again in a minute." }, 500);
  const get = (k: string) => rows?.find((r: any) => r.key === k)?.data?.v;
  const code = get("k:settings")?.qrKey;
  if (!code || String(body.k || "") !== code) return reply({ error: "This QR code is no longer active. Ask the office for a new one." }, 403);
  if (body.type === "shop") return shopDoor(sb, body);
  if (body.action === "status") return statusDoor(sb, body);
  const form = get("k:qrForms")?.[body.type];
  if (!form) return reply({ error: "This request form isn’t set up yet. Ask the office." }, 404);
  if (body.action === "form") return reply({ form });

  // send: only the boxes on the form, cleaned up. Pictures go into private file storage "office-files"
  // (owner 2026-11-30: keep the database light); the request keeps only "pic:<file id>".
  const name = String(body.name || "").trim().slice(0, 60);
  if (!name) return reply({ error: "Type your name." }, 400);
  // 🚚 Picked up (owner 2026-12-02): "the guy can indicate he actually went and picked up the part or supply"
  if (body.type === "supplies" && body.values?.act === "pickup") {
    const part = String(body.values.part || "").slice(0, 80), note = String(body.values.note || "").trim().slice(0, 500);
    if (!part) return reply({ error: "Pick what you picked up." }, 400);
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 14);
    // item = "🚚 Picked up: …" so an office screen still on older code files it as a readable line, never a blank request
    const item = String(body.values.item || "🚚 Picked up").slice(0, 200);
    const rec = { id, type: "supplies", name, values: { act: "pickup", part, note, item }, at: Date.now() };
    const { error: e3 } = await sb.from("office_rows").insert({ key: "qrIn|" + id, data: { pos: 0, v: rec }, deleted: false, updated_by: "qr|" + name });
    if (e3) return reply({ error: "The office server had a problem. Nothing was sent. Try again in a minute." }, 500);
    return reply({ ok: true });
  }
  const values: Record<string, unknown> = {};
  for (const f of form.fields || []) {
    let v = body.values?.[f.name];
    if (f.type === "photo") v = typeof v === "string" && v.startsWith("data:image/") && v.length < MAX_PHOTO ? v : "";
    else if (f.type === "check") v = !!v;
    else v = String(v ?? "").trim().slice(0, 2000);
    if (f.required && !v) return reply({ error: `Fill in “${f.label}”.` }, 400);
    values[f.name] = v;
  }
  // A little brake: the same name can't send more than 20 waiting requests
  const { count } = await sb.from("office_rows").select("key", { count: "exact", head: true }).like("key", "qrIn|%").eq("deleted", false).eq("updated_by", "qr|" + name);
  if ((count || 0) >= 20) return reply({ error: "Too many requests are waiting. Ask the office." }, 429);

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 14);
  for (const f of form.fields || []) {
    const v = values[f.name];
    if (f.type !== "photo" || typeof v !== "string" || !v.startsWith("data:image/")) continue;
    try {
      const [head, b64] = v.split(",");
      const type = head.slice(5, head.indexOf(";")) || "image/jpeg";
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const fileId = `req_${id}_${f.name}`;
      const { error: up } = await sb.storage.from("office-files").upload(fileId, bytes, { contentType: type, upsert: true });
      if (!up) values[f.name] = "pic:" + fileId;           // a failed upload keeps the picture inside the request
    } catch { /* keep it inside */ }
  }
  const rec = { id, type: body.type, name, values, at: Date.now() };
  const { error: e2 } = await sb.from("office_rows").insert({ key: "qrIn|" + id, data: { pos: 0, v: rec }, deleted: false, updated_by: "qr|" + name });
  if (e2) return reply({ error: "The office server had a problem. Nothing was sent. Try again in a minute." }, 500);
  return reply({ ok: true });
});

// ---------- 🔧 The shop page ----------
async function rowsLike(sb: any, prefix: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("office_rows").select("key,data").like("key", prefix + "|%").eq("deleted", false).range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []).map((r: any) => r.data?.v).filter(Boolean));
    if (!data || data.length < 1000) return out;
  }
}
async function shopDoor(sb: any, body: any) {
  if (body.action === "shop") {
    let eq: any[], pur: any[], qin: any[], sr: any[], man: any[], mpic: any[];
    try { [eq, pur, qin, sr, man, mpic] = await Promise.all([rowsLike(sb, "equipment"), rowsLike(sb, "purchases"), rowsLike(sb, "qrIn"), rowsLike(sb, "staffReqs"), rowsLike(sb, "manuals"), rowsLike(sb, "manualPics")]); }
    catch { return reply({ error: "The office server had a problem. Try again in a minute." }, 500); }
    const open = (e: any) => ["repair", "schedule", "shop"].includes(e.status);
    const machines = eq.map((e: any) => ({
      id: e.id, name: e.name, kind: e.kind || "", serial: e.serial || "", status: open(e) ? "repair" : "working", repairId: e.repairId || "",
      brokeAt: e.brokeAt || "", brokeBy: e.brokeBy || "", note: e.note || "", notes: (e.notes || []).map((n: any) => ({ at: n.at, by: n.by, text: n.text })),
      fixedAt: e.fixedAt || "", fixedBy: e.fixedBy || "", fixedWhat: e.fixedWhat || "",
      repairs: (e.repairs || []).map((r: any) => ({ brokeAt: r.brokeAt, fixedAt: r.fixedAt, note: r.note, fixedWhat: r.fixedWhat, fixedBy: r.fixedBy })),
    }));
    // Parts without prices: the shop sees what and when, not what it cost
    const parts = pur.filter((p: any) => p.equipId).map((p: any) => ({
      id: p.id, equipId: p.equipId, repairId: p.repairId || "", item: p.item, qty: p.qty, status: p.status, at: p.at, by: p.by || "",
      orderedAt: p.orderedAt || 0, eta: p.eta || "", receivedAt: p.receivedAt || 0, receivedBy: p.receivedBy || "", problem: p.problem || "", tracking: p.tracking || "",
    }));
    const filed = new Set(sr.map((r: any) => r.id)), pending = qin.filter((r: any) => r.type === "shop" && !filed.has(r.id)).map((r: any) => ({ id: r.id, name: r.name, at: r.at, values: { ...r.values, photo: "" } }));
    // Names typed before, so the name box can suggest them (nothing is remembered on the phone)
    const names = [...new Set(sr.map((r: any) => r.name).filter(Boolean))];
    // 📘 Owner manuals (2026-12-01): links as they are; a file gets a 1-hour link to the private file storage
    const picId = (p: any) => String(p.photo || "").startsWith("pic:") ? String(p.photo).slice(4) : "";
    const files = [...man.filter((m: any) => m.type === "file" && m.fileId).map((m: any) => m.fileId), ...mpic.map(picId).filter(Boolean)];
    const signed: Record<string, string> = {};
    if (files.length) { const { data } = await sb.storage.from("office-files").createSignedUrls(files, 3600); (data || []).forEach((s: any) => { if (s.signedUrl) signed[s.path] = s.signedUrl; }); }
    const manuals = man.map((m: any) => ({ id: m.id, title: m.title || "", for: m.for || "", type: m.type || "link", url: m.type === "file" ? signed[m.fileId] || "" : m.url || "" })).filter((m: any) => m.url);
    // A picture per machine (the manuals screen starts with these)
    const manPics = mpic.map((p: any) => ({ for: p.for || "", url: signed[picId(p)] || "" })).filter((p: any) => p.url);
    return reply({ board: { machines, parts, pending, names, manuals, manPics } });
  }
  // send
  const name = String(body.name || "").trim().slice(0, 60);
  if (!name) return reply({ error: "Type your name." }, 400);
  const act = String(body.values?.act || ""), A = SHOP_ACTS[act];
  if (!A) return reply({ error: "This isn’t something the shop page can send." }, 400);
  const values: Record<string, unknown> = { act };
  for (const k of A.keys) {
    let v = body.values?.[k];
    if (k === "photo") v = typeof v === "string" && v.startsWith("data:image/") && v.length < MAX_PHOTO ? v : "";
    else if (k === "tested") v = !!v;
    else v = String(v ?? "").trim().slice(0, 2000);
    if (A.need.includes(k) && !v) return reply({ error: "Fill in the boxes marked *." }, 400);
    values[k] = v;
  }
  const { count } = await sb.from("office_rows").select("key", { count: "exact", head: true }).like("key", "qrIn|%").eq("deleted", false).eq("updated_by", "qr|" + name);
  if ((count || 0) >= 20) return reply({ error: "Too many requests are waiting. Ask the office." }, 429);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 14);
  const pic = values.photo;
  if (typeof pic === "string" && pic.startsWith("data:image/")) {
    try {
      const [head, b64] = pic.split(",");
      const type = head.slice(5, head.indexOf(";")) || "image/jpeg";
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const fileId = `req_${id}_photo`;
      const { error: up } = await sb.storage.from("office-files").upload(fileId, bytes, { contentType: type, upsert: true });
      if (!up) values.photo = "pic:" + fileId;
    } catch { /* keep it inside */ }
  }
  const rec = { id, type: "shop", name, values, at: Date.now() };
  const { error: e2 } = await sb.from("office_rows").insert({ key: "qrIn|" + id, data: { pos: 0, v: rec }, deleted: false, updated_by: "qr|" + name });
  if (e2) return reply({ error: "The office server had a problem. Nothing was sent. Try again in a minute." }, 500);
  return reply({ ok: true });
}

// ---------- 🛒 Supplies: Check status (owner 2026-12-02) ----------
// The supplies QR page's second button: their requests (and everyone's) with where each one is, the delivery date,
// the tracking number and when it arrived. NO prices. Open ones always; finished ones from the last 60 days.
async function statusDoor(sb: any, body: any) {
  if (body.type !== "supplies") return reply({ error: "Status is only for supplies." }, 400);
  let pur: any[], qin: any[], sr: any[];
  try { [pur, qin, sr] = await Promise.all([rowsLike(sb, "purchases"), rowsLike(sb, "qrIn"), rowsLike(sb, "staffReqs")]); }
  catch { return reply({ error: "The office server had a problem. Try again in a minute." }, 500); }
  const since = Date.now() - 60 * 86400000;
  const done = (p: any) => ["received", "declined"].includes(p.status) && !p.problem;
  // Machine parts come too (machine = its name) so "Picked up" can list them; Check status shows supplies only
  const filed = new Set(sr.map((r: any) => r.id));
  const waiting = qin.filter((r: any) => r.type === "supplies" && !filed.has(r.id));
  const picked: Record<string, string> = {};
  waiting.filter((r: any) => r.values?.act === "pickup").forEach((r: any) => { picked[r.values.part] = r.name; });
  const list = pur.filter((p: any) => p.item && (!done(p) || (p.receivedAt || p.decidedAt || p.at || 0) > since)).map((p: any) => ({
    id: p.id, item: p.item, qty: p.qty || 1, by: p.by || "", at: p.at || 0, status: p.status || "pending", store: !!p.store, machine: p.equipId ? p.equipment || "a machine" : "",
    approvedAt: p.approvedAt || 0, askedOwnerAt: p.askedOwnerAt || 0, orderedAt: p.orderedAt || 0, eta: p.eta || "", tracking: p.tracking || "",
    receivedAt: p.receivedAt || 0, receivedBy: p.receivedBy || "", pickedUp: !!p.pickedUp, pickupSent: picked[p.id] || "", problem: p.problem || "", supplier: p.supplier || "",
    pickup: p.status === "approved" && p.pickup ? { store: p.pickup.store || "", address: p.pickup.address || "", phone: p.pickup.phone || "", who: p.pickup.who || "", note: p.pickup.note || "" } : null,
  }));
  const sent = waiting.filter((r: any) => r.values?.act !== "pickup").map((r: any) => ({ id: "qr_" + r.id, item: r.values?.item || "", qty: r.values?.qty || 1, by: r.name, at: r.at, status: "sent" }));
  return reply({ list: [...sent, ...list] });
}
