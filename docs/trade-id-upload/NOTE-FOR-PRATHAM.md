# Photo ID on the trade application form: ready for your OK

Built 30 Nov 2026. Nothing is live. Both storefronts and the Render app are unchanged.

## What applicants see

A fifth step, **Photo ID**, after the direct debit authority, on both sites and in each
site's own colours. They pick NZ driver licence, passport or other national ID card, then
upload the front (passport: photo page) and, if they like, the back. On a phone they can
take the photo straight away. A short note says why we ask and how we look after it.

Screenshots in this folder: `worthy-products-step5-desktop.jpg` (the Back box shows a
renamed program being turned away), `dutch-rusk-step5-passport-desktop.jpg`,
`worthy-products-step5-phone.jpg` (an 11 MB phone photo, sent as 689 KB).

## What accounts staff receive

The same team email as now, with one extra attachment, `Photo_ID_<company>.pdf`, and a
"Photo ID" line in the summary table. See `what-staff-receive-page1.png` and `-page2.png`.

That PDF is made fresh by our server: one plain picture per page with a caption. It is never
the file the applicant uploaded, so it holds no scripts, links, attachments, hidden data or
location details. It is safe to open like any other attachment.

The applicant's own copy does **not** include their ID (it just says "Received").
The dashboard tracker gets exactly what it gets today: no ID.

## What gets refused, with a friendly message on the form

- Anything that is not really a JPG, PNG or PDF, whatever it is called (e.g. a program renamed `.jpg`).
- Files over 8 MB (photos are shrunk on the phone first, so this is rare).
- PDFs with scripts, actions, attachments, forms, XFA or a password, and PDFs over two pages.
- Broken or oversized images.

## Decisions for you

1. **Required or optional?** Built as required on both sites. One setting each (`idRequired`).
2. **Should the applicant get their ID back in their copy?** Built as no, for privacy.
3. **Virus scanner:** not added. Staff only ever get redrawn pictures, so a scanner would add
   little. ClamAV needs about 1 GB of memory (our Render plan has 512 MB), and a scanning
   service costs money and sends the ID to another company.

## To release (after your OK)

1. Merge the app branch `claude/musing-hermann-4b97c4` into `main` (Render deploys it).
2. Then the themes, same day: Worthy Products branch `claude/trade-form-photo-id` into
   `launch/plus-ready`; Dutch Rusk branch `claude/trade-form-photo-id` into `main`.
   Server first, because the old server limits uploads to 1.8 MB.
3. One test application on each site with TEST in the name, after warning both teams.

## Draft message to accounts staff (not sent)

> Hi team, from [date] the online wholesale account form asks applicants for a photo ID
> (driver licence, passport or national ID card). It arrives in the usual application email
> as an extra PDF called "Photo_ID_...". Our website rebuilds every upload as a plain picture
> before it reaches you, so it is safe to open. Please treat it as personal information: keep
> it with the account paperwork and don't forward it. Any questions, ask Pratham.
