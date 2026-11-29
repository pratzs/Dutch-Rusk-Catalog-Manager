// app/routes/api.invite-send.jsx
//
// Branded invite and password emails for the Worthy Digital Dashboard's Users page (30 Nov 2026).
// The Brevo key stays on this app (BREVO_API_KEY_WORTHY, Worthy's account); the dashboard asks this route.
//
//   POST /api/invite-send   header x-reports-key: <REPORTS_API_KEY>
//   body {"to", "name", "inviter", "kind": "invite" | "reset", "setLink", "dashboard": {"group"} | null,
//         "connector": {"rep": bool} | null, "dryRun": bool}
//   -> {"ok": true, "messageId"} | {"ok": true, "html", "subject"} (dryRun) | {"error"}
//
// Safe if the key ever leaked: this route can only send THIS email, written here, with links that must point at the
// dashboard. No free text, no other template, no other links. At most 60 a day.

import { timingSafeEqual } from "node:crypto";

const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const sameKey = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const SITE = "https://worthy-digital-dashboard.vercel.app";
const LOGO = `${SITE}/logo-black.png`;
const GROUPS = { mgmt: "Management", bdm: "Business Development & Marketing", purch: "Purchasing & Stock" };
// Worthy brand: Gold #FDB714, Dark brown #66270F, Orange #F58220, Rust #B13924
const C = { gold: "#FDB714", brown: "#66270F", orange: "#F58220", rust: "#B13924", ink: "#2B1A12", soft: "#7A6A60", line: "#EFE6DC", bg: "#FBF7F2" };
const FONT = "'Neue Haas Grotesk Text Pro','Helvetica Neue',Helvetica,Arial,sans-serif";

let day = "", sent = 0;
const allowSend = () => { const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; sent = 0; } return sent < 60; };

const button = (href, label) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px"><tr><td style="background:${C.rust};border-radius:999px">
   <a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:15px;font-weight:600;color:#fff;text-decoration:none;border-radius:999px">${esc(label)}</a></td></tr></table>`;
const section = (title, body) =>
  `<tr><td style="padding:22px 36px 0"><div style="border:1px solid ${C.line};border-radius:14px;padding:20px 22px">
   <div style="font-family:${FONT};font-size:16px;font-weight:700;color:${C.brown};margin:0 0 10px">${title}</div>${body}</div></td></tr>`;
const p = (t) => `<p style="font-family:${FONT};font-size:14.5px;line-height:1.6;color:${C.ink};margin:0 0 10px">${t}</p>`;
const steps = (items) => `<ol style="font-family:${FONT};font-size:14.5px;line-height:1.65;color:${C.ink};margin:0 0 6px;padding-left:20px">${items.map((i) => `<li style="margin:0 0 6px">${i}</li>`).join("")}</ol>`;
const code = (t) => `<span style="font-family:Consolas,Menlo,monospace;font-size:13px;background:${C.bg};border:1px solid ${C.line};border-radius:6px;padding:2px 7px;color:${C.brown};word-break:break-all">${esc(t)}</span>`;

function build({ name, inviter, kind, setLink, dashboard, connector }) {
  const first = esc(String(name || "").split(/\s+/)[0] || "there");
  const by = inviter ? esc(inviter) : "Worthy";
  const mcpUrl = connector?.rep ? `${SITE}/api/rep-mcp` : `${SITE}/api/mcp`;
  const what = [dashboard && "the Worthy Digital Dashboard", connector && "Worthy Reports in your own Claude or ChatGPT"].filter(Boolean).join(" and ");
  const subject = kind === "reset" ? "Reset your Worthy password" : `${inviter ? `${inviter} has` : "You have been"} given you access to ${dashboard ? "the Worthy Digital Dashboard" : "Worthy Reports"}`;
  const pre = kind === "reset" ? "Set a new password for your Worthy sign-in." : `Set your password to start using ${what}.`;

  const rows = [];
  if (kind === "reset") {
    rows.push(`<tr><td style="padding:30px 36px 0">${p(`Hi ${first},`)}${p("Someone asked to reset the password for your Worthy sign-in. Choose a new one with the button below. If it was not you, you can ignore this email and nothing changes.")}
      ${button(setLink, "Set a new password")}<p style="font-family:${FONT};font-size:12.5px;color:${C.soft};margin:6px 0 0">The link works once and expires in 24 hours.</p></td></tr>`);
  } else {
    rows.push(`<tr><td style="padding:30px 36px 0">${p(`Hi ${first},`)}${p(`${by} has given you access to ${esc(what)}. First, set your own password. You will use it with your work email every time you sign in${connector ? ", on the dashboard and in Claude or ChatGPT alike" : ""}.`)}
      ${button(setLink, "Set my password")}<p style="font-family:${FONT};font-size:12.5px;color:${C.soft};margin:6px 0 0">The link works once and expires in 7 days. Never share your password; nobody at Worthy will ask you for it.</p></td></tr>`);
    if (dashboard) {
      rows.push(section("The dashboard", p(`Sign in at ${code(SITE.replace("https://", ""))} with your work email and your new password. You are set up for <b>${esc(GROUPS[dashboard.group] || "your team")}</b>, so you see that team's menus.`)
        + button(`${SITE}/login`, "Open the dashboard")));
    }
    if (connector) {
      rows.push(section("Worthy Reports in Claude or ChatGPT", p("Ask questions about Worthy's figures in your own Claude or ChatGPT account. It takes two minutes, once.")
        + `<div style="font-family:${FONT};font-size:13px;font-weight:700;color:${C.orange};letter-spacing:.04em;text-transform:uppercase;margin:12px 0 6px">In Claude</div>`
        + steps([
          `Open <a href="https://claude.ai/settings/connectors" style="color:${C.rust}">claude.ai</a>, then <b>Settings → Connectors → Add custom connector</b>.`,
          `Name it <b>Worthy Reports</b> and paste this URL: ${code(mcpUrl)}`,
          `Press <b>Connect</b>. A Worthy sign-in page opens: enter your work email and the password you set above.`,
          `In a new chat, turn on <b>Worthy Reports</b> from the tools menu and ask, for example, <i>"How are sales this month?"</i>`,
        ])
        + `<div style="font-family:${FONT};font-size:13px;font-weight:700;color:${C.orange};letter-spacing:.04em;text-transform:uppercase;margin:14px 0 6px">In ChatGPT</div>`
        + steps([
          `Open <a href="https://chatgpt.com" style="color:${C.rust}">chatgpt.com</a>, then <b>Settings → Apps &amp; Connectors → Advanced</b> and turn on <b>Developer mode</b>.`,
          `Choose <b>Create</b>, name it <b>Worthy Reports</b>, paste the same URL and pick <b>OAuth</b>.`,
          `Sign in on the Worthy page with your work email and your password, then pick Worthy Reports in a new chat.`,
        ])
        + p(`<span style="font-size:13px;color:${C.soft}">${connector.rep ? "You only ever see your own and your team's figures." : "You only ever see what your team is set up to see."} The AI use is on your own Claude or ChatGPT plan.</span>`)));
    }
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};padding:28px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:18px;overflow:hidden;border:1px solid ${C.line}">
  <tr><td style="height:6px;background:${C.gold};font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td style="padding:26px 36px 0"><img src="${LOGO}" alt="Worthy" width="120" style="display:block;width:120px;height:auto;border:0"></td></tr>
  <tr><td style="padding:20px 36px 0"><div style="font-family:'Neue Haas Grotesk Display Pro','Helvetica Neue',Helvetica,Arial,sans-serif;font-size:26px;line-height:1.25;color:${C.brown}">${kind === "reset" ? "Reset your password" : "Welcome to Worthy's figures"}</div></td></tr>
  ${rows.join("\n")}
  <tr><td style="padding:26px 36px 30px"><div style="border-top:1px solid ${C.line};padding-top:16px;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.soft}">
    Questions? Reply to this email or ask your manager.<br>Worthy · Auckland, New Zealand</div></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

async function pickSender(key) {
  const res = await fetch("https://api.brevo.com/v3/senders", { headers: { "api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  const live = (j.senders || []).filter((s) => s.active);
  const rank = (s) => (/@worthy\.nz$/i.test(s.email) ? 0 : /@worthyproducts\.nz$/i.test(s.email) ? 1 : 2);
  return live.sort((a, b) => rank(a) - rank(b))[0] || null;
}

export async function loader() {
  return json({ error: "use POST" }, 405);
}

export async function action({ request }) {
  const expected = process.env.REPORTS_API_KEY || "";
  const provided = request.headers.get("x-reports-key") || "";
  if (!expected || !sameKey(provided, expected)) return json({ error: "unauthorized" }, 401);

  let b = {};
  try { b = (await request.json()) || {}; } catch { /* bad body */ }
  const to = String(b.to || "").trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(to)) return json({ error: "bad recipient" }, 400);
  if (!["invite", "reset"].includes(b.kind)) return json({ error: "bad kind" }, 400);
  if (!String(b.setLink || "").startsWith(`${SITE}/welcome?t=`) || !/^[\w\-=?&/:.]+$/.test(b.setLink)) return json({ error: "bad link" }, 400);
  if (b.kind === "invite" && !b.dashboard && !b.connector) return json({ error: "nothing to invite to" }, 400);
  const msg = build({
    name: String(b.name || "").slice(0, 60), inviter: String(b.inviter || "").slice(0, 40), kind: b.kind, setLink: b.setLink,
    dashboard: b.dashboard ? { group: String(b.dashboard.group || "") } : null,
    connector: b.connector ? { rep: b.connector.rep === true } : null,
  });
  if (b.dryRun) return json({ ok: true, ...msg });

  const key = process.env.BREVO_API_KEY_WORTHY;
  if (!key) return json({ error: "not_connected" }, 404);
  if (!allowSend()) return json({ error: "Daily limit reached (60 emails). Try again tomorrow." }, 429);
  try {
    const sender = await pickSender(key);
    if (!sender) return json({ error: "No verified sender in Worthy's Brevo account" }, 502);
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        sender: { name: "Worthy Dashboard", email: sender.email },
        to: [{ email: to, name: String(b.name || "").slice(0, 60) || undefined }],
        subject: msg.subject, htmlContent: msg.html, tags: ["worthy-dashboard-invite"],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: j?.message || `Brevo ${res.status}` }, 502);
    sent += 1;
    return json({ ok: true, messageId: j.messageId || null, from: sender.email });
  } catch (err) {
    return json({ error: String(err?.message ?? err).slice(0, 200) }, 502);
  }
}
