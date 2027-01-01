# Requirements

## Scope of version 1

Version 0.9 does not contain the yearly tax reports (6), the imports (7) and the VAT calculation beyond the [figures of a year](05-tax-and-reports.md#figures-of-a-year) (8).

1. Record purchases from Vinted, eBay and other sources such as flea markets, classifieds and local pickup.
2. Record items offered and sold on Vinted. eBay and other platforms can be selected for sales as well.
3. Keep private items apart from business items.
4. Fill in fields from a pasted or shared Vinted or eBay link.
5. Attach photos and PDFs: receipts, screenshots, shipping labels, invoices, item photos.
6. Record money in and out, and produce yearly tax reports and exports.
7. Import files downloaded from Vinted and existing spreadsheets.
8. Support small businesses without VAT and businesses with VAT, including the margin scheme.
9. Work well on iPhone, iPad and a desktop browser. Android is supported as well.

The app is standalone. It never logs in to a Vinted or eBay account and fetches no account data. Files that the user downloads from Vinted can be uploaded, see [07-vinted-file-import.md](07-vinted-file-import.md).

## Workflows

### Buying

1. Paste a link, or enter the purchase by hand. Sharing a link into the app is planned for milestone 3.
2. Check the imported fields and enter what a link cannot know: price actually paid, shipping, buyer protection fee, seller name and address.
3. Add proof: a screenshot, PDF, or photo of a paper receipt. If there is none, the app creates a [self-issued receipt](05-tax-and-reports.md#goods-received).
4. Mark the goods as received when they arrive.

The form is made for a single item, which is the usual case. A "Bundle" switch adds more items to the same purchase. The cost is then split across them, equally by default, and the split can be edited.

Purchase statuses: `ordered`, `shipped` (on its way), `received`, `cancelled`, `returned`. Local purchases start at `received`.

### Selling

```mermaid
stateDiagram-v2
    [*] --> draft
    [*] --> offered
    draft --> offered
    draft --> withdrawn
    offered --> send_pending: sold
    send_pending --> sent: shipped
    sent --> received: buyer has it
    received --> completed: money credited
    offered --> withdrawn
    send_pending --> cancelled
    sent --> returned
    sent --> lost
    received --> returned
    completed --> [*]
```

| Status | Meaning | Asked for at this step |
| --- | --- | --- |
| `draft` | Still to be offered. Only a reminder, shown as "Einzustellen" | Nothing |
| `offered` | Listed on the platform | Listing link, asking price |
| `send_pending` | Sold, parcel not sent yet | Sale price, date, shipping label |
| `sent` | Parcel handed over | Date; optionally carrier, parcel number and a photo of the drop-off receipt |
| `received` | Buyer has the parcel | Date |
| `completed` | Money is in the platform balance. The sale is finished | Date and amount credited |
| `withdrawn`, `cancelled`, `returned` | Ended without a completed sale | Date, refund if any |
| `lost` | Parcel lost or damaged beyond use | Date, compensation if any |

- `completed` stores the day and the amount credited. From milestone 5 on, this creates the income in the ledger, and its date decides the tax year.
- A partial refund is not a status. It is recorded on the sale as an amount and date, and the buyer keeps the item.
- Statuses can be corrected backwards. Dates and amounts of later steps are then cleared. Every change is logged.
- A sale that is recorded afterwards can start at any step. Dates of skipped steps may stay empty.
- After a withdrawal, cancellation or return, the item is back in stock and can be offered again as a new sale.
- A sale contains one item by default. More can be added when one buyer takes several in one parcel.
- Several sales can be selected and moved to the next status together.

### Connecting purchases and sales

- Items, purchases and sales show buying price, selling price and the difference in one line, as preparation for the margin scheme. The buying price is what the seller got, without shipping and fees. What is left after those is shown separately.
- A checkbox on a new purchase creates a `draft` sale for each of its items. The draft disappears if the purchase is cancelled or the item is linked to another sale.
- A sale can name an item that was never recorded. If it is a business item, the app reports "Einkauf fehlt" until the purchase is linked. Linking works from the sale and from the bought item.
- For things that were never bought, such as a gift or private property, the user sets "Kein Einkauf vorhanden" with a reason. The app then stops asking. The setting can be changed again.

### Shipping

The app shows the state of each parcel and stores its documents. It offers no packing help.

- A label can be a PDF, an image or a QR code. It is stored with the sale and opens in full size.
- Carriers to choose from: DHL, Hermes, DPD, InPost, GLS, UPS, other. The parcel number is typed or pasted in.
- Vinted labels are paid by the buyer, so no shipping cost is asked for. A cost paid by the seller can still be added as an expense.
- Packaging material is recorded as a general expense when it is bought.

### Other expenses

- Everything the business pays for besides goods: crafting and repair material, packaging, postage, tools, office supplies, fees, travel, other.
- An expense has a description, a category, the day of the payment and the amount including VAT. Shop, invoice number, payment method, deductible VAT and notes are optional.
- Receipts are stored with it. The list shows which ones are missing, and the sum for a year and category.
- A wrong expense is cancelled with a reason. It stays visible and no longer counts.
- The dashboard does not show expenses. The reports use them from milestone 5 on.

### Private and business items

- Every item is either business or private. New items are business by default, and one tap changes that while adding.
- The choice must describe what the item really is. Changing it later needs a reason and is logged. An item in an active sale changes together with that sale.
- A private item without a purchase needs a value when it moves into the business. The app then creates a purchase with the source `private_stock`.
- Private items and sales are visible in lists and in the platform totals. They are left out of all business figures.
- One sale cannot mix private and business items. A mixed parcel is recorded as two sales.
- Each sale belongs to a selling account. Several accounts can be created, and each has its own default for private or business.

### Importing existing records

Planned for milestone 4.

The import must handle workbooks with several linked sheets, for example orders, their items, platform invoices, income and payouts, with a large number of rows.

1. The user uploads an XLSX or CSV file, selects the sheets and assigns their columns to fields. The assignment can be saved and reused.
2. All rows go to a review area first. They do not count in any report until they are confirmed.
3. Rows are reviewed in groups: filter, select many, then set purchase or sale, private or business, or "do not record".
4. Missing values stay visibly open. An order whose direction is unknown stays "unclear" until the user decides. Matches suggested by the source file are shown as suggestions, not facts.
5. Checks warn about double counting. A sale, its line in an income report and its payout are one income, not three.
6. Importing the same file again does not create duplicates. Imported records are marked in the change log.

Real files never belong in the repository. Tests use invented data.

## Screens

| Screen | Purpose |
| --- | --- |
| Dashboard | What is left to do, such as parcels to send and missing receipts, the stock, and the figures of a year, see below. Notices appear only if something is wrong with logins or backups |
| Add | Forms for purchases, sales, items and expenses. Purchases also by link. Photos from the camera or as a file |
| Items | Stock list with search and filters |
| Purchases, Sales | Lists by status, detail page with files and history |
| Table | One row per item with everything about its purchase and sale, see below. Can be exported |
| Expenses | Other expenses with receipts, by year and category |
| Settings | Backups with download and restore, installation as an app, selling accounts, login methods, sessions, login history, language |
| Import | Planned: upload, review and confirm files |
| Ledger | Planned: all money movements, including the other expenses |
| Reports | Planned: year selection, reports, downloads, VAT status, turnover limits, year lock |

The table has these columns, in this order:

- Item number, which identifies the row and stays visible while scrolling.
- Purchase: date, arrival, origin, name, address and account name of the seller, kind of seller, item description, order or transaction number, receipts, payment method, price of the goods, shipping, buyer protection. Amounts of a bundle are the share of the item.
- Sale: date, receipts, sale price. Only the current sale is shown. After a return the cells are empty until the item is sold again.
- Statuses and notes such as "Beleg fehlt".

Receipts open in a new tab. Files marked as wrong are left out.

The dashboard shows the figures of a chosen year, in total and per month: purchases, proceeds, number of sold items, VAT, result, deductible VAT and the number of open items. [05-tax-and-reports.md](05-tax-and-reports.md#figures-of-a-year) explains the calculation.

### Forms that open along the way

- **Flea market:** "Keine Angabe" is entered as name and address of the seller if both are empty.
- **Arrival of a purchase:** asks for the date and the seller. What is known is filled in.
- **Eigenbeleg:** opens when this kind of file is chosen. It is filled in from the purchase. Details of the seller that are added there are saved in the purchase too. Name and address of the business are remembered.
- **Listing title:** a sale can have its own title. Without one it shows the name of the item.

## Interface rules

- Lists, filters and bulk actions stay fast and usable with a large number of orders.
- Designed for 360 px width first, with bottom navigation on phones and a sidebar on desktop.
- The most common action on a sale, moving to the next status, takes one tap from the list.
- The camera opens directly from the upload button on phones.
- German and English interface, German by default. Tax terms stay in German in both.
- Light and dark mode. Target for accessibility: WCAG 2.2 AA.

## Not in version 1

- Several users or separate accounts.
- Submitting data to ELSTER. The app prepares the figures, and the user files them.
- Any connection to a Vinted or eBay account, and automatic status updates.
- Packing lists, batch label printing and storage places.
- Text recognition on receipts.
- Writing customer invoices. This is the first candidate for a later version.
