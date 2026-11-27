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

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const ALLOWED = /^\/(account|emailCampaigns(\/\d+)?|automation\/workflows(\/\d+)?|smtp\/statistics\/(events|aggregatedReport|reports))(\?[\w\-=&:.%,]*)?$/;

export async function loader() {
  return json({ error: "use POST" }, 405);
}

export async function action({ request }) {
  const expected = process.env.REPORTS_API_KEY || "";
  const provided = request.headers.get("x-reports-key") || "";
  if (!expected || provided !== expected) return json({ error: "unauthorized" }, 401);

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
    return json(j);
  } catch (err) {
    return json({ error: String(err?.message ?? err).slice(0, 200) }, 502);
  }
}
