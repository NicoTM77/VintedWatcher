# Data model

`ledger_entry`, `import_batch`, `import_row`, `payout`, `vat_status`, `vat_period` and `tax_year` are planned for milestones 4 and 5. Everything else exists.

## Relations

```mermaid
erDiagram
    PURCHASE |o--o{ ITEM : contains
    SALES_ACCOUNT ||--o{ SALE : "sold through"
    SALE ||--o{ SALE_ITEM : contains
    ITEM ||--o{ SALE_ITEM : "offered in"
    PURCHASE ||--o{ LEDGER_ENTRY : "paid by"
    SALE ||--o{ LEDGER_ENTRY : "paid by"
    PURCHASE ||--o{ ATTACHMENT : has
    SALE ||--o{ ATTACHMENT : has
    ITEM ||--o{ ATTACHMENT : has
    EXPENSE ||--o{ ATTACHMENT : has
    EXPENSE ||--o| LEDGER_ENTRY : "paid by"
```

## Tables

### purchase

| Field | Note |
| --- | --- |
| `source` | `vinted`, `ebay`, `classifieds`, `local`, `private_stock`, `other` |
| `source_url`, `external_id` | Link and platform item number |
| `status` | See [01-requirements.md](01-requirements.md#buying) |
| `ordered_on`, `received_on` | Dates |
| `supplier_vat_type` | `private`, `small_business`, `margin_scheme`, `vat_invoice`, `unknown` |
| `supplier_name`, `supplier_address`, `supplier_username` | Name and address are needed for the goods received record |
| `place` | Name or place of the flea market |
| `seller_shipping_cents`, `other_cents` | Shipping paid to the seller, which belongs to the buying price, and further costs |
| `input_vat_cents` | VAT of the purchase that may be deducted, entered by the user |
| `goods_cents`, `shipping_cents`, `fee_cents` | Shipping paid to the platform or a carrier. Fee is buyer protection, for example. An empty `goods_cents` means the price is not known yet |
| `payment_method` | `balance` (money on the platform), `paypal`, `card`, `mobile_pay`, `klarna`, `bank_transfer`, `cash`, `other`. Empty if unknown |
| `refund_cents`, `refund_on`, `ended_on` | Money returned by the seller, and the day of a cancellation or return |
| `original_currency`, `original_amount_cents` | Only for purchases not made in euros |
| `notes` | Free text |

### item

| Field | Note |
| --- | --- |
| `number` | Readable stock number such as `2027-0042` |
| `scope` | `business` or `private` |
| `purchase_id` | Origin of the item. A business item without it is reported as incomplete |
| `no_purchase` | `own`, `gift`, `other`: the item was never bought. Only without `purchase_id` |
| `title`, `description`, `brand`, `category`, `size`, `color`, `condition` | Filled from the link where possible |
| `cost_cents` | Share of the purchase total |

Whether an item is in stock, offered or sold is derived from its purchase and sales. It is not stored twice.

The view `item_trade` gives the buying price and the proceeds of each item. Shares of bundles add up exactly. Refunds are subtracted, and a lost parcel counts with its compensation. It also gives all costs of the item and its deductible VAT.

### sales_account

| Field | Note |
| --- | --- |
| `platform`, `name` | For example Vinted and a display name. No login data |
| `default_scope` | `business` or `private` |
| `default_vat_type` | Suggested for new sales |
| `is_active` | Old accounts stay for past sales |

### sale and sale_item

| Field | Note |
| --- | --- |
| `sales_account_id`, `listing_url`, `external_id` | Where it is offered |
| `scope` | Same as all of its items |
| `listing_title` | Own title of the listing. Empty: the name of the item is shown |
| `vat_type` | `small_business`, `standard` (19 %), `margin`. Empty: still open |
| `status` | See [01-requirements.md](01-requirements.md#selling) |
| `offered_on`, `sold_on`, `sent_on`, `received_on`, `completed_on`, `ended_on` | Dates |
| `asking_cents`, `price_cents`, `shipping_charged_cents` | Shipping only if the buyer pays it to the seller |
| `credited_cents`, `refund_cents`, `refund_on`, `compensation_cents` | Amounts asked for along the way. Milestone 5 creates the ledger entries from them |
| `buyer_name`, `buyer_address`, `buyer_username` | Optional |
| `carrier`, `tracking_number`, `notes` | Optional |

`sale_item` links a sale to its items and stores each item's share of the price. Milestone 5 adds other VAT rates. Calculated VAT amounts are stored when the period is closed.

### expense

What the business pays for besides goods. From milestone 5 on, each valid expense has a ledger entry.

| Field | Note |
| --- | --- |
| `description`, `category` | Category: `material`, `packaging`, `postage`, `tools`, `office`, `fees`, `travel`, `other` |
| `paid_on` | Day of the payment. Decides the tax year |
| `amount_cents`, `input_vat_cents` | Amount including VAT, and the part of the VAT that may be deducted |
| `supplier_name`, `external_id`, `payment_method`, `notes` | Optional |
| `cancel_reason` | Set if the expense does not count. It is kept and cannot be changed any more |

### ledger_entry

Planned for milestone 5. Every movement of money is one entry. Reports that follow payment dates use only this table.

| Field | Note |
| --- | --- |
| `scope` | `business` or `private`. Business reports use only business entries |
| `booked_on` | Date that decides the tax year. For Vinted sales, the day the money is in the balance |
| `bank_on` | Date the money reached the bank, if different |
| `direction` | `in` or `out` |
| `category` | `sale`, `goods`, `inbound_shipping`, `outbound_shipping`, `platform_fee`, `advertising` (such as paid listing boosts), `packaging`, `refund_given`, `refund_received`, `compensation`, `vat_payment`, `vat_refund`, `other` |
| `amount_cents` | Gross amount, always positive |
| `vat_cents`, `vat_rate`, `vat_kind` | VAT shown on an invoice. Kind: `none`, `deductible`, `not_deductible`, `foreign`, `reverse_charge` |
| `purchase_id`, `sale_id`, `expense_id` | At most one is set |
| `description` | Optional note |

### attachment

| Field | Note |
| --- | --- |
| `kind` | `receipt`, `invoice`, `self_issued_receipt`, `shipping_label`, `dropoff_receipt`, `listing_photo`, `item_photo`, `other` |
| `purchase_id`, `sale_id`, `item_id`, `expense_id` | Exactly one is set |
| `path`, `thumbnail_path`, `original_name`, `mime_type`, `size_bytes`, `sha256` | See [02-architecture.md](02-architecture.md#file-storage) |
| `voided_at`, `void_reason` | Marks a wrong upload; the file is kept |

### Supporting tables

| Table | Content |
| --- | --- |
| `item_counter` | Last stock number given out per year |
| `audit_log` | Time, record, action, values before and after |
| `import_batch`, `import_row` | Planned. Uploaded rows waiting for review, their key, links, suggestions and the decision made |
| `payout` | Planned. Transfers from the platform balance to the bank. Not income |
| `vat_status` | Planned. Start date, status, basis, filing period, margin method |
| `vat_period` | Planned. Period, stored results, closing date |
| `tax_year` | Planned. Year, turnover limits, lock date |
| `settings` | Name, address and place for the next Eigenbeleg. One row |
| `account`, `session`, login methods | Login. The exact tables follow the login library |
| `setup_code` | Hash of the one-time setup code |
| `auth_event` | Login history, see [02-architecture.md](02-architecture.md#login-history) |
| `backup_run` | Time, result and size of each backup |
| `backup_store` | Identity of the installation, also written to the backup directory. One row |

## Rules

1. Amounts are whole cents in `bigint` columns. Floating point is never used for money.
2. Tax dates are plain dates in the `Europe/Berlin` time zone. Technical timestamps are stored in UTC.
3. Item costs add up to the purchase total. Sale shares add up to the sale price. Remaining cents from a split go to the first item.
4. An item can be in only one active, completed or lost sale at a time. A unique index in the database enforces this.
5. Purchases, sales, expenses, ledger entries and attachments are not deleted once saved. They are cancelled or voided and remain visible. Only an item added by mistake can be removed from its purchase, as long as it was never offered and has no files. Two entries that are only placeholders are removed as well, with a log entry: a `draft` sale that is no longer needed, and an item named in a sale once it is linked to the bought item. Unsaved import previews are discarded.
6. Every change to these records adds an `audit_log` row in the same transaction. A database trigger rejects updates and deletions on `audit_log`.
7. A sale and its items have the same scope. An ended sale keeps the scope it had. Planned: if a bundle mixes scopes, its payment is split into one ledger entry per scope.
8. Planned: records that affect a closed VAT period or a locked year cannot be changed. Unlocking requires a reason and is logged.
