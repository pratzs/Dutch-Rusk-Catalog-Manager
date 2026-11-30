# Shopify platform deadlines for this app

Last reviewed 16 Nov 2026 against the Shopify developer changelog (entries from
25 Sept 2026; earlier ones were not readable that day).

## Where things stand

| Item | State on 16 Nov 2026 | Next date |
| --- | --- | --- |
| Admin API version, main client (`app/shopify.server.js`) | **2026-04** since 16 Nov 2026 | retires 16 Apr 2027 |
| Admin API version, raw fetches and scripts | 2026-04 and 2026-07 | 16 Apr 2027 / 16 Jul 2027 |
| Webhooks (`shopify.app.toml`) | 2026-04 | 16 Apr 2027 |
| Pricing Functions (`extensions/*/shopify.extension.toml`) | 2026-04 | 16 Apr 2027 |
| `checkout-price-display` extension | api_version 2026-01, rewritten in Preact, live as version 296 on 1 Dec 2026 | 16 Jan 2027 |
| Expiring offline access tokens | on | done (deadline was 1 Jan 2027) |
| IP allowlist | **not checked**, see below | 20 Nov 2026 / 1 Jan 2027 / 1 Apr 2027 |
| `b2b-custom-prices` uses the deprecated Product Discount API | works | no removal date published |

## Admin API version

Until 16 Nov 2026 the main client pinned `ApiVersion.October25` (2025-10).
Shopify retired that on 16 Oct 2026 and had been answering as 2026-01 ever
since, without any error. It is now `ApiVersion.April26`.

**Before changing it again, run the validator.** It checks every Admin GraphQL
document in `app/` against the live schema of the versions you name:

```
node scripts/validate-admin-graphql.mjs 2026-04 2026-10
```

On 16 Nov 2026: 2026-04 gave 105 valid, 0 invalid (6 more build their text at
run time and cannot be parsed; they use long-standing fields).

**2026-10 is NOT a drop-in.** It rejects `collectionCreate(input:)` and
`collectionUpdate(input:)`, used in `app/routes/app.bogo.jsx` (three places) and
`app/lib/brand-order.server.js`. Those need rewriting first. The installed
`@shopify/shopify-api` (12.3.0) also has no constant newer than `April26`, so
the package needs upgrading for 2026-10.

**Found by the validator and fixed the same day:** `cartTransformCreate` no
longer takes `functionId` in any version still served. The pricing monitor's
repair of a missing cart transform (`app/lib/pricing-health.server.js`) and the
Activate Transformer page both used it, so the repair would have failed on the
day it was needed. Both now pass `functionHandle: "b2b-price-transformer"`.

Deprecated but still working fields in use (no date yet): `Customer.email`,
`Customer.phone`, `Customer.emailMarketingConsent`, `collectionByHandle`,
`ProductVariant.image`, `Product.featuredImage`, `collectionAddProducts`,
`collectionRemoveProducts`.

## Checkout price display extension

`shopify app deploy` refuses any app version in which an extension declares a
retired API version, and one app version carries every extension. On 9 Oct and
16 Nov 2026 only the toml was bumped (2025-07 to 2025-10 to 2026-01) so deploys
would go through, but the code stayed on the 2025.7 React library. Shopify
stopped supporting React after 2025-07, so from then on the extension often
failed to load, and Shopify flagged it in the admin ("Checkout extension isn't
working", 25 Nov 2026). Prices were never affected, only the savings lines.

**30 Nov 2026:** rewritten for 2026-01 with Preact and Polaris web components
(`s-stack`, `s-text type="redundant"` for the struck-through retail price).
The savings logic lives in `src/savings.js`, shared by both targets. The
per-line target now matches the `standard_retail_price` metafield to that
line's own variant; the old code took the first one it found. Bundle went from
120 KB to 23 KB.

**Released 1 Dec 2026 as dutch-rusk-catalog-manager-296** (rollback: 295).
Checked in a live checkout as the Worthy Oceania staff buyer with 3 lines:
every line showed the struck-through retail price, the B2B price and its
"Total B2B Savings", and the three added up to Shopify's own TOTAL SAVINGS
($223.98). The extension's own "Total savings" row
(`purchase.checkout.reductions.render-after`) did not appear in that Net Terms
checkout, which has no discount-code box for it to sit under.

Deploy note: a Claude worktree under `.claude/worktrees/` holds a second
`shopify.web.toml`, and the CLI refuses to deploy while it is there. Deploy
from a clean `git worktree add` outside the project folder (copy `.shopify/`
in, `npm ci`), then remove it.

Next deadline: from 2027-01 the metafield declarations also need `owner_type`.

## IP allowlist

Shopify's rule (developer docs, read 16 Nov 2026):

- Public apps: required. 20 Nov 2026 delisted and no new installs; 15 Jan 2027
  merchants see a warning; **1 Apr 2027 Admin API requests are rejected.**
- Custom apps installed on a store outside the app's organisation: required to
  install from 20 Nov 2026, and for existing installs from 1 Jan 2027.
- Apps only on stores in their own organisation: recommended, not required.

An existing install keeps working past 20 Nov 2026 in every case, so orders are
not at risk on that date.

**Not checked:** whether this app has an allowlist, or which of the three cases
it is. The app sits in the Dev Dashboard organisation "Tripster Developers"
(org 128964217); the browser login available on 16 Nov was a different
organisation and got 403. Someone with that login needs to open the app's
settings there.

**Before switching an allowlist on,** list every place that calls the Admin API
with this app's token, because anything not listed gets a 403:

- the Render service (its outbound IP ranges, from the Render dashboard)
- this office PC: `scripts/*.mjs`, the deal-sheet scripts and ad-hoc checks all
  use the app's stored token directly
- any scheduled job that runs somewhere else

Turning it on with only Render listed would break the local scripts, including
the month-end deal sheet run.
