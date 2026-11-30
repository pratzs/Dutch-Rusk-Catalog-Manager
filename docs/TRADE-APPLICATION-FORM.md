# Online wholesale account application form

Live since Tue 10 Nov 2026 on both storefronts. It replaces "download two PDFs,
fill them in by hand and email them back".

| Site | Page | Applications go to |
| --- | --- | --- |
| Worthy Products | https://worthyproducts.nz/pages/wholesale-inquiries | accounts@worthyproducts.nz |
| Dutch Rusk | https://b2b.dutchrusk.co.nz/pages/wholesale-account | admin@dutchrusk.co.nz |

On Dutch Rusk the old `/pages/wholesale-inquiries` page sends visitors to the
page above (a redirect in `layout/theme.liquid`).

## What the customer does

Five steps: business details, contacts and references, terms (Worthy Products)
or guarantee (Dutch Rusk), the direct debit authority, then photo ID. They sign on screen
with a finger or mouse. The two PDF downloads stay under the form for anyone who
prefers paper.

## What the team receives

One email with a summary table and two PDFs attached: the team's own
application form and direct debit authority, filled in and signed, so they look
the same as the paper forms. The customer gets a copy. Replying to the team
email goes to the customer.

Nothing is stored. Bank details exist only in the emailed PDF.

## Photo ID (step 5, built 30 Nov 2026, not live until approved)

The applicant chooses NZ driver licence, passport or other national identity card
and uploads the front (passport: photo page) and, optionally, the back.
JPG, PNG or PDF, up to 8 MB a file. Photos are shrunk in the browser first, so a
typical phone photo sends at well under 1 MB.

On the server (`app/lib/trade-id.server.js`) nothing the applicant uploaded is passed on:

1. The file type is decided by its first bytes, never its name or the browser's claim.
   Anything that is not JPEG, PNG or PDF is refused (programs, SVG, HTML, ZIP, GIF, HEIC...).
2. Photos are decoded and re-encoded as a fresh JPEG: no EXIF, GPS, comments or
   anything hidden after the picture. Only the JPEG and PNG decoders may run.
   Images over 40 megapixels (decompression bombs) are refused before decoding.
3. PDFs with JavaScript, launch or open actions, attachments, forms, XFA or
   encryption are refused. Plain PDFs of one or two pages are drawn to pictures
   with pdf.js (which never runs a PDF's scripts) and the original is dropped.
4. The pictures go into a brand-new PDF, one per page with a caption, attached to
   the **team email only** as `Photo_ID_<company>.pdf`.

Not stored, not logged (only a short refusal reason such as `pdf_token_javascript`),
not in the applicant's copy, never sent to the dashboard tracker. Like the bank
details, the email itself passes through Brevo and sits in the team inbox.

Switch: `idRequired` per brand in `BRANDS`. A page loaded before the release
(sends no `idDocument` at all) is still accepted, so nobody is caught mid-form.

Tests: `npm run test:trade-id` (good files flattened; hostile PDF, renamed program,
image bomb, password PDF, polyglot JPEG and over-size files refused).
The theme step is added by `scripts/trade-form-add-id-step.py` (run on both sections).

No virus scanner: every byte staff receive is newly drawn pixels, so a scan of the
original would add little. ClamAV needs about 1 GB of memory for its signatures and
the Render Starter instance has 512 MB; a scanning API would be a paid service and
would send the ID to another company.

## Rules

- Registration number is mandatory. GST number is optional.
- The first two trade references are mandatory (name and contact number).
- Worthy Products: the guarantee is mandatory when the company type is Company,
  optional otherwise. Dutch Rusk: one signature covers the application and the
  personal guarantee, as on its paper form, so it is always required.
- The signed date is the day of submission (New Zealand time).
- Five applications per hour from one internet connection, to slow down spam.
- Address fields look up New Zealand addresses from Google.

## Where the code is

| Piece | Location |
| --- | --- |
| Endpoint `POST /api/trade-application` | `app/routes/api.trade-application.jsx` (this repo, runs on Render) |
| Validation, PDF filling, brand settings | `app/lib/trade-forms.server.js` |
| Photo ID checks and redrawing | `app/lib/trade-id.server.js` (tests `app/lib/trade-id.test.mjs`) |
| The blank PDFs that get filled | `app/assets/trade-forms/` (`wp-*.pdf`, `dr-*.pdf`) |
| Worthy Products form | theme `sections/trade-application.liquid`, template `page.trade-application.json` (store vjtrading) |
| Dutch Rusk form | theme repo `Worthy-Technology/WorthyProductsSouthWebsite`: `sections/dr-trade-application.liquid`, `sections/wholesale-account-help.liquid`, `templates/page.wholesale-account.json` |

The brand is decided by the website the request comes from (`origins` in
`BRANDS`), never by anything in the request.

Emails go through Brevo. Worthy Products sends from `no-reply@worthy.nz`
because `worthyproducts.nz` is not set up as a sending domain in Brevo. Dutch
Rusk sends from `no-reply@dutchrusk.co.nz`.

## How to change things

- **Team email address:** `teamEmail` in `BRANDS` in `app/lib/trade-forms.server.js`. Also the
  `team_email` setting in the page template, which is the address shown beside the PDF buttons.
- **A PDF form is reissued:** replace the file in `app/assets/trade-forms/` with the same name.
  If the layout moved, the positions in `fillWorthyCredit`, `fillDutchRuskCredit` or `fillDd`
  need re-measuring (they are points from the top-left of the page). Also update the download
  links in the page template.
- **Which fields are mandatory:** change it in two places, the server rules
  (`validateApplication` / `validateDutchRusk`) and the form's own `check()` in the theme section.
  The server is the one that counts; the form check is there so people see the message early.
- **Google address lookup:** key `google_maps_key` in the page template. The key lives in Google
  Cloud project `worthy-properties-509000` and only works from worthyproducts.nz and
  dutchrusk.co.nz addresses. Leave the setting blank to switch the lookup off.

## Testing without emailing the team

The live forms always email the real team inbox. To see the emails yourself,
run the same code locally with the team address overridden (see the git history
for `.scratch_tradeform_send_both.mjs`, used on 10 Nov), or submit the live form
with TEST in the company name and warn the team first.

## Not done yet (as at 10 Nov 2026)

- A real application approved end to end by each accounts team.
- A finger-drawn signature on a real phone.
- A spending alert on the Google Cloud project.
- Dutch Rusk's homepage and FAQ still link straight to the PDFs.
