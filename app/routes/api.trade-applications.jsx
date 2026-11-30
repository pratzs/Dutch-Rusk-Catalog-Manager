// app/routes/api.trade-applications.jsx
//
// Trade sign-up form applications for the Worthy dashboard's tracker (Command Center, 30 Nov 2026).
// The step form (live 10 Nov 2026 on worthyproducts.nz and dutchrusk.co.nz) emails the team ("New trade account
// application: <company>", tag trade_application) and the applicant (tag trade_application_copy) through Brevo.
// This reads those two from Brevo's send log and pairs them (same sender, within 2 minutes): one row per application
// with the business name, the site, the date and the applicant's email (used by the dashboard only to match the
// application to the account staff create; never shown). Our own tests are left out.
//
//   POST /api/trade-applications   header x-reports-key: <REPORTS_API_KEY>   body {"since": "2026-11-10"}
//   -> {"applications": [{ id, brand, company, email, appliedAt }]}
// Read-only. Uses BREVO_API_KEY (the account the form sends from).

import { timingSafeEqual } from "node:crypto";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const sameKey = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const TEAM = ["accounts@worthyproducts.nz", "admin@dutchrusk.co.nz"];
const PREFIX = "New trade account application: ";

async function events(key, tag, since, until) {
  const out = [];
  for (let o = 0; o < 2000; o += 100) {
    const r = await fetch(`https://api.brevo.com/v3/smtp/statistics/events?limit=100&offset=${o}&tags=${tag}&event=requests&startDate=${since}&endDate=${until}`,
      { headers: { "api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(25000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || `Brevo ${r.status}`);
    out.push(...(j.events || []));
    if (!j.events || j.events.length < 100) break;
  }
  return out;
}

// The address on an application, read back from the team's email for ones sent before the form told the dashboard
// itself (30 Nov 2026). Only for the ids asked for, at most 40 a call, so Brevo is not read for every application each time.
const strip = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
async function addressOf(key, messageId) {
  const list = await fetch(`https://api.brevo.com/v3/smtp/emails?messageId=${encodeURIComponent(messageId)}`, { headers: { "api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => ({}));
  const uuid = list?.transactionalEmails?.[0]?.uuid;
  if (!uuid) return "";
  const one = await fetch(`https://api.brevo.com/v3/smtp/emails/${uuid}`, { headers: { "api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(15000) }).then((r) => r.json()).catch(() => ({}));
  const body = String(one?.body || "");
  for (const label of ["Business address", "Delivery address"]) {
    const m = body.match(new RegExp(`${label}</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`, "i"));
    if (m && strip(m[1])) return strip(m[1]).slice(0, 200);
  }
  return "";
}

export async function loader() { return json({ error: "use POST" }, 405); }

export async function action({ request }) {
  const expected = process.env.REPORTS_API_KEY || "";
  if (!expected || !sameKey(request.headers.get("x-reports-key") || "", expected)) return json({ error: "unauthorized" }, 401);
  const key = process.env.BREVO_API_KEY;
  if (!key) return json({ error: "not_connected" }, 404);
  let b = {};
  try { b = (await request.json()) || {}; } catch { /* default */ }
  const since = /^\d{4}-\d{2}-\d{2}$/.test(b.since || "") ? b.since : "2026-11-10";
  const until = new Date().toISOString().slice(0, 10);   // Brevo refuses an end date after its own (UTC) today
  if (Array.isArray(b.addressFor)) {
    const out = {};
    for (const id of b.addressFor.slice(0, 40).map(String)) { try { out[id] = await addressOf(key, id); } catch { out[id] = ""; } }
    return json({ addresses: out });
  }
  try {
    const team = (await events(key, "trade_application", since, until)).filter((e) => TEAM.includes(String(e.email || "").toLowerCase())
      && !/TEST ONLY|^demo$/i.test(String(e.subject || "").replace(PREFIX, "").trim()));
    const copies = await events(key, "trade_application_copy", since, until);
    const applications = team.map((e) => {
      const t = Date.parse(e.date);
      const copy = copies.filter((c) => c.from === e.from && Math.abs(Date.parse(c.date) - t) < 120000)
        .sort((a, c) => Math.abs(Date.parse(a.date) - t) - Math.abs(Date.parse(c.date) - t))[0];
      return {
        id: e.messageId || `${e.date}|${e.subject}`,
        brand: String(e.from || "").includes("dutchrusk") ? "dutchrusk" : "worthyproducts",
        company: String(e.subject || "").replace(PREFIX, "").trim().slice(0, 120),
        email: String(copy?.email || "").toLowerCase().slice(0, 160),
        appliedAt: e.date,
      };
    });
    return json({ applications });
  } catch (err) {
    return json({ error: String(err?.message ?? err).slice(0, 200) }, 502);
  }
}
