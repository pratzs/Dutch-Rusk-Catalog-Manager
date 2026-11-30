// node --test app/lib/derived-price-lists.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { planDerived, MAX_OVERRIDES_DROPPED } from "./derived-price-lists.server.js";

const r = (price, compareAt = null) => ({ price, compareAt });
const ids = (arr) => arr.map((x) => (typeof x === "string" ? x : x.variantGid)).sort();

test("seed: target prices that differ from base become overrides, the rest is copied", () => {
  const base = { A: r(72, 80), B: r(14.78, 16.42), H: r(26.1, 29) };
  // FreshChoice today: B at retail is not on the list; H dearer than General
  // (agreed price); X a FreshChoice-only product.
  const target = { H: r(27.12, 29), X: r(5, 6), A: r(72, 80) };
  const p = planDerived({ base, target, seeded: false });
  assert.equal(p.abort, null);
  assert.deepEqual(ids(p.adopt), ["H", "X"]);
  assert.ok(p.adopt.every((a) => a.source === "seed"));
  assert.deepEqual(ids(p.upserts), ["B"]); // A already equal, H/X are overrides
  assert.deepEqual(p.upserts[0], { variantGid: "B", price: 14.78, compareAt: 16.42 });
  assert.deepEqual(p.deletes, []);
  assert.deepEqual(p.snapshot, { A: 72, B: 14.78, H: 26.1 });
});

test("an override is never written, even when the base changes", () => {
  const p = planDerived({
    base: { H: r(25, 29) }, target: { H: r(27.12) }, overrides: { H: 27.12 }, snapshot: { H: 26.1 }, seeded: true,
  });
  assert.deepEqual(p.upserts, []);
  assert.deepEqual(p.adopt, []);
});

test("a base price change is followed on copied rows", () => {
  const p = planDerived({ base: { A: r(70, 80) }, target: { A: r(72, 80) }, snapshot: { A: 72 }, seeded: true });
  assert.deepEqual(p.upserts, [{ variantGid: "A", price: 70, compareAt: 80 }]);
  assert.deepEqual(p.adopt, []);
});

test("a price a person changed in the admin is adopted, not overwritten", () => {
  const p = planDerived({ base: { A: r(72, 80) }, target: { A: r(65, 80) }, snapshot: { A: 72 }, seeded: true });
  assert.deepEqual(p.adopt, [{ variantGid: "A", price: 65, source: "admin-edit" }]);
  assert.deepEqual(p.upserts, []);
});

test("an override edited again in the admin is re-recorded at the new price", () => {
  const p = planDerived({ base: { H: r(26.1) }, target: { H: r(27.5) }, overrides: { H: 27.12 }, snapshot: { H: 26.1 }, seeded: true });
  assert.deepEqual(p.adopt, [{ variantGid: "H", price: 27.5, source: "admin-edit" }]);
  assert.deepEqual(p.upserts, []);
});

test("a new row a person adds for a product General does not price is adopted", () => {
  const p = planDerived({ base: { A: r(72) }, target: { A: r(72), N: r(9) }, snapshot: { A: 72 }, seeded: true });
  assert.deepEqual(ids(p.adopt), ["N"]);
  assert.deepEqual(p.deletes, []);
});

test("deleting an override row in the admin hands the variant back to the base price", () => {
  const p = planDerived({ base: { H: r(26.1, 29) }, target: {}, overrides: { H: 27.12 }, snapshot: { H: 26.1 }, seeded: true });
  assert.deepEqual(p.drop, ["H"]);
  assert.deepEqual(p.upserts, [{ variantGid: "H", price: 26.1, compareAt: 29 }]);
});

test("a copied row is deleted when its base row goes away", () => {
  const p = planDerived({ base: { A: r(72) }, target: { A: r(72), G: r(10) }, snapshot: { A: 72, G: 10 }, seeded: true });
  assert.deepEqual(p.deletes, ["G"]);
  assert.deepEqual(p.adopt, []);
});

test("a row whose base went away but which a person had changed is kept as an override", () => {
  const p = planDerived({ base: { A: r(72) }, target: { A: r(72), G: r(8) }, snapshot: { A: 72, G: 10 }, seeded: true });
  assert.deepEqual(p.deletes, []);
  assert.deepEqual(ids(p.adopt), ["G"]);
});

test("volume breaks follow the base on copied variants only", () => {
  const p = planDerived({
    base: { A: r(72), H: r(26.1) },
    baseBreaks: { A: [{ min: 12, price: 70 }], H: [{ min: 6, price: 25 }] },
    target: { A: r(72), H: r(27.12) },
    targetBreaks: {},
    overrides: { H: 27.12 }, snapshot: { A: 72, H: 26.1 }, seeded: true,
  });
  assert.deepEqual(p.breaks, [{ variantGid: "A", add: [{ min: 12, price: 70 }], hadBreaks: false }]);
});

test("breaks removed from the base are removed from the copy", () => {
  const p = planDerived({
    base: { A: r(72) }, baseBreaks: {},
    target: { A: r(72) }, targetBreaks: { A: [{ min: 12, price: 70 }] },
    snapshot: { A: 72 }, seeded: true,
  });
  assert.deepEqual(p.breaks, [{ variantGid: "A", add: [], hadBreaks: true }]);
});

test("compare-at differences alone are left to the repricer", () => {
  const p = planDerived({ base: { A: r(72, 80) }, target: { A: r(72, 81) }, snapshot: { A: 72 }, seeded: true });
  assert.deepEqual(p.upserts, []);
});

test("refuses to copy a partial read of the base", () => {
  const snapshot = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`V${i}`, 1]));
  const p = planDerived({ base: { V1: r(1) }, target: {}, snapshot, seeded: true });
  assert.match(p.abort, /partial read/);
});

test("refuses an empty base", () => {
  assert.match(planDerived({ base: {}, target: {}, seeded: false }).abort, /no prices/);
});

test("refuses to drop many overrides at once", () => {
  const overrides = Object.fromEntries(Array.from({ length: MAX_OVERRIDES_DROPPED + 1 }, (_, i) => [`O${i}`, 5]));
  const p = planDerived({ base: { A: r(72) }, target: { A: r(72) }, overrides, snapshot: { A: 72 }, seeded: true });
  assert.match(p.abort, /refusing to drop/);
});

test("prices within half a cent count as equal", () => {
  const p = planDerived({ base: { A: r(72) }, target: { A: r(72.004) }, snapshot: { A: 72 }, seeded: true });
  assert.deepEqual(p.upserts, []);
  assert.deepEqual(p.adopt, []);
});
