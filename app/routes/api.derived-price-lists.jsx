// app/routes/api.derived-price-lists.jsx
//
// Manage "derived" price lists (a list = another list + its own prices). See
// app/lib/derived-price-lists.server.js. The hourly maintenance run keeps every
// enabled one in line; this route is for setting one up and checking it.
//
// POST, header x-cron-secret = CRON_SECRET, JSON body:
//   { action: "register", target, base, label }  add one (disabled until applied)
//   { action: "dry-run" }                         what the next run would do, writes nothing
//   { action: "apply", target }                   enable that list and run it now
//   { action: "status" }                          stored config and override counts
// target / base are PriceList GIDs.
import { adminGql } from "../lib/brand-order.server";
import { getAdminToken } from "../lib/admin-token.server";
import { syncOneDerived, syncDerivedPriceLists } from "../lib/derived-price-lists.server";

async function triggerFullSync() {
  const url = `${process.env.SHOPIFY_APP_URL ?? "https://dutch-rusk-catalog-manager.onrender.com"}/api/catalog-price-sync`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-cron-secret": process.env.CRON_SECRET ?? "" },
      body: JSON.stringify({ variantIds: null }),
    });
    return await res.json().catch(() => ({}));
  } catch (e) {
    return { error: e.message };
  }
}

export async function action({ request }) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret || request.headers.get("x-cron-secret") !== secret) {
    return Response.json({ error: "unauthorised" }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const { default: prisma } = await import("../db.server");

  try {
    if (body.action === "status") {
      const lists = await prisma.derivedPriceList.findMany();
      const out = [];
      for (const l of lists) {
        const n = await prisma.priceListOverride.count({ where: { targetPriceListId: l.targetPriceListId } });
        out.push({ label: l.label, target: l.targetPriceListId, base: l.basePriceListId, enabled: l.enabled, seededAt: l.seededAt, lastRunAt: l.lastRunAt, lastResult: l.lastResult, overrides: n });
      }
      return Response.json({ success: true, lists: out });
    }

    const { shop, accessToken } = await getAdminToken();
    const gql = adminGql(shop, accessToken);

    if (body.action === "register") {
      const { target, base, label = "" } = body;
      if (!/^gid:\/\/shopify\/PriceList\/\d+$/.test(target ?? "") || !/^gid:\/\/shopify\/PriceList\/\d+$/.test(base ?? "") || target === base) {
        return Response.json({ error: "target and base must be two different PriceList GIDs" }, { status: 400 });
      }
      const row = await prisma.derivedPriceList.upsert({
        where: { targetPriceListId: target },
        create: { shop, targetPriceListId: target, basePriceListId: base, label, enabled: false },
        update: { basePriceListId: base, label },
      });
      return Response.json({ success: true, registered: { id: row.id, label: row.label, enabled: row.enabled, seededAt: row.seededAt } });
    }

    if (body.action === "dry-run") {
      const lists = await prisma.derivedPriceList.findMany();
      const results = [];
      for (const cfg of lists) results.push(await syncOneDerived(gql, cfg, { dryRun: true, log: () => {} }));
      return Response.json({ success: true, results });
    }

    if (body.action === "apply") {
      const cfg = await prisma.derivedPriceList.findUnique({ where: { targetPriceListId: body.target ?? "" } });
      if (!cfg) return Response.json({ error: "not registered" }, { status: 404 });
      const enabled = await prisma.derivedPriceList.update({ where: { id: cfg.id }, data: { enabled: true } });
      const result = await syncOneDerived(gql, enabled, { log: console.log });
      const sync = result.changed ? await triggerFullSync() : null;
      return Response.json({ success: !result.error && !result.aborted, result, sync });
    }

    if (body.action === "run") {
      const r = await syncDerivedPriceLists(gql, { log: console.log });
      return Response.json({ success: true, ...r });
    }

    return Response.json({ error: "unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[derived-price-lists] route failed:", err);
    return Response.json({ error: err.message }, { status: 500 });
  }
}
