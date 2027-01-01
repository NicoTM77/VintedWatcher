# Vinted file import

Planned for milestone 4. Nothing of this exists in version 0.9.

Vinted lets users download data about their own account. VintedWatcher imports these files, so orders do not have to be typed in. The user downloads the files and uploads them. The app never connects to the account.

## Files

| File | Used for |
| --- | --- |
| Orders (HTML) | Purchases and sales with status, items, order value, accounts and times |
| Manually completed orders (HTML) | Additions to the orders |
| Income report for the year (PDF) | Confirmed income with transaction number, time and amount |
| Payouts (HTML) | Transfers to the bank account |
| Invoices (ZIP with PDFs) | Platform costs: buyer protection, fees, shipping, listing boosts |

The structure described here is preliminary. Milestone 0 checks it against original files, which are never added to the repository. Vinted can change the formats at any time, so an unknown format is rejected with a clear message and never imported in part.

## Flow

1. Upload one or more files. The app recognises the type.
2. All entries go to the review area described in [01-requirements.md](01-requirements.md#importing-existing-records). No report counts them yet.
3. The app links related entries and suggests a direction.
4. The user reviews groups of entries and confirms them.
5. Confirmed entries become purchases, sales, ledger entries and attachments.

Uploading a newer download later adds only new entries and shows status changes as suggestions. It never overwrites values that the user confirmed.

## Recognising entries again

| Entry | Key |
| --- | --- |
| Order | Order time to the second, order value and title. The export contains no order number |
| Income | Transaction number |
| Invoice | Invoice number |
| Payout | Creation time and amount |

## Purchase or sale

Many orders in the export name neither buyer nor seller. The app therefore uses several signs:

| Sign | Suggests |
| --- | --- |
| Own account is the buyer or seller | Purchase or sale, certain |
| Linked to a line in the income report | Sale |
| Linked to a buyer protection invoice | Purchase |
| Amount paid from the balance is filled in, even if it is zero | Purchase |
| That field is empty | Sale |
| Only a shipping invoice is linked | Nothing, because shipping can occur on both sides |

These rules are assumptions until they are confirmed with original files. If signs contradict each other, the order stays "unclear".

## Linking

| Link | Rule | Result |
| --- | --- | --- |
| Income to order | Same amount, and same minute as the last order update | Suggestion |
| Invoice to order | Same title, and invoice date between 1 day before and 45 days after the order | Suggestion |
| Several possible orders, or an order with several items | | User chooses |

- The income report is the evidence for the amount and date of a sale. The order supplies the items.
- Payouts are transfers of money that was already counted as income. They are never income.
- Cancelled orders create no income or expense. Refunds are recorded only when confirmed.
- Invoices that belong to no order, such as listing boosts, become general expenses. They can be split if they concern both private and business items.

## Private and business

The files do not contain this information, so the app never decides it. The user can set it for many orders at once, by account, period, search term or selection.

## First import from a workbook

Records prepared in a spreadsheet can be imported once at the start. The mapping supports separate columns for the original value, a suggestion and the confirmed value. Only confirmed values count as decided. Entries carry the same keys as above, so a later upload of Vinted files does not create them again.

## Limits and safety

- Upload limit 500 MB for a ZIP, with limits on the number and unpacked size of the files inside.
- Files are processed one at a time and as a stream. PDF text is extracted with Poppler in a separate short-lived process, so that memory is released afterwards.
- HTML is parsed as data and never displayed or executed.
- Invoice PDFs are kept as receipts. The other uploaded files are kept as evidence of the import.
