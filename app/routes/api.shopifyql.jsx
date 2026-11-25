// app/routes/api.shopifyql.jsx
//
// Read-only ShopifyQL for the Worthy Digital Dashboard (Social and Web page).
// The dashboard cannot hold a Dutch Rusk token itself: this app's offline token
// expires and is refreshed here, so the dashboard asks this route instead.
//
//   POST /api/shopifyql   header x-reports-key: <REPORTS_API_KEY>
//   body {"q": "FROM sessions SHOW sessions SINCE ... UNTIL ..."}
//   -> {"rows": [...]} or {"error": "..."}
//
// Only ShopifyQL is run (shopifyqlQuery, needs the read_reports scope); nothing
// else in the store can be read or changed through this route.

import { unauthenticated } from "../shopify.server";

const SHOP = "dutchrusk.myshopify.com";
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export async function loader() {
  return json({ error: "use POST" }, 405);
}

export async function action({ request }) {
  const expected = process.env.REPORTS_API_KEY || "";
  const provided = request.headers.get("x-reports-key") || "";
  if (!expected || provided !== expected) return json({ error: "unauthorized" }, 401);

  let q = "";
  try { q = String((await request.json())?.q || ""); } catch { /* bad body */ }
  if (!q || q.length > 2000 || !/^\s*FROM\s/i.test(q)) return json({ error: "bad query" }, 400);

  try {
    const { admin } = await unauthenticated.admin(SHOP);
    const res = await admin.graphql(
      `query($q: String!) { shopifyqlQuery(query: $q) { tableData { rows } parseErrors } }`,
      { variables: { q } },
    );
    const j = await res.json();
    if (j.errors?.length) return json({ error: j.errors.map((e) => e.message).join("; ") }, 502);
    const s = j.data?.shopifyqlQuery;
    if (s?.parseErrors?.length) return json({ error: s.parseErrors.join("; ") }, 400);
    return json({ rows: s?.tableData?.rows || [] });
  } catch (err) {
    const msg = String(err?.message ?? err);
    return json({ error: msg }, /access|scope|denied/i.test(msg) ? 403 : 500);
  }
}
