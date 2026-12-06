// Office CRM logins helper (owner 2026-12-06: "I want to be able to edit the logins" like ServPlus Dispatch).
// Uses Supabase's admin key, which only lives on the server. The OWNER only:
//   list                                  → { staff: [{ email, name, added_at, hasLogin, lastSignIn }] }
//   save { email, name, password?, old? } → { ok, made }   adds / renames someone, sets a password (makes the login if
//                                                          missing), old = their login before, to change it
//   delete { email }                      → { ok }         off the staff list and the login deleted
// A phone number login is <10 digits>@servplus.crm, same as ServPlus Dispatch.
// Deploy: Supabase (project ServPlus Office) → Edge Functions → Deploy a new function → Via Editor → name "office-logins"
// BEFORE Deploy → paste this file; then its settings: Verify JWT OFF (it checks who is asking itself). No secrets needed.

import { createClient } from "npm:@supabase/supabase-js@2";

const OWNERS = ["emergencyservicellc@gmail.com", "9713342238@servplus.crm"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: any;
  try { body = await req.json(); } catch { return reply({ error: "Bad request" }, 400); }

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: me } = await admin.auth.getUser(token);
  const myEmail = (me?.user?.email || "").toLowerCase();
  if (!myEmail || !OWNERS.includes(myEmail)) return reply({ error: "Only the owner can change other people's logins." }, 403);

  const users = async () => {
    const all: any[] = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      all.push(...data.users);
      if (data.users.length < 1000) break;
    }
    return all;
  };
  const find = async (email: string) => (await users()).find(u => (u.email || "").toLowerCase() === email) || null;

  try {
    if (body.action === "list") {
      const { data, error } = await admin.from("office_staff").select("*").order("added_at");
      if (error) throw error;
      const us = await users();
      return reply({
        staff: (data || []).map(s => {
          const u = us.find(x => (x.email || "").toLowerCase() === s.email.toLowerCase());
          return { ...s, hasLogin: !!u, lastSignIn: u?.last_sign_in_at || null, mfa: !!u?.factors?.some((f: any) => f.status === "verified") };
        }),
      });
    }

    const email = String(body.email || "").trim().toLowerCase();
    if (!email.includes("@")) return reply({ error: "Type a phone number or an email." }, 400);

    if (body.action === "save") {
      const name = String(body.name || "").trim();
      const password = String(body.password || "");
      const old = String(body.old || "").trim().toLowerCase();
      if (!name) return reply({ error: "Type their name." }, 400);
      if (password && password.length < 10) return reply({ error: "Pick a password with at least 10 characters." }, 400);
      if (old && old !== email) {
        if (old === myEmail) return reply({ error: "Your own login can't be changed here." }, 400);
        const { data: taken } = await admin.from("office_staff").select("email").eq("email", email).maybeSingle();
        if (taken || await find(email)) return reply({ error: "That phone number / email already signs someone in." }, 400);
        const u = await find(old);
        if (u) { const { error } = await admin.auth.admin.updateUserById(u.id, { email, email_confirm: true }); if (error) throw error; }
        await admin.from("office_staff").delete().eq("email", old);
      }
      const { error: e1 } = await admin.from("office_staff").upsert({ email, name }, { onConflict: "email" });
      if (e1) throw e1;
      let made = false;
      const u = await find(email);
      if (password) {
        const { error } = u
          ? await admin.auth.admin.updateUserById(u.id, { password, email_confirm: true })
          : await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) throw error;
        made = !u;
      }
      return reply({ ok: true, made, hasLogin: !!u || made });
    }

    if (body.action === "delete") {
      if (email === myEmail) return reply({ error: "You can't remove your own login." }, 400);
      await admin.from("office_staff").delete().eq("email", email);
      const u = await find(email);
      if (u) { const { error } = await admin.auth.admin.deleteUser(u.id); if (error) throw error; }
      return reply({ ok: true });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch (e) {
    return reply({ error: String((e as any)?.message || e) }, 500);
  }
});
