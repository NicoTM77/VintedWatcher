# VintedWatcher technical specification

Status: version 0.9.0, 2027-01-01. The documents describe version 1.0.0. Parts that do not exist yet are marked as planned, and the [milestones](#milestones) show what is done.

VintedWatcher is a self-hosted web app for a reseller. It records what was bought, what was sold, and the receipts and shipping labels that belong to each transaction, so that the yearly tax figures can be produced from complete records.

## Documents

| Document | Content |
| --- | --- |
| [01-requirements.md](01-requirements.md) | Scope, workflows, statuses, what is left out |
| [02-architecture.md](02-architecture.md) | Stack, file storage, RAM budget, security, backup |
| [03-data-model.md](03-data-model.md) | Tables, relations, rules |
| [04-link-import.md](04-link-import.md) | Reading Vinted and eBay links |
| [05-tax-and-reports.md](05-tax-and-reports.md) | German tax rules the app supports, reports, exports |
| [06-delivery.md](06-delivery.md) | Branches, CI, Docker images, releases, deployment |
| [07-vinted-file-import.md](07-vinted-file-import.md) | Importing files downloaded from Vinted. Planned |

## Decisions

| Topic | Decision | Reason |
| --- | --- | --- |
| Target user | Resellers in Germany, with or without VAT. One user per installation | Project requirement |
| VAT | Small business rule, standard VAT and margin scheme in version 1 | Affects the data model, costly to add later |
| Vinted files | Import of files the user downloads from Vinted | Avoids typing in every order |
| Accounts | Standalone, no connection to Vinted or eBay accounts | Project requirement |
| Private items | Recorded and marked, outside business figures | Sellers may use one account for both |
| End of a sale | Money is in the platform balance | Gives the booking date |
| Language | TypeScript for frontend and backend | Project requirement |
| Frontend | React, Vite, Tailwind CSS, installable as a PWA | Responsive, static files, no server rendering in RAM |
| Backend | Node.js 26 LTS with Fastify | Small, schema validation built in |
| Database | PostgreSQL 18 | Constraints and triggers protect tax records; can be tuned for low memory |
| Photos and PDFs | Files on disk, metadata in the database | Keeps database memory and backups small |
| Vinted links | One request to the page when the user submits a link | The page contains structured item data |
| eBay links | Official Browse API only | eBay forbids automated page access |
| Operation | Runs locally or on a hosted server behind a reverse proxy | Project requirement |
| Login | Passkeys or password plus authenticator code; optional only for testing | The login page may be public |
| Backup | Nightly to a local directory; network storage is mounted by the administrator | Project requirement |
| Release | Merging into `main` publishes the version and `latest` | Project requirement |
| Images | `ghcr.io/nicotm77/vintedwatcher` for AMD64 and ARM64 | Required |

## Open questions

Technical, still to be tested:

1. Does Vinted answer requests from a hosted server? From a home connection it does. If not, Vinted items are entered by hand there.
2. Do the terms of use of Vinted allow reading a public item page when the user asks for it? They have not been read yet, see [04-link-import.md](04-link-import.md#vinted).
3. Does the eBay import work with real keys, does the API return ended listings, and does it need separate approval for production use?
4. Do photos from a real iPhone arrive as JPEG, and do installation and downloads work on real iPhones and Android phones?
5. What do the original Vinted files look like, and do the rules for telling purchases from sales hold?

To be confirmed with a tax adviser, because the answers change the figures:

1. On which day does a Vinted sale count as received: when the amount is credited to the Vinted balance, or when it reaches the bank account? The app stores both dates and uses the balance date by default.
2. How should goods be valued that move from private property into the business?
3. Is compensation for a lost parcel part of turnover for the § 19 UStG limits?
4. How should a private seller be recorded when Vinted does not reveal their address, and is "Keine Angabe" enough for a flea market? See [05-tax-and-reports.md](05-tax-and-reports.md#goods-received).
5. Does the margin scheme apply to items moved from private property into the business?
6. Do buyer protection and shipping belong to the purchase price when the margin is calculated? The app counts only what the seller got, including shipping paid to the seller, and shows separately what is left after all costs.
7. How are gifts treated that are sold by the business and have no purchase price?
8. Which platform invoices allow a VAT deduction, and when does reverse charge apply?

## Milestones

| No. | Result | State |
| --- | --- | --- |
| 0 | Tests with links and original Vinted files that answer the technical questions above | Links tested from a home connection, files open |
| 1 | Repository skeleton, CI, `:dev` image for both platforms, login with second factor and login history | Done |
| 2 | Purchases, items, sales, statuses, private marking, file upload | Done |
| 2.1 | Buying and selling price side by side, reminders to offer an item, linking purchases and sales by hand | Done |
| 2.2 | Table with all purchase and sale details per item, payment method, Eigenbeleg as a kind of file | Done |
| 2.3 | Figures of a year per month, form for an Eigenbeleg as PDF, details of the seller on arrival, own title for a listing | Done |
| 2.4 | Purchases by link from Vinted and eBay, details of a sale from the own listing | Done |
| 2.5 | Other expenses with receipts, export of the table as Excel, CSV and PDF, installation on the home screen | Done |
| 2.6 | Nightly backup, download and restore in the app | Done |
| 2.7 | Security review, release 0.9.0 | Done |
| 3 | Sharing a listing from the iPhone directly into the app | Planned |
| 4 | Import of Vinted files and workbooks with bulk review | Planned |
| 5 | Ledger, VAT and margin scheme, reports, exports, year lock | Planned |
| 6 | Restore test with real data, memory measurement, release 1.0.0 | Planned |
