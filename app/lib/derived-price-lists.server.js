// Derived price lists: "this list = that list + its own prices".
//
// WHY THIS EXISTS (1 Dec 2026)
// FreshChoice stores were on TWO catalogs: General and FreshChoice Headoffice.
// FreshChoice Headoffice held only the ~140 prices agreed with FreshChoice and
// left everything else at full retail, so the stores relied on also being on
// General for every other price. Shopify copes with two catalogs, but the
// pricing Functions read ONE price list per company (custom.catalog_pricelist_id)
// and that was FreshChoice Headoffice: on every General-priced line they found
// no saving and added no "B2B Wholesale Price" row (order #3718, Fresh Choice
// Sumner). The business rule is simple: FreshChoice pay the FreshChoice
// Headoffice price where one is set, and the General price for everything else.
//
// WHAT THIS DOES
// Keeps the target list (FreshChoice Headoffice) equal to the base list
// (General) plus the target's own prices (overrides):
//   - every base price is copied into the target, compare-at included;
//   - a variant with an override keeps its own price and is never written;
//   - volume breaks follow the base for every non-override variant;
//   - a copied row is deleted when the base row goes away.
// Once the target is complete, the stores can sit on that one catalog and both
// Shopify and the Functions charge from the same list.
//
// WHO OWNS AN OVERRIDE
// The Shopify price list stays the place people edit FreshChoice prices. On the
// first run (seed) every target price that differs from the base becomes an
// override. After that, a target price that matches neither what this job last
// copied (baseSnapshot) nor the base is a change someone made in the admin, and
// it is ADOPTED as a new override, never overwritten. Deleting an override's row
// in the admin hands that variant back to the base price.
//
// It never touches compare-at on its own: when only the compare-at differs, the
// catalog repricer owns it (it keeps every catalog's compare-at equal to retail).
// The base list is only ever read.

export const EPS = 0.005;

// Refuse to drop more overrides than this in one run: a row "disappearing" in
// bulk is far more likely a bad read than people deleting prices one by one.
export const MAX_OVERRIDES_DROPPED = 10;

// Refuse to run if the base list suddenly has far fewer rows than last time.
export const MIN_BASE_FRACTION = 0.5;

const same = (a, b) => Math.abs(a - b) < EPS;
const breaksKey = (b) => (b ?? []).map((x) => `${x.min}@${Number(x.price).toFixed(2)}`).sort().join(",");

/**
 * Work out what to write. Pure: no I/O, so it is unit tested
 * (derived-price-lists.test.mjs).
 *
 *   base, target:        { variantGid: { price, compareAt } }
 *   baseBreaks,
 *   targetBreaks:        { variantGid: [{ min, price }] }  (variants with breaks only)
 *   overrides:           { variantGid: price }              (stored overrides)
 *   snapshot:            { variantGid: price }              (base as last copied)
 *   seeded:              false on the very first run
 *
 * Returns { upserts, deletes, breaks, adopt, drop, snapshot, abort }.
 *   upserts:  [{ variantGid, price, compareAt }]  copy base rows into the target
 *   deletes:  [variantGid]                        copied rows whose base row went away
 *   breaks:   [{ variantGid, add: [{min, price}] }] replace that variant's breaks
 *   adopt:    [{ variantGid, price, source }]     new overrides (seed or admin edit)
 *   drop:     [variantGid]                        overrides whose row a person deleted
 *   snapshot: the new baseSnapshot
 *   abort:    a reason string when it is unsafe to write anything
 */
export function planDerived({ base, target, baseBreaks = {}, targetBreaks = {}, overrides = {}, snapshot = {}, seeded }) {
  const baseCount = Object.keys(base).length;
  const snapCount = Object.keys(snapshot).length;
  if (baseCount === 0) return { abort: "base list returned no prices" };
  if (seeded && snapCount > 0 && baseCount < snapCount * MIN_BASE_FRACTION) {
    return { abort: `base list has ${baseCount} prices, last run had ${snapCount}; refusing to copy a partial read` };
  }

  const ov = { ...overrides };
  const adopt = [];
  const drop = [];

  // 1. Overrides whose target row is gone: a person deleted the price, so the
  //    variant goes back to the base price.
  for (const v of Object.keys(ov)) {
    if (!target[v]) drop.push(v);
  }
  if (drop.length > MAX_OVERRIDES_DROPPED) {
    return { abort: `${drop.length} override rows are missing from the target list; refusing to drop them all at once` };
  }
  for (const v of drop) delete ov[v];

  // 2. Target prices nobody told us about become overrides.
  for (const [v, t] of Object.entries(target)) {
    if (v in ov) {
      // An override edited again in the admin: remember the new price.
      if (!same(t.price, ov[v])) {
        adopt.push({ variantGid: v, price: t.price, source: "admin-edit" });
        ov[v] = t.price;
      }
      continue;
    }
    const b = base[v];
    if (!seeded) {
      if (!b || !same(t.price, b.price)) {
        adopt.push({ variantGid: v, price: t.price, source: "seed" });
        ov[v] = t.price;
      }
      continue;
    }
    const last = snapshot[v];
    if (last === undefined) {
      // Never copied by this job. Matching the base is fine; anything else was
      // put there by a person.
      if (!b || !same(t.price, b.price)) {
        adopt.push({ variantGid: v, price: t.price, source: "admin-edit" });
        ov[v] = t.price;
      }
    } else if (!same(t.price, last) && !(b && same(t.price, b.price))) {
      // Neither what we copied nor the current base: a person changed it.
      adopt.push({ variantGid: v, price: t.price, source: "admin-edit" });
      ov[v] = t.price;
    }
  }

  // 3. Copy the base into every non-override variant.
  const upserts = [];
  const breaks = [];
  for (const [v, b] of Object.entries(base)) {
    if (v in ov) continue;
    const t = target[v];
    if (!t || !same(t.price, b.price)) {
      upserts.push({ variantGid: v, price: b.price, compareAt: b.compareAt ?? null });
    }
    if (breaksKey(baseBreaks[v]) !== breaksKey(targetBreaks[v])) {
      breaks.push({ variantGid: v, add: baseBreaks[v] ?? [], hadBreaks: !!targetBreaks[v]?.length });
    }
  }

  // 4. A copied row whose base row has gone: remove the copy too.
  const deletes = [];
  for (const v of Object.keys(target)) {
    if (v in ov || base[v]) continue;
    deletes.push(v);
  }

  const nextSnapshot = {};
  for (const [v, b] of Object.entries(base)) nextSnapshot[v] = b.price;

  return { upserts, deletes, breaks, adopt, drop, snapshot: nextSnapshot, abort: null };
}

// ---------------------------------------------------------------- Shopify I/O

const LIST_QUERY = `query DerivedListPage($id: ID!, $a: String) {
  priceList(id: $id) {
    id
    prices(first: 100, after: $a, originType: FIXED) {
      pageInfo { hasNextPage endCursor }
      nodes {
        variant { id }
        price { amount }
        compareAtPrice { amount }
        quantityPriceBreaks(first: 5) { nodes { minimumQuantity price { amount } } }
      }
    }
  }
}`;

/** Every FIXED price on a list, with its breaks. Throws rather than return part of it. */
export async function readList(gql, priceListId) {
  const rows = {};
  const breaks = {};
  let after = null;
  do {
    const d = await gql(LIST_QUERY, { id: priceListId, a: after });
    const page = d?.priceList?.prices;
    if (!page) throw new Error(`price list ${priceListId}: no prices returned`);
    for (const n of page.nodes) {
      const v = n.variant?.id;
      if (!v) continue;
      rows[v] = {
        price: parseFloat(n.price.amount),
        compareAt: n.compareAtPrice ? parseFloat(n.compareAtPrice.amount) : null,
      };
      const bs = n.quantityPriceBreaks?.nodes ?? [];
      if (bs.length) breaks[v] = bs.map((b) => ({ min: b.minimumQuantity, price: parseFloat(b.price.amount) }));
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return { rows, breaks };
}

const money = (x) => ({ amount: (Math.round(x * 100) / 100).toFixed(2), currencyCode: "NZD" });

async function writePlan(gql, priceListId, plan, log) {
  for (let i = 0; i < plan.upserts.length; i += 100) {
    const batch = plan.upserts.slice(i, i + 100).map((u) => {
      const row = { variantId: u.variantGid, price: money(u.price) };
      if (u.compareAt) row.compareAtPrice = money(u.compareAt);
      return row;
    });
    const d = await gql(
      `mutation($id:ID!,$p:[PriceListPriceInput!]!){ priceListFixedPricesUpdate(priceListId:$id, pricesToAdd:$p, variantIdsToDelete:[]){ userErrors{ field message code } } }`,
      { id: priceListId, p: batch },
    );
    const errs = d.priceListFixedPricesUpdate.userErrors;
    if (errs.length) throw new Error(`derived upserts: ${JSON.stringify(errs).slice(0, 300)}`);
  }
  for (let i = 0; i < plan.deletes.length; i += 100) {
    const d = await gql(
      `mutation($id:ID!,$v:[ID!]!){ priceListFixedPricesUpdate(priceListId:$id, pricesToAdd:[], variantIdsToDelete:$v){ userErrors{ field message code } } }`,
      { id: priceListId, v: plan.deletes.slice(i, i + 100) },
    );
    const errs = d.priceListFixedPricesUpdate.userErrors;
    if (errs.length) throw new Error(`derived deletes: ${JSON.stringify(errs).slice(0, 300)}`);
  }
  // Breaks last: a break needs its fixed price to exist first.
  for (let i = 0; i < plan.breaks.length; i += 50) {
    const chunk = plan.breaks.slice(i, i + 50);
    const del = chunk.filter((b) => b.hadBreaks).map((b) => b.variantGid);
    const add = chunk.flatMap((b) => b.add.map((x) => ({ variantId: b.variantGid, minimumQuantity: x.min, price: money(x.price) })));
    const d = await gql(
      `mutation($id:ID!,$in:QuantityPricingByVariantUpdateInput!){ quantityPricingByVariantUpdate(priceListId:$id, input:$in){ userErrors{ field message code } } }`,
      {
        id: priceListId,
        in: {
          quantityPriceBreaksToDeleteByVariantId: del,
          quantityPriceBreaksToAdd: add,
          quantityPriceBreaksToDelete: [], quantityRulesToAdd: [], quantityRulesToDeleteByVariantId: [], pricesToAdd: [], pricesToDeleteByVariantId: [],
        },
      },
    );
    const errs = d.quantityPricingByVariantUpdate.userErrors;
    if (errs.length) throw new Error(`derived breaks: ${JSON.stringify(errs).slice(0, 300)}`);
  }
  log(`[derived-price-lists] ${priceListId}: wrote ${plan.upserts.length} price(s), deleted ${plan.deletes.length}, breaks ${plan.breaks.length}`);
}

/**
 * Bring one derived list into line. Returns a summary; `changed` is true when
 * anything was written to Shopify (the caller then runs the price sync so the
 * pricing metafields follow).
 */
export async function syncOneDerived(gql, cfg, { dryRun = false, log = console.log } = {}) {
  const { default: prisma } = await import("../db.server.js");
  const [baseData, targetData] = [await readList(gql, cfg.basePriceListId), await readList(gql, cfg.targetPriceListId)];
  const stored = await prisma.priceListOverride.findMany({ where: { targetPriceListId: cfg.targetPriceListId } });
  const overrides = Object.fromEntries(stored.map((o) => [o.variantGid, o.price]));
  let snapshot = {};
  try { snapshot = JSON.parse(cfg.baseSnapshot || "{}"); } catch { snapshot = {}; }

  const plan = planDerived({
    base: baseData.rows, target: targetData.rows,
    baseBreaks: baseData.breaks, targetBreaks: targetData.breaks,
    overrides, snapshot, seeded: !!cfg.seededAt,
  });
  const summary = {
    target: cfg.targetPriceListId,
    label: cfg.label,
    baseRows: Object.keys(baseData.rows).length,
    targetRows: Object.keys(targetData.rows).length,
    overrides: Object.keys(overrides).length,
    dryRun,
  };
  if (plan.abort) {
    log(`[derived-price-lists] ${cfg.label}: NOT RUN: ${plan.abort}`);
    const text = `aborted: ${plan.abort}`;
    if (!dryRun) await prisma.derivedPriceList.update({ where: { id: cfg.id }, data: { lastRunAt: new Date(), lastResult: text } });
    // Alert once per new problem, not every hour it persists.
    return { ...summary, aborted: plan.abort, newProblem: cfg.lastResult !== text, changed: false };
  }
  Object.assign(summary, {
    upserts: plan.upserts.length,
    deletes: plan.deletes.length,
    breaks: plan.breaks.length,
    adopted: plan.adopt.length,
    adoptedFromAdmin: plan.adopt.filter((a) => a.source === "admin-edit").map((a) => ({ variantGid: a.variantGid, price: a.price })),
    dropped: plan.drop,
    overridesAfter: Object.keys(overrides).length - plan.drop.length + plan.adopt.filter((a) => !(a.variantGid in overrides)).length,
  });
  if (dryRun) return { ...summary, changed: false, sample: plan.upserts.slice(0, 5) };

  // Overrides are recorded BEFORE anything is written, so a failure half way
  // can never leave an agreed price unprotected on the next run.
  for (const a of plan.adopt) {
    await prisma.priceListOverride.upsert({
      where: { targetPriceListId_variantGid: { targetPriceListId: cfg.targetPriceListId, variantGid: a.variantGid } },
      create: { shop: cfg.shop, targetPriceListId: cfg.targetPriceListId, variantGid: a.variantGid, price: a.price, source: a.source },
      update: { price: a.price, source: a.source },
    });
  }
  if (plan.drop.length) {
    await prisma.priceListOverride.deleteMany({ where: { targetPriceListId: cfg.targetPriceListId, variantGid: { in: plan.drop } } });
  }
  await writePlan(gql, cfg.targetPriceListId, plan, log);
  const changed = plan.upserts.length + plan.deletes.length + plan.breaks.length > 0;
  const resultText = `copied ${plan.upserts.length}, deleted ${plan.deletes.length}, breaks ${plan.breaks.length}, adopted ${plan.adopt.length}, dropped ${plan.drop.length}`;
  await prisma.derivedPriceList.update({
    where: { id: cfg.id },
    data: { baseSnapshot: JSON.stringify(plan.snapshot), seededAt: cfg.seededAt ?? new Date(), lastRunAt: new Date(), lastResult: resultText },
  });
  log(`[derived-price-lists] ${cfg.label}: ${resultText}`);
  if (plan.adopt.some((a) => a.source === "admin-edit") || plan.drop.length) {
    log(`[derived-price-lists] ${cfg.label}: admin changes adopted ${JSON.stringify(summary.adoptedFromAdmin).slice(0, 500)}, overrides handed back to base ${JSON.stringify(plan.drop).slice(0, 300)}`);
  }
  return { ...summary, changed };
}

/** Every enabled derived list. Never throws: one bad list must not stop the hourly run. */
export async function syncDerivedPriceLists(gql, { dryRun = false, log = console.log } = {}) {
  const { default: prisma } = await import("../db.server.js");
  const lists = await prisma.derivedPriceList.findMany({ where: { enabled: true } });
  const results = [];
  for (const cfg of lists) {
    try {
      results.push(await syncOneDerived(gql, cfg, { dryRun, log }));
    } catch (e) {
      log(`[derived-price-lists] ${cfg.label} failed: ${e.message}`);
      const text = `error: ${e.message}`.slice(0, 500);
      await prisma.derivedPriceList.update({ where: { id: cfg.id }, data: { lastRunAt: new Date(), lastResult: text } }).catch(() => {});
      results.push({ target: cfg.targetPriceListId, label: cfg.label, error: e.message, newProblem: cfg.lastResult !== text, changed: false });
    }
  }
  return { results, changed: results.some((r) => r.changed) };
}
