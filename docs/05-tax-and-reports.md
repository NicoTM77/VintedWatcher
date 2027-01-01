# Tax support and reports

The app supports both small businesses without VAT (*Kleinunternehmer*) and businesses that charge VAT, including the margin scheme for used goods.

Version 0.9 contains the recording of amounts, the kind of taxation of each sale, the [Eigenbeleg](#goods-received), the [figures of a year](#figures-of-a-year) and the export of the table. Ledger, VAT status and periods, turnover limits, [reports](#reports) and the year lock are planned for milestone 5.

This describes what the software records. It is not tax advice, and the app makes no claim of certified compliance. Statutes were read on 2027-01-01. A tax adviser should confirm the treatment before the first real filing.

## Rules that shape the software

| Rule | Consequence for the app |
| --- | --- |
| [§ 19 UStG](https://www.gesetze-im-internet.de/ustg_1980/__19.html): sales are VAT-exempt if turnover was at most €25,000 last year and is at most €100,000 this year | Turnover is calculated from payments received, with warnings at 80 % and 100 % of each limit |
| [§ 25a UStG](https://www.gesetze-im-internet.de/ustg_1980/__25a.html): used goods bought without VAT can be taxed on the margin only | Purchase price and supplier type per item, separate record of margins |
| [§ 11 EStG](https://www.gesetze-im-internet.de/estg/__11.html): income and expenses belong to the year they are received or paid | Payment dates, not sale dates, decide the tax year |
| [§ 143 AO](https://www.gesetze-im-internet.de/ao_1977/__143.html): goods bought for resale must be recorded separately | Goods received report with all required fields |
| [§ 146 AO](https://www.gesetze-im-internet.de/ao_1977/__146.html): the original content of a record must remain identifiable after changes | Change log, no deletion, year lock |
| [§ 146 (2), (2a) AO](https://www.gesetze-im-internet.de/ao_1977/__146.html): electronic records are kept in Germany or another EU member state; other countries need approval from the tax office | The server and the backup storage should be located in the EU |
| [§ 147 AO](https://www.gesetze-im-internet.de/ao_1977/__147.html): records are kept for 10 years, accounting receipts for 8, other documents for 6, counted from the end of the year | Everything is kept for at least 10 years. The app never deletes automatically |

Turnover limits are stored per year and can be edited, because the law changes. In the year a business starts, [€25,000 is the limit to watch](https://www.drweb.de/kleinunternehmergrenze-ueberschritten/), so the setup asks for the start date.

## Recording amounts

- Private items and sales are left out of every business figure. Whether an item is private depends on the facts, not on the setting in the app.
- Partial and full refunds reduce the year's income on the day they are paid. Compensation for lost parcels has its own category.
- Income and platform fees are recorded separately. If a platform deducts fees before paying out, the sale is recorded in full and the fee as an expense. Recording only the payout would understate turnover.
- Shipping and buyer protection that a Vinted buyer pays to Vinted are not recorded as the seller's income. This assumption needs confirmation.
- Purchases are recorded with the full amount paid. VAT shown on an invoice is recorded in addition. A *Kleinunternehmer* cannot reclaim it.
- Goods are an expense in the year they are paid for, even if they are sold later. Profit per item is therefore a separate business figure and will not match the yearly tax result.

## VAT

### Tax status over time

The VAT status is stored with a start date, because it can change at the start of a year or, if the €100,000 limit is exceeded, during a year. Each status has:

| Setting | Values |
| --- | --- |
| Status | Small business or regular VAT |
| Basis | Payments received ([§ 20 UStG](https://www.gesetze-im-internet.de/ustg_1980/__20.html), on application to the tax office) or agreed prices |
| Filing period | Month, quarter or year ([§ 18 UStG](https://www.gesetze-im-internet.de/ustg_1980/__18.html)) |
| Margin method | Per item or total per period |

The app suggests no status. The user enters what applies, if necessary after asking a tax adviser. Changing the status does not change periods that are already closed.

### Treatment of each sale

| Treatment | Condition | VAT |
| --- | --- | --- |
| Private | Private item | None, outside the business |
| Small business | Status is small business | None |
| Margin | Regular VAT, item bought from a supplier who owed no VAT or used the margin scheme | 19/119 of sale price minus purchase price |
| Standard | Regular VAT, item bought with VAT on the invoice, or margin scheme not chosen | 19/119 of the sale price |

Example: bought from a private person for €10, sold for €30. The margin is €20 and the VAT is €3.19.

- The app suggests the treatment from the supplier type recorded with the purchase: private, small business, margin scheme, VAT invoice or unknown.
- **Per item:** an item sold at a loss has a VAT amount of zero. The loss does not reduce the VAT on other items.
- **Total per period:** purchase and sale prices of the period are compared as totals. This is allowed only for items with a purchase price of up to €750.
- For the margin, only the price paid to the seller counts by default. Buyer protection and shipping paid to the platform are not included. This needs confirmation.
- Without a purchase price or supplier type, the margin cannot be calculated. Such sales are listed as incomplete, and the period cannot be closed until they are resolved.
- Items with the setting "Kein Einkauf vorhanden" have no purchase price. No margin is suggested for them, and the treatment has to be chosen by hand.
- Items moved from private property into the business are marked, because the margin scheme may not apply to them.
- Reduced VAT rates are possible per item. 19 % is the default.

### VAT on expenses

- Net, VAT and gross amounts and the rate are stored for each invoice.
- Only German VAT confirmed by the user counts as deductible. Foreign VAT is recorded but not deducted.
- Services from companies in other EU countries can be marked as reverse charge (§ 13b UStG).

### Closing a period

The VAT summary for a period can be closed after filing. Closing stores the calculated figures and protects the records behind them. A later refund is counted in the period in which it is paid.

## Goods received

§ 143 AO requires the date, the supplier's name and address, a description, the price and a reference to the receipt. Vinted links do not contain a name or address. The app marks such purchases as incomplete and lists them on the dashboard, but lets the user save them.

For purchases without a receipt, for example at a flea market, the app creates a self-issued receipt (*Eigenbeleg*) as a PDF with number, date, supplier, description, amount and reason. It is stored like any other receipt. The line for the signature stays empty, so the document can be printed and signed.

## Figures of a year

An overview for the user, not a tax return. Only business items count. Purchases belong to the month of the purchase, sales to the month of the sale. Cancelled and returned purchases and sales are left out.

| Figure | Calculation per item |
| --- | --- |
| Costs | Share of everything paid, minus refunds |
| Proceeds | Share of price and shipping charged, minus refunds |
| VAT, `small_business` | 0 |
| VAT, `standard` | Contained in the proceeds at 19 % |
| VAT, `margin` | Contained at 19 % in proceeds minus what the seller got, at least 0. Only if the seller is private, a small business or uses the margin scheme |
| Result | Proceeds minus costs minus VAT, plus deductible VAT except for `small_business` |

An item is open if its VAT or result cannot be calculated. It then counts in the proceeds, but not in the result. Selling fees and general expenses follow in milestone 5.

## Reports

Planned for milestone 5.

| Report | Content |
| --- | --- |
| Income and expenses | Totals by category for the year, as preparation for the EÜR |
| Ledger | Every payment with date, category, amount and receipt reference |
| Goods received | The fields required by § 143 AO |
| VAT summary | Per filing period: standard sales, margin sales, reverse charge, deductible VAT, amount due |
| Margin record | Sale price, purchase price and taxable margin per item, as § 25a (6) UStG requires |
| Turnover limit | Current and previous year compared with the limits |
| Platform totals | Number of sales and amount per selling account, split into business and private, to compare with platform statements |
| Profit per item | Sale price minus item cost and direct costs |
| Stock | Unsold items and their cost on a chosen date |
| Missing data | Purchases without receipt or supplier, sales without payment |

Platforms report sellers to the tax authorities from [30 sales or more than €2,000 a year](https://www.vinted.co.uk/help/1149-dac-7-reporting). The platform totals report helps to explain differences from those figures.

## Exports

- The table can be exported as it is, as Excel, CSV or PDF. The file contains every item that matches the search and filters, always with German names. It is not a tax report. Excel gets real dates and amounts, the PDF is made for A4 in landscape.
- Texts from strangers, such as names of sellers, can never act as a formula in Excel.

Planned for milestone 5:

- CSV for every report, in UTF-8 with semicolons and decimal commas so that German Excel opens it correctly.
- A yearly ZIP archive with all reports, all receipts, the change log and a file list with checksums.
- After filing, the year is locked.

The reports show clear totals for people who fill in the forms themselves. The ZIP archive is the package for a tax adviser. Both are part of version 1.0.0.
