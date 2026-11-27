// app/routes/api.brevo-read.jsx
//
// Read-only Brevo reports for the Worthy Digital Dashboard (Command Center, Email tab, 27 Nov 2026).
// The Brevo keys stay on this app (BREVO_API_KEY = Dutch Rusk, BREVO_API_KEY_WORTHY = Worthy Products);
// the dashboard asks this route instead of holding them.
//
//   POST /api/brevo-read   header x-reports-key: <REPORTS_API_KEY>
//   body {"brand": "dutchrusk" | "worthy", "path": "/emailCampaigns?status=sent&..."}
//   -> the Brevo JSON, or {"error": "..."}; {"error": "not_connected"} when that brand has no key.
//
// Only GET, and only the report paths below: campaigns, automation workflows, email event and
// aggregate statistics, and the account name. Nothing can be sent, changed or deleted through here.

import { timingSafeEqual } from "node:crypto";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
// Constant-time compare, so the key cannot be guessed from response times
const sameKey = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
/* Only the fields the dashboard counts leave this app: never a recipient's email address, IP or the message body
   (27 Nov 2026, "make sure things are highly secured"). */
const slim = (path, j) => {
  if (path.startsWith("/smtp/statistics/events")) {
    return { events: (j.events || []).map((e) => ({ event: e.event, date: e.date, messageId: e.messageId, templateId: e.templateId,
      // why a send failed, with any email address taken out
      reason: e.reason ? String(e.reason).replace(/[^\s@<>]+@[^\s@<>]+/g, '[address]').slice(0, 200) : undefined })) };
  }
  if (path.startsWith("/emailCampaigns")) {
    const one = (c) => ({ id: c.id, name: c.name, subject: c.subject, status: c.status, sentDate: c.sentDate, scheduledAt: c.scheduledAt,
      sender: { name: c.sender?.name }, statistics: { globalStats: c.statistics?.globalStats || {} } });
    return j.campaigns ? { count: j.count, campaigns: j.campaigns.map(one) } : one(j);
  }
  return j;
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const ALLOWED = /^\/(account|emailCampaigns(\/\d+)?|automation\/workflows(\/\d+)?|smtp\/statistics\/(events|aggregatedReport|reports))(\?[\w\-=&:.%,]*)?$/;

export async function loader() {
  return json({ error: "use POST" }, 405);
}

export async function action({ request }) {
  const expected = process.env.REPORTS_API_KEY || "";
  const provided = request.headers.get("x-reports-key") || "";
  if (!expected || !sameKey(provided, expected)) return json({ error: "unauthorized" }, 401);

  let body = {};
  try { body = (await request.json()) || {}; } catch { /* bad body */ }
  const path = String(body.path || "");
  if (!ALLOWED.test(path)) return json({ error: "path not allowed" }, 400);
  const key = body.brand === "worthy" ? process.env.BREVO_API_KEY_WORTHY : process.env.BREVO_API_KEY;
  if (!key) return json({ error: "not_connected" }, 404);

  try {
    const res = await fetch(`https://api.brevo.com/v3${path}`, {
      headers: { "api-key": key, accept: "application/json" },
      signal: AbortSignal.timeout(25000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: j?.message || `Brevo ${res.status}` }, res.status === 404 ? 404 : 502);
    if (path === "/account") return json({ companyName: j.companyName || "" });   // never the account's email or address
    return json(slim(path, j));
  } catch (err) {
    return json({ error: String(err?.message ?? err).slice(0, 200) }, 502);
  }
}
