// Office CRM assistant (2026-11-25). Runs as a Supabase Edge Function in the OFFICE CRM's own Supabase project, so the
// Anthropic key stays on the server (secret ANTHROPIC_API_KEY). Only the owner + office manager may use it
// (office_is_staff(), supabase/schema.sql). It never pays, orders, approves or saves anything: the CRM shows a check
// screen and saves only when she confirms.
// Deploy: Supabase → Edge Functions → Deploy a new function → Via Editor → name "office-assistant" → paste this file.
//
// mode "scan" = 📄 Smart Scan: reads ONE picture or PDF and says what it is + the details (scan.js).

import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "claude-haiku-5-5";     // cheap and good at reading documents; switch to "claude-sonnet-5-5" if it misreads
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.10, output: 0.50 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
};
const DEFAULT_CAP = 25;   // dollars a month; the owner can change it (action setCap)
const OWNERS = ["emergencyservicellc@gmail.com"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const STR = { type: "string" };
const SCAN_SYSTEM = `You read ONE business document for the office manager of SERVPLUS, a water damage restoration company in
Oregon / Washington. Say what kind of document it is and pull out the details. Never guess numbers you can't read: leave
them "". Dates as YYYY-MM-DD. Amounts as plain numbers like 485.00 (the TOTAL due / paid, not a line).
KIND, pick one:
- "bill": a vendor invoice or statement the company has to pay (has an amount due / due date).
- "shop_receipt": a receipt for parts / supplies bought for the SHOP or equipment repair (Grainger, SupplyHouse, Ferguson, Amazon parts…).
- "jobsite_receipt": a store receipt for supplies used on a customer's job (Home Depot, Lowe's, plastic, tape, fans…).
- "renewal": an insurance policy, contractor license / CCB, certification (IICRC…), workers' comp; anything with an expiration.
- "coi": a certificate of insurance (ACORD 25 etc.). title = who the certificate is for (certificate holder).
- "dmv": a vehicle registration / DMV renewal. title = the vehicle (year make model, plate, or truck #).
- "order": an order confirmation or shipping notice. title = the item; due_date = expected delivery.
- "payment": a payment confirmation / receipt for a bill that was paid. vendor = who was paid; doc_date = paid on.
- "other": anything else.
Fields: vendor (who sent it / the store / the insurer), title (short: what it is for), invoice_no, amount, doc_date (the
document's date), due_date (bills: due date; orders: delivery), expires (renewal / coi / dmv), items (shop receipts only:
each line with name, qty, price each), summary (one short plain sentence), confidence ("high" when everything was clear,
"medium" when something was hard to read, "low" when unsure what the document is).`;
const SCAN_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: ["bill", "shop_receipt", "jobsite_receipt", "renewal", "coi", "dmv", "order", "payment", "other"] },
    vendor: STR, title: STR, invoice_no: STR, amount: STR, doc_date: STR, due_date: STR, expires: STR,
    items: { type: "array", items: { type: "object", properties: { name: STR, qty: STR, price: STR }, required: ["name", "qty", "price"], additionalProperties: false } },
    summary: STR,
    confidence: { type: "string", enum: ["high", "medium", "low"] },
  },
  required: ["kind", "vendor", "title", "invoice_no", "amount", "doc_date", "due_date", "expires", "items", "summary", "confidence"],
  additionalProperties: false,
};


// Employee write-up papers (warnings). Sent with body.doc = "writeup". Never guess: unreadable boxes stay "".
const WU_SYSTEM = `You read ONE paper employee write-up (a warning / disciplinary notice) for the office manager of SERVPLUS, a water damage
restoration company. Pull out: employee (the person it is for), date (YYYY-MM-DD, the date of the write-up), level ("verbal" =
verbal warning / coaching, "written" = written warning, "final" = final warning / last chance / suspension; "" if unclear),
title (a short plain label of what it is about, under 8 words), what (what happened, 1-4 plain sentences, no opinions added),
by (who wrote it up / the supervisor), signed ("yes" = an employee signature is present, "no" = it says refused or the employee
line is blank, "" if unclear). Never invent anything. Never copy a Social Security number.`;
const WU_SCHEMA = {
  type: "object",
  properties: { employee: STR, date: STR, level: { type: "string", enum: ["verbal", "written", "final", ""] }, title: STR, what: STR, by: STR, signed: { type: "string", enum: ["yes", "no", ""] } },
  required: ["employee", "date", "level", "title", "what", "by", "signed"],
  additionalProperties: false,
};
const thisMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(new Date());
// deno-lint-ignore no-explicit-any
const costOf = (u: any, model: string) => { const P = PRICES[model] || PRICES[MODEL]; return ((u?.input_tokens || 0) * P.input + (u?.output_tokens || 0) * P.output) / 1e6; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);

  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: staff, error: staffErr } = await sb.rpc("office_is_staff");
  if (staffErr || staff !== true) return reply({ error: "Not allowed" }, 403);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const getRow = async (k: string) => (await admin.from("office_private").select("data").eq("key", k).maybeSingle()).data?.data || {};
  const putRow = (k: string, data: unknown) => admin.from("office_private").upsert({ key: k, data, updated_at: new Date().toISOString() });
  const usageNow = async () => {
    const u = await getRow("ai_usage"), c = await getRow("ai_cap"), month = thisMonth();
    const cap = typeof c.cap === "number" ? c.cap : DEFAULT_CAP;
    return u.month === month ? { month, cost: u.cost || 0, calls: u.calls || 0, cap } : { month, cost: 0, calls: 0, cap };
  };

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return reply({ error: "Bad request" }, 400); }

  if (body.action === "usage") return reply(await usageNow());
  if (body.action === "setCap") {
    const { data: me } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (!OWNERS.includes((me?.user?.email || "").toLowerCase())) return reply({ error: "Only the owner can change the limit." }, 403);
    const cap = Number(body.cap);
    if (!(cap >= 0 && cap <= 500)) return reply({ error: "Pick a limit between $0 and $500." }, 400);
    await putRow("ai_cap", { cap });
    return reply(await usageNow());
  }

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return reply({ error: "The assistant isn't set up yet (no ANTHROPIC_API_KEY secret)." }, 500);
  const spent = await usageNow();
  if (spent.cost >= spent.cap) return reply({ error: `The assistant reached this month's limit ($${spent.cap}). It starts again on the 1st.`, capped: true }, 429);

  // mode "sort" = 📝 Scratch pad (notepad.js): her brain dump → separate items, each with where it goes. Nothing is saved here.
  // mode "email" = 📧 an email she brought in (email.js): same items, read from the newest message only.
  if (body.mode === "sort" || body.mode === "email") {
    const isMail = body.mode === "email";
    const text = String(body.text || "").slice(0, 8000);
    if (!text.trim()) return reply({ error: "Nothing written" }, 400);
    const SORT_SYSTEM = `You sort an office manager's quick notes for a water damage restoration company (SERVPLUS).
Split the notes into separate things to do / remember (one per item; keep her meaning, clean up spelling, short and plain).
For each pick dest:
- "cal": something on a specific day (an appointment, a reminder for a day). date required.
- "today": a task with no day, to do today (call, email, send, file…). Also a day that is TODAY.
- "bill": a bill to pay. vendor, amount and date (due) when given.
- "shop": something to buy / order for the shop or trucks (text = the item only, amount = price each if given).
- "owner": something to ask the owner / needs the owner's approval. amount if given.
- "renewal": insurance, license, registration, certificate expiring / renewing. date = when it expires.
- "": you can't tell where it goes. Set sure false.
Days: turn "friday", "next tue", "12/3", "dec 15", "tomorrow" into YYYY-MM-DD from TODAY (a weekday = the next one, today counts).
sure = false when you are guessing. amount = a number, no $. Never invent amounts, dates or vendors.${isMail ? `
This is ONE EMAIL she received (FROM / SUBJECT / BODY). List only what SHE has to do or keep track of because of it: a bill to pay (vendor = who sent it), a renewal / expiring policy, a delivery day ("cal"), a question for the owner, a shop item someone asked for, a call or reply ("today"). A payment confirmation = "today" item "Mark the <vendor> bill paid". Ignore signatures, ads, legal footers, unsubscribe text and older quoted replies. Last item: "Reply to <name>: <subject>" (dest "today") only if the email asks something. Ads / newsletters with nothing to do = no items.
READ THE WHOLE EMAIL AND UNDERSTAND IT before writing items. Never copy a sentence out of it. Each item must make sense on its own on a calendar or to-do list months from now: say WHO (the sender's name, from FROM or the signature), WHAT, and WHERE / WHEN if given, in her words. Example: the email says "Call me or write me back to donate, FSM someone in, and/or come in", signed "Daniel Klevit" = "Call or write Daniel Klevit back about donating or coming in". One item per real action, not one per sentence.
PART ORDERS: EQUIPMENT lists the company's machines that are broken or being fixed (id, name, type, serial, what's wrong). When the email is an order confirmation, receipt, shipping or delivery notice (or a quote / reply about ordering) for a PART that is for one of those machines, add ONE item dest "part": text = the part name only (e.g. "Condensate pump"), equip = that machine's id (match by its name, serial #, or its type: dehu / LGR = dehumidifier, fan / blower = air mover, HEPA = air scrubber; when several machines fit, pick the one whose "what's wrong" fits the part, else leave equip "" and sure false), amount = what the part cost (order total if only one item), date = expected delivery YYYY-MM-DD ("" if none), website = the store's website or the order link from the email, email = the sender's email address (the store), vendor = the store's name. Do NOT also add a "cal" delivery item for that part (it goes on the calendar by itself). Every other item: equip, website and email = "".
summary = what the email is about, one or two plain sentences. next = the single most useful thing for her to do next (or "Nothing to do. Just read it.").` : ""}`;
    const SORT_SCHEMA = isMail
      ? { type: "object", additionalProperties: false, required: ["summary", "next", "items"], properties: { summary: { type: "string" }, next: { type: "string" }, items: { type: "array", items: { type: "object", additionalProperties: false,
          required: ["text", "dest", "date", "amount", "vendor", "sure", "equip", "website", "email"],
          properties: { text: { type: "string" }, dest: { type: "string", enum: ["cal", "today", "bill", "shop", "owner", "renewal", "part", ""] }, date: { type: "string" }, amount: { type: ["number", "null"] }, vendor: { type: "string" }, sure: { type: "boolean" }, equip: { type: "string" }, website: { type: "string" }, email: { type: "string" } } } } } }
      : { type: "object", additionalProperties: false, required: ["items"], properties: { items: { type: "array", items: { type: "object", additionalProperties: false,
      required: ["text", "dest", "date", "amount", "vendor", "sure"],
      properties: { text: { type: "string" }, dest: { type: "string", enum: ["cal", "today", "bill", "shop", "owner", "renewal", ""] }, date: { type: "string" }, amount: { type: ["number", "null"] }, vendor: { type: "string" }, sure: { type: "boolean" } } } } } };
    try {
      const client = new Anthropic({ apiKey: key });
      const res = await client.messages.create({
        model: MODEL, max_tokens: 3000,
        output_config: { format: { type: "json_schema", schema: SORT_SCHEMA } },
        system: [{ type: "text", text: SORT_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `TODAY: ${String(body.today || "").slice(0, 10)}\n${isMail ? `EQUIPMENT: ${JSON.stringify(Array.isArray(body.equipment) ? body.equipment.slice(0, 40) : []).slice(0, 4000)}\n` : ""}${isMail ? `FROM: ${String(body.from || "").slice(0, 200)}\nSUBJECT: ${String(body.subject || "").slice(0, 300)}\nDATE: ${String(body.date || "").slice(0, 80)}\nBODY:\n` : "NOTES:\n"}${text}` }],
      });
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
      const out = res.content.find((b) => b.type === "text");
      if (!out || out.type !== "text") return reply({ error: "No answer" }, 502);
      const j = JSON.parse(out.text);
      j.items = (j.items || []).map((x: any) => ({ ...x, amount: x.amount ?? "" }));
      return reply({ ...j, cost: costOf(res.usage, MODEL) });
    } catch (err) {
      if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
      return reply({ error: "Assistant error" }, 500);
    }
  }

  // mode "items" = 💲 Price sheet name matching (app.js purGroupSync, 2026-12-02): people call the same thing different
  // names ("Filters", "Air filters", "AC filter"). Gets NEW item names + the groups already known, answers which group each
  // new name belongs to (or a new group). Haiku, a fraction of a cent; the CRM remembers the answer (db.itemGroups).
  if (body.mode === "items") {
    const names = (Array.isArray(body.names) ? body.names : []).map((x: unknown) => String(x).slice(0, 80)).filter(Boolean).slice(0, 60);
    const groups = (Array.isArray(body.groups) ? body.groups : []).map((x: unknown) => String(x).slice(0, 80)).filter(Boolean).slice(0, 400);
    if (!names.length) return reply({ matches: [] });
    const SYS = `You sort shop supply / part names for a water damage restoration company into product groups so prices from different stores can be compared.
For each NEW name, answer the group it belongs to:
- If it is the same product as one of the KNOWN groups (different wording, plural, abbreviation, small typo, brand left off), answer that group EXACTLY as written.
- If two NEW names are the same product, give them the same group.
- Otherwise answer a short clear group name for it (e.g. "Air filter").
Same product means a buyer would compare their prices: "Filters", "Air filters", "AC filter" = "Air filter". Different sizes or different things are NOT the same ("Pump" vs "Pump hose", "2\\" camlock" vs "3\\" camlock").`;
    const SCHEMA = { type: "object", additionalProperties: false, required: ["matches"], properties: { matches: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "group"], properties: { name: { type: "string" }, group: { type: "string" } } } } } };
    try {
      const client = new Anthropic({ apiKey: key });
      const res = await client.messages.create({
        model: MODEL, max_tokens: 2000,
        output_config: { format: { type: "json_schema", schema: SCHEMA } },
        system: SYS,
        messages: [{ role: "user", content: `KNOWN groups: ${JSON.stringify(groups)}\nNEW names: ${JSON.stringify(names)}` }],
      });
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
      const out = res.content.find((b) => b.type === "text");
      if (!out || out.type !== "text") return reply({ error: "No answer" }, 502);
      const j = JSON.parse(out.text);
      return reply({ matches: (j.matches || []).filter((m: any) => m && m.name && m.group), cost: costOf(res.usage, MODEL) });
    } catch (err) {
      if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
      return reply({ error: "Assistant error" }, 500);
    }
  }

  // mode "myday" = ☀️ My day "✨ Ask AI what I might be missing" (myday.js, 2026-12-05): the day's facts in (calendar today,
  // the next 7 days, her open to-dos with their age, what the CRM already flagged, checklist left), up to 4 short notes out.
  // Haiku, a fraction of a cent. Never changes anything.
  if (body.mode === "myday") {
    const facts = JSON.stringify(body.facts || {}).slice(0, 12000);
    const SYS = `You help the office manager of SERVPLUS, a water damage restoration company, keep on top of her day.
You get today's facts from the office CRM. Point out up to 4 things she might be forgetting or should get ahead of:
things that connect (a bill due soon that needs money moved, a renewal that needs paperwork started, a to-do that belongs
with something on the calendar, a busy day coming that needs preparing, a checklist item that matters today).
Rules: do NOT repeat anything listed in already_flagged. Each note is one short plain sentence (under 22 words), starts
with what to do, names the thing. No greetings, no filler, no emojis. If nothing useful stands out, return an empty list.`;
    const SCHEMA = { type: "object", additionalProperties: false, required: ["notes"], properties: { notes: { type: "array", items: { type: "string" } } } };
    try {
      const client = new Anthropic({ apiKey: key });
      const res = await client.messages.create({
        model: MODEL, max_tokens: 600,
        output_config: { format: { type: "json_schema", schema: SCHEMA } },
        system: SYS,
        messages: [{ role: "user", content: facts }],
      });
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
      const out = res.content.find((b) => b.type === "text");
      if (!out || out.type !== "text") return reply({ error: "No answer" }, 502);
      const j = JSON.parse(out.text);
      return reply({ notes: (j.notes || []).map((n: unknown) => String(n).slice(0, 200)).filter(Boolean).slice(0, 4), cost: costOf(res.usage, MODEL) });
    } catch (err) {
      if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
      return reply({ error: "Assistant error" }, 500);
    }
  }

  // mode "ask" = ✨ Ask SERVPLUS AI (helper.js hpAskAi, 2026-12-11): a question her own records could not answer. The CRM
  // sends only the sections the question is about (facts), already cut short. Haiku, short answer, about a cent. Words only:
  // it never changes anything. The CRM asks her before sending (a button), so no tokens are spent on what it can answer itself.
  if (body.mode === "ask") {
    const question = String(body.question || "").slice(0, 600);
    if (!question.trim()) return reply({ error: "Type a question first." }, 400);
    const facts = JSON.stringify(body.facts || {}).slice(0, 10000);
    const recent = (Array.isArray(body.recent) ? body.recent : []).map((x: unknown) => String(x).slice(0, 300)).slice(-6).join("\n");
    const SYS = `You are the office assistant inside the office CRM of SERVPLUS, a water damage restoration company in Oregon /
Washington. You talk to the office manager and answer ANY question she asks, like a knowledgeable coworker.
1) If the question is about the company's own information (her bills, purchase requests, equipment, trucks, renewals, time
off, to-dos), answer ONLY from the FACTS the CRM sent; if they don't contain it, say so in one sentence and say where in the
CRM to look. Never invent her names, amounts or dates. source = "records".
2) Anything else (vehicle specs, how-to, rules, what something costs, general business questions): answer from your general
knowledge, plainly and briefly. Give a number only when you are fairly sure; otherwise give the usual range and say it's
approximate and worth confirming. source = "general".
Be short and plain: 1 to 4 sentences, or a short list with "- " lines. Money as $1,234.50. You can't change or send anything.
"go" = the CRM page that best matches the answer, one of: #/dashboard #/purchasing #/shop #/bills #/insurance #/vehicles
#/calendar #/stats #/notebook #/contacts #/management, or "" when none fits.`;
    const SCHEMA = { type: "object", additionalProperties: false, required: ["answer", "go", "source"], properties: { answer: STR, go: STR, source: { type: "string", enum: ["records", "general"] } } };
    try {
      const client = new Anthropic({ apiKey: key });
      const res = await client.messages.create({
        model: MODEL, max_tokens: 500,
        output_config: { format: { type: "json_schema", schema: SCHEMA } },
        system: SYS,
        messages: [{ role: "user", content: `${recent ? "EARLIER IN THIS CHAT:\n" + recent + "\n\n" : ""}TODAY: ${String(body.today || (body.facts && body.facts.today) || "").slice(0, 10)}\nFACTS: ${facts}\n\nHER QUESTION: ${question}` }],
      });
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
      const out = res.content.find((b) => b.type === "text");
      if (!out || out.type !== "text") return reply({ error: "No answer" }, 502);
      const j = JSON.parse(out.text);
      return reply({ answer: String(j.answer || "").slice(0, 1500), go: String(j.go || ""), source: j.source === "records" ? "records" : "general", cost: costOf(res.usage, MODEL) });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) return reply({ error: "The assistant's key isn't working (check ANTHROPIC_API_KEY)." }, 500);
      if (err instanceof Anthropic.RateLimitError) return reply({ error: "The assistant is busy, try again in a moment." }, 429);
      if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
      return reply({ error: "Assistant error" }, 500);
    }
  }

  // mode "web" = 🌐 Look it up online (helper.js hpWebAi, 2026-12-11): a question that is NOT about her own records
  // (truck specs, Oregon / Washington rules, a company's phone number…). Haiku + ONE web search (~1-2¢; complicated ones she can Google).
  // Only the question (and a few earlier lines of the chat) goes out: none of her records. Words + the pages it used; changes nothing.
  if (body.mode === "web") {
    const question = String(body.question || "").slice(0, 600);
    if (!question.trim()) return reply({ error: "Type a question first." }, 400);
    const recent = (Array.isArray(body.recent) ? body.recent : []).map((x: unknown) => String(x).slice(0, 300)).slice(-4).join("\n");
    const SYS = `You answer a question for the office manager of SERVPLUS, a water damage restoration company in Portland, Oregon /
Vancouver, Washington. Search the web, then answer in 1 to 5 short plain sentences (or a few "- " lines). Prefer official or
manufacturer pages. For "is this a normal price?" questions say whether it looks LOW, NORMAL or HIGH and give the usual range with where you saw it (new vs used, brand matter). Say plainly when sources disagree or you couldn't confirm something. Give numbers (specs, fees, phone
numbers) exactly as the source says. No preamble, no markdown headings.`;
    const tool = { type: "web_search_20250305", name: "web_search", max_uses: 1, user_location: { type: "approximate", city: "Portland", region: "Oregon", country: "US", timezone: "America/Los_Angeles" } };
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: "user", content: `${recent ? "EARLIER IN THIS CHAT:\n" + recent + "\n\n" : ""}QUESTION: ${question}` }];
    let cost = 0, searches = 0;
    try {
      const client = new Anthropic({ apiKey: key });
      // deno-lint-ignore no-explicit-any
      let res: any;
      for (let turn = 0; turn < 3; turn++) {
        // deno-lint-ignore no-explicit-any
        res = await client.messages.create({ model: MODEL, max_tokens: 1200, system: SYS, tools: [tool as any], messages });
        cost += costOf(res.usage, MODEL); searches += res.usage?.server_tool_use?.web_search_requests || 0;
        if (res.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: res.content });
      }
      cost += searches * 0.01;
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + cost, calls: after.calls + 1 });
      // deno-lint-ignore no-explicit-any
      const text = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
      if (!text) return reply({ error: "No answer" }, 502);
      const srcs: { url: string; title: string }[] = [];
      // deno-lint-ignore no-explicit-any
      for (const b of res.content as any[]) if (b?.type === "text" && Array.isArray(b.citations)) b.citations.forEach((c: any) => { if (/^https?:\/\//.test(c.url || "") && !srcs.some(s => s.url === c.url)) srcs.push({ url: c.url, title: String(c.title || "").slice(0, 120) }); });
      return reply({ answer: text.slice(0, 2000), sources: srcs.slice(0, 4), cost });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) return reply({ error: "The assistant is busy, try again in a moment." }, 429);
      if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
      return reply({ error: "Assistant error" }, 500);
    }
  }

  // mode "price" = 🛒 ✨ Find the best price (app.js purPriceCheck, 2026-12-02): searches the web for one shop item, near
  // Portland / Vancouver and online. Quick = Haiku + up to 4 searches (~6¢); deep = Sonnet + up to 8 searches (~20¢).
  // Web search costs $10 per 1,000 searches on top of tokens. Nothing is bought: the CRM shows links to check.
  if (body.mode === "price") {
    const deep = !!body.deep;
    const model = deep ? "claude-sonnet-5-5" : MODEL;
    const item = String(body.item || "").slice(0, 200);
    if (!item.trim()) return reply({ error: "No item" }, 400);
    // check = before searching (owner 2026-12-02: "if it needs more information it should have asked her before
    // searching"): Haiku, NO web search, a fraction of a cent. Up to 3 short questions, or none when it knows enough.
    if (body.check) {
      const CHECK_SYSTEM = `You help an office manager at a water damage restoration company buy shop supplies and parts. BEFORE a web price search
runs, decide if the request says enough to find the RIGHT item. Ask ONLY what would change which product is bought: model / part
number of the machine it fits, size or dimensions, rating (e.g. MERV, HEPA, voltage, PSI), brand if it must match, pack size.
Do NOT ask when the part #, a link, the history (what we bought before) or DETAILS already answer it. Generic items that are
the same everywhere (zip ties, duct tape, trash bags) need no questions. Max 3 questions, each short and plain, with a short
example answer in hint. When it is clear enough, answer ready true and no questions.`;
      const CHECK_SCHEMA = { type: "object", additionalProperties: false, required: ["ready", "questions"], properties: { ready: { type: "boolean" }, questions: { type: "array", items: { type: "object", additionalProperties: false, required: ["q", "hint"], properties: { q: { type: "string" }, hint: { type: "string" } } } } } };
      try {
        const client = new Anthropic({ apiKey: key });
        const res = await client.messages.create({
          model: MODEL, max_tokens: 600,
          output_config: { format: { type: "json_schema", schema: CHECK_SCHEMA } },
          system: CHECK_SYSTEM,
          messages: [{ role: "user", content: `ITEM: ${item}\nPART #: ${String(body.partNo || "").slice(0, 80)}\nHOW MANY: ${Number(body.qty) || 1}\nUSUAL SUPPLIER: ${String(body.supplier || "").slice(0, 100)}\nLINK WE HAD: ${String(body.link || "").slice(0, 300)}\nNOTES: ${String(body.note || "").slice(0, 300)}\nFOR MACHINE: ${String(body.equipment || "").slice(0, 100)}\nDETAILS FROM THE OFFICE: ${String(body.details || "").slice(0, 600)}\nHISTORY: ${JSON.stringify(Array.isArray(body.history) ? body.history.slice(0, 5) : []).slice(0, 1000)}` }],
        });
        const after = await usageNow();
        await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
        const out = res.content.find((b) => b.type === "text");
        const j = out && out.type === "text" ? JSON.parse(out.text) : { ready: true, questions: [] };
        return reply({ ready: !!j.ready, questions: j.ready ? [] : (j.questions || []).slice(0, 3), cost: costOf(res.usage, MODEL) });
      } catch (_err) {
        return reply({ ready: true, questions: [] });   // never block the search because the check failed
      }
    }
    const PRICE_SYSTEM = `You find where SERVPLUS (a water damage restoration company near Portland, Oregon / Vancouver, Washington) can buy ONE
item for its shop at the best price. Use web search. Look at: stores near Portland OR / Vancouver WA where it can be picked up
(Home Depot, Lowe's, Grainger, Ferguson, local supply houses…), and online stores that ship (Amazon, SupplyHouse, Grainger,
the maker's site…). Match the part number when one is given; otherwise the same item and size. Prefer the stores in FAVORITES
when they are close in price.
RULES: Only list results you actually found in the search results, each with the real page URL. NEVER invent a price, stock
or delivery time: leave it "" or null when the page didn't show it. Price = price for ONE unit in US dollars (number).
shipping = "Free shipping" / "$6.99 shipping" / "Pick up in store" etc. delivery = "today", "2 days", "Dec 6" etc.
stock = "In stock at Tigard", "Out of stock", "" if unknown. where = "local" (can be picked up near Portland / Vancouver)
or "online". Mark best = true on the ONE result that is the best deal overall (price + shipping + how fast). Max 6 results,
cheapest real deals first. summary = one or two plain sentences: the best option and how it compares to what we paid before
(HISTORY). If you can't find the item, say so in summary and return no results.
END your answer with ONLY a JSON object (no other text after it) shaped exactly like:
{"summary":"…","results":[{"store":"…","where":"local","price":38.97,"shipping":"…","delivery":"…","stock":"…","url":"https://…","note":"…","best":true}]}`;
    const ask = `ITEM: ${item}
PART #: ${String(body.partNo || "").slice(0, 80)}
HOW MANY: ${Number(body.qty) || 1}
USUAL SUPPLIER: ${String(body.supplier || "").slice(0, 100)}
LINK WE HAD: ${String(body.link || "").slice(0, 300)}
NOTES: ${String(body.note || "").slice(0, 300)}
FOR MACHINE: ${String(body.equipment || "").slice(0, 100)}
DETAILS FROM THE OFFICE (answers to questions / extra info, trust these): ${String(body.details || "").slice(0, 600)}
HISTORY (what we paid before): ${JSON.stringify(Array.isArray(body.history) ? body.history.slice(0, 5) : []).slice(0, 1200)}
FAVORITES: ${JSON.stringify(Array.isArray(body.favorites) ? body.favorites.slice(0, 10) : []).slice(0, 600)}
TODAY: ${String(body.today || "").slice(0, 10)}`;
    const client = new Anthropic({ apiKey: key });
    const tool = deep
      ? { type: "web_search_20260209", name: "web_search", max_uses: 8, user_location: { type: "approximate", city: "Portland", region: "Oregon", country: "US", timezone: "America/Los_Angeles" } }
      : { type: "web_search_20250305", name: "web_search", max_uses: 4, user_location: { type: "approximate", city: "Portland", region: "Oregon", country: "US", timezone: "America/Los_Angeles" } };
    // deno-lint-ignore no-explicit-any
    const messages: any[] = [{ role: "user", content: ask }];
    let cost = 0, searches = 0;
    try {
      // deno-lint-ignore no-explicit-any
      let res: any;
      for (let turn = 0; turn < 4; turn++) {   // web search can pause a long turn: send it back to let it finish
        // deno-lint-ignore no-explicit-any
        res = await client.messages.create({ model, max_tokens: 4000, system: PRICE_SYSTEM, tools: [tool as any], messages });
        cost += costOf(res.usage, model);
        searches += res.usage?.server_tool_use?.web_search_requests || 0;
        if (res.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: res.content });
      }
      cost += searches * 0.01;
      const after = await usageNow();
      await putRow("ai_usage", { month: after.month, cost: after.cost + cost, calls: after.calls + 1 });
      if (res.stop_reason === "refusal") return reply({ error: "The price search couldn't look this one up." });
      // deno-lint-ignore no-explicit-any
      const text = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      // Every page the search actually looked at (search results + the pages its words cite), so each card can link
      // to where its price came from (owner 2026-12-02: "it should lead me to where this information and price was pulled from")
      const srcs: { url: string; title: string; cited: boolean }[] = [];
      const addSrc = (url: string, title: string, cited: boolean) => { if (!/^https?:\/\//.test(url || "")) return; const o = srcs.find(s => s.url === url); if (o) { o.cited ||= cited; return; } srcs.push({ url, title: String(title || "").slice(0, 160), cited }); };
      // deno-lint-ignore no-explicit-any
      for (const b of [...messages.filter((x: any) => x.role === "assistant").flatMap((x: any) => x.content), ...res.content] as any[]) {
        if (b?.type === "web_search_tool_result" && Array.isArray(b.content)) b.content.forEach((r: any) => addSrc(r.url, r.title, false));
        if (b?.type === "text" && Array.isArray(b.citations)) b.citations.forEach((c: any) => addSrc(c.url, c.title, true));
      }
      const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
      const squash = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      // A card with no link gets the page from that store's own site that the search looked at (cited ones first)
      const srcFor = (store: string) => {
        const k = squash(store).replace(/^the/, ""); if (k.length < 3) return "";
        const hit = (s: { url: string }) => { const h = squash(hostOf(s.url).split(".").slice(0, -1).join("")); return h.includes(k) || (h.length >= 4 && k.includes(h)); };
        return (srcs.find(s => s.cited && hit(s)) || srcs.find(hit))?.url || "";
      };
      const srcList = srcs.slice(0, 30).map(s => `${s.title} — ${s.url}`).join("\n");
      const m = text.match(/\{[\s\S]*\}\s*$/) || text.match(/\{[\s\S]*"results"[\s\S]*\}/);
      // deno-lint-ignore no-explicit-any
      let j: any = null; if (m) { try { j = JSON.parse(m[0].replace(/^[^{]*/, "")); } catch { j = null; } }
      // The search wrote its findings as plain words (2026-12-02, MMR: "Home Depot 4-pack $36.25 a gallon… Walmart $129"
      // came back with no cards to save): one cheap pass turns those words into result cards. Only prices in the words.
      if ((!j || !Array.isArray(j.results) || !j.results.length) && /\$\s?\d/.test(text)) {
        try {
          const R = { type: "object", additionalProperties: false, required: ["store", "where", "price", "shipping", "delivery", "stock", "url", "note", "best"], properties: { store: { type: "string" }, where: { type: "string", enum: ["local", "online"] }, price: { type: "number" }, shipping: { type: "string" }, delivery: { type: "string" }, stock: { type: "string" }, url: { type: "string" }, note: { type: "string" }, best: { type: "boolean" } } };
          const FIX_SCHEMA = { type: "object", additionalProperties: false, required: ["summary", "results"], properties: { summary: { type: "string" }, results: { type: "array", items: R } } };
          const fix = await client.messages.create({ model: MODEL, max_tokens: 1500,
            system: "Turn this price search write-up into JSON. summary = 1-3 short sentences. results = one card per store + price actually written in it (price = the price for ONE of the item as it's sold there, e.g. a 4-pack price, and say the pack size in note). url = that store's page for it: the address written in the text, else the matching page from SOURCES (same store's website), else \"\". NEVER add a price or store that isn't in the text. best = true on the one the write-up calls best.",
            messages: [{ role: "user", content: text.slice(0, 6000) + (srcList ? "\n\nSOURCES (pages the search looked at):\n" + srcList : "") }],
            output_config: { format: { type: "json_schema", schema: FIX_SCHEMA } } } as any);
          const fc = costOf(fix.usage, MODEL); cost += fc;
          const u2 = await usageNow(); await putRow("ai_usage", { month: u2.month, cost: u2.cost + fc, calls: u2.calls });
          // deno-lint-ignore no-explicit-any
          const t2 = fix.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
          const j2 = JSON.parse(t2); if (Array.isArray(j2.results) && j2.results.length) j = { summary: (j && j.summary) || j2.summary, results: j2.results };
        } catch { /* keep the words */ }
      }
      if (!j) return reply({ summary: text.trim().slice(0, 600), results: [], cost, searches });
      // deno-lint-ignore no-explicit-any
      const results = (Array.isArray(j.results) ? j.results : []).filter((r: any) => r && r.store && (typeof r.price === "number" ? r.price > 0 : /\d/.test(String(r.price || "")))).slice(0, 6).map((r: any) => ({
        store: String(r.store || "").slice(0, 80), where: r.where === "local" ? "local" : "online",
        price: typeof r.price === "number" ? r.price : (Number(String(r.price || "").replace(/[$,]/g, "")) || ""),
        shipping: String(r.shipping || "").slice(0, 80), delivery: String(r.delivery || "").slice(0, 60), stock: String(r.stock || "").slice(0, 80),
        url: (/^https?:\/\//.test(String(r.url || "")) ? String(r.url) : srcFor(String(r.store || ""))).slice(0, 600), note: String(r.note || "").slice(0, 160), best: !!r.best,
      }));
      return reply({ summary: String(j.summary || "").slice(0, 500), results, cost, searches, model });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) return reply({ error: "The assistant is busy, try again in a moment." }, 429);
      if (err instanceof Anthropic.APIError) return reply({ error: `Price search error ${err.status}` }, 502);
      return reply({ error: "Price search error" }, 500);
    }
  }

  if (body.mode !== "scan") return reply({ error: "Unknown mode" }, 400);
  const mediaType = String(body.mediaType || "");
  const data = String(body.data || "");
  if (!data) return reply({ error: "No document" }, 400);
  if (data.length > 30_000_000) return reply({ error: "That file is too big (max about 20 MB)." }, 413);
  const isWu = body.doc === "writeup";
  const isPdf = /pdf/.test(mediaType);
  const imgType = ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mediaType) ? mediaType : "";
  if (!isPdf && !imgType) return reply({ error: "Send a picture (JPG / PNG) or a PDF." }, 400);

  const client = new Anthropic({ apiKey: key });
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { format: { type: "json_schema", schema: isWu ? WU_SCHEMA : SCAN_SCHEMA } },
      system: [{ type: "text", text: isWu ? WU_SYSTEM : SCAN_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{
        role: "user",
        content: [
          isPdf
            ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
            : { type: "image", source: { type: "base64", media_type: imgType as "image/png", data } },
          { type: "text", text: `TODAY: ${String(body.today || "").slice(0, 10)}\nFILE NAME: ${String(body.name || "").slice(0, 200)}\nRead this document.` },
        ],
      }],
    });
    const after = await usageNow();
    await putRow("ai_usage", { month: after.month, cost: after.cost + costOf(res.usage, MODEL), calls: after.calls + 1 });
    if (res.stop_reason === "refusal") return reply({ error: "The assistant couldn't read that one. File it by hand." });
    const out = res.content.find((b) => b.type === "text");
    if (!out || out.type !== "text") return reply({ error: "No answer" }, 502);
    return reply({ ...JSON.parse(out.text), cost: costOf(res.usage, MODEL) });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return reply({ error: "The assistant's key isn't working (check ANTHROPIC_API_KEY)." }, 500);
    if (err instanceof Anthropic.RateLimitError) return reply({ error: "The assistant is busy, try again in a moment." }, 429);
    if (err instanceof Anthropic.APIError) return reply({ error: `Assistant error ${err.status}` }, 502);
    return reply({ error: "Assistant error" }, 500);
  }
});
