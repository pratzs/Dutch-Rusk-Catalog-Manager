// Keep the Worthy Digital Dashboard's figures warm.
//
// The dashboard (Next.js on Vercel) has /api/cron/warm, which fills its shared
// five-minute cache so visitors never wait 35-107 s on a cold Odoo read. It is
// meant to be called every five minutes, but GitHub's scheduler only runs it a
// few times a day and Vercel's plan has no five-minute cron. This server is up
// all the time on Render, so it makes the call instead.
//
// The route needs no secret: it only returns a status, and a slot that is
// already filled is answered from cache. It works to a 150 s budget and is
// allowed 300 s, so the timeout here is 330 s.
//
// One call at a time: if the last one is still going, the next tick is skipped.
// Errors are logged, never thrown. DASHBOARD_WARM=off turns it off;
// DASHBOARD_WARM_URL overrides the address.

const TAG = "[dashboard-warm]";
const DEFAULT_URL = "https://worthy-digital-dashboard.vercel.app/api/cron/warm";
const TIMEOUT_MS = 330_000;

let running = false;

export async function runDashboardWarm(source = "manual") {
  if (running) {
    console.log(`${TAG} ${source}: skipped, last call still running`);
    return { skipped: true };
  }
  running = true;
  const url = process.env.DASHBOARD_WARM_URL || DEFAULT_URL;
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "dutch-rusk-catalog-manager/dashboard-warm" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    const secs = Math.round((Date.now() - t0) / 1000);
    const summary = body ? `ok=${body.ok} done=${body.done} skipped=${body.skipped}` : "no JSON";
    console.log(`${TAG} ${source}: HTTP ${res.status} in ${secs}s ${summary}`);
    if (body && !body.ok) {
      const errs = (body.out || []).filter((o) => o.error).map((o) => `${JSON.stringify(o)}`).slice(0, 3);
      if (errs.length) console.error(`${TAG} errors: ${errs.join(" | ")}`);
    }
    return { status: res.status, ms: Date.now() - t0, ok: body?.ok };
  } catch (err) {
    console.error(`${TAG} ${source}: failed after ${Math.round((Date.now() - t0) / 1000)}s:`, err?.message ?? err);
    return { error: String(err?.message ?? err) };
  } finally {
    running = false;
  }
}

let started = false;
export function startDashboardWarmTimer() {
  if (started || process.env.DASHBOARD_WARM === "off") return;
  started = true;
  const minutes = Number(process.env.DASHBOARD_WARM_INTERVAL_MIN || 5);
  console.log(`${TAG} timer started, every ${minutes} min`);
  setTimeout(() => { runDashboardWarm("startup"); }, 60_000);
  const h = setInterval(() => { runDashboardWarm("timer"); }, minutes * 60_000);
  if (typeof h.unref === "function") h.unref();
}
