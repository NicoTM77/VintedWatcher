import type {
  AttachmentKind,
  AuditEntity,
  AuthEventType,
  AuthMethod,
  BackupError,
  Carrier,
  ExpenseCategory,
  NoPurchase,
  PaymentMethod,
  Platform,
  PurchaseSource,
  PurchaseStatus,
  SaleStatus,
  SaleVatType,
  Scope,
  SupplierVatType,
} from '@vw/shared'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

const time = (name: string) => timestamp(name, { withTimezone: true })

// Tables used by Better Auth. Property names must match its field names.

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  twoFactorEnabled: boolean('two_factor_enabled').default(false),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
})

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' })

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    userId: userId(),
    expiresAt: time('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    authMethod: text('auth_method').$type<AuthMethod>().notNull().default('password'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
)

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: userId(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)],
)

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
)

export const twoFactor = pgTable(
  'two_factor',
  {
    id: text('id').primaryKey(),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    userId: userId(),
    verified: boolean('verified').default(true),
    failedVerificationCount: integer('failed_verification_count').default(0),
    lockedUntil: time('locked_until'),
  },
  (t) => [index('two_factor_user_id_idx').on(t.userId)],
)

export const passkey = pgTable(
  'passkey',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: userId(),
    credentialID: text('credential_id').notNull().unique(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    transports: text('transports'),
    aaguid: text('aaguid'),
    createdAt: time('created_at').defaultNow(),
  },
  (t) => [index('passkey_user_id_idx').on(t.userId)],
)

// Tables of this application

/** Holds at most one row: the hash of the one-time code that allows creating the account. */
export const setupCode = pgTable('setup_code', {
  hash: text('hash').primaryKey(),
  createdAt: time('created_at').notNull().defaultNow(),
})

/** Login history. Kept apart from tax records and deleted after a while. */
export const authEvent = pgTable(
  'auth_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    at: time('at').notNull().defaultNow(),
    type: text('type').$type<AuthEventType>().notNull(),
    method: text('method').$type<AuthMethod>(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    deviceHash: text('device_hash'),
    newDevice: boolean('new_device').notNull().default(false),
    acknowledgedAt: time('acknowledged_at'),
  },
  (t) => [index('auth_event_at_idx').on(t.at)],
)

// Business records. Amounts are whole cents, dates are plain days in German time.

const cents = (name: string) => bigint(name, { mode: 'number' })
const id = () => uuid('id').primaryKey().defaultRandom()
/** `version` rises with every change, so that an outdated form cannot overwrite newer data. */
const tracked = {
  version: integer('version').notNull().default(1),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}

export const salesAccount = pgTable('sales_account', {
  id: id(),
  platform: text('platform').$type<Platform>().notNull(),
  name: text('name').notNull(),
  defaultScope: text('default_scope').$type<Scope>().notNull(),
  defaultVatType: text('default_vat_type').$type<SaleVatType>(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: time('created_at').notNull().defaultNow(),
})

export const purchase = pgTable(
  'purchase',
  {
    id: id(),
    source: text('source').$type<PurchaseSource>().notNull(),
    sourceUrl: text('source_url'),
    externalId: text('external_id'),
    status: text('status').$type<PurchaseStatus>().notNull(),
    orderedOn: date('ordered_on').notNull(),
    receivedOn: date('received_on'),
    endedOn: date('ended_on'),
    supplierVatType: text('supplier_vat_type').$type<SupplierVatType>().notNull().default('unknown'),
    supplierName: text('supplier_name'),
    supplierAddress: text('supplier_address'),
    supplierUsername: text('supplier_username'),
    place: text('place'),
    paymentMethod: text('payment_method').$type<PaymentMethod>(),
    goodsCents: cents('goods_cents'),
    shippingCents: cents('shipping_cents').notNull().default(0),
    feeCents: cents('fee_cents').notNull().default(0),
    sellerShippingCents: cents('seller_shipping_cents').notNull().default(0),
    otherCents: cents('other_cents').notNull().default(0),
    inputVatCents: cents('input_vat_cents'),
    refundCents: cents('refund_cents'),
    refundOn: date('refund_on'),
    originalCurrency: text('original_currency'),
    originalAmountCents: cents('original_amount_cents'),
    notes: text('notes'),
    ...tracked,
  },
  (t) => [index('purchase_ordered_idx').on(t.orderedOn), index('purchase_status_idx').on(t.status)],
)

/** Last stock number given out per year. */
export const itemCounter = pgTable('item_counter', {
  year: integer('year').primaryKey(),
  last: integer('last').notNull(),
})

export const item = pgTable(
  'item',
  {
    id: id(),
    number: text('number').notNull().unique(),
    scope: text('scope').$type<Scope>().notNull(),
    purchaseId: uuid('purchase_id').references(() => purchase.id),
    /** Order within the purchase. */
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    description: text('description'),
    brand: text('brand'),
    category: text('category'),
    size: text('size'),
    color: text('color'),
    condition: text('condition'),
    costCents: cents('cost_cents'),
    /** Set if the item was never bought, for example a gift. */
    noPurchase: text('no_purchase').$type<NoPurchase>(),
    ...tracked,
  },
  (t) => [
    index('item_purchase_idx').on(t.purchaseId),
    check('item_one_origin', sql`${t.purchaseId} is null or ${t.noPurchase} is null`),
  ],
)

export const sale = pgTable(
  'sale',
  {
    id: id(),
    salesAccountId: uuid('sales_account_id')
      .notNull()
      .references(() => salesAccount.id),
    scope: text('scope').$type<Scope>().notNull(),
    status: text('status').$type<SaleStatus>().notNull(),
    listingTitle: text('listing_title'),
    vatType: text('vat_type').$type<SaleVatType>(),
    listingUrl: text('listing_url'),
    externalId: text('external_id'),
    offeredOn: date('offered_on'),
    soldOn: date('sold_on'),
    sentOn: date('sent_on'),
    receivedOn: date('received_on'),
    completedOn: date('completed_on'),
    endedOn: date('ended_on'),
    askingCents: cents('asking_cents'),
    priceCents: cents('price_cents'),
    shippingChargedCents: cents('shipping_charged_cents').notNull().default(0),
    creditedCents: cents('credited_cents'),
    refundCents: cents('refund_cents'),
    refundOn: date('refund_on'),
    compensationCents: cents('compensation_cents'),
    buyerName: text('buyer_name'),
    buyerAddress: text('buyer_address'),
    buyerUsername: text('buyer_username'),
    carrier: text('carrier').$type<Carrier>(),
    trackingNumber: text('tracking_number'),
    notes: text('notes'),
    ...tracked,
  },
  (t) => [index('sale_status_idx').on(t.status), index('sale_account_idx').on(t.salesAccountId)],
)

export const saleItem = pgTable(
  'sale_item',
  {
    id: id(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sale.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => item.id),
    position: integer('position').notNull().default(0),
    priceCents: cents('price_cents'),
    /** False once the sale ended and the item is back in stock. */
    active: boolean('active').notNull(),
  },
  (t) => [
    uniqueIndex('sale_item_unique_idx').on(t.saleId, t.itemId),
    // The database itself guarantees that no item is sold twice.
    uniqueIndex('sale_item_active_idx').on(t.itemId).where(sql`${t.active}`),
    index('sale_item_item_idx').on(t.itemId),
  ],
)

/**
 * What each item cost and brought in, see migration 0004. Shares of bundles always add up to the
 * amounts of the purchase and the sale.
 */
export const itemTrade = pgView('item_trade', {
  itemId: uuid('item_id').notNull(),
  boughtCents: cents('bought_cents'),
  saleId: uuid('sale_id'),
  soldCents: cents('sold_cents'),
  /** Everything paid, after refunds. */
  costCents: cents('cost_cents'),
  inputVatCents: cents('input_vat_cents'),
}).existing()

/** What the business pays for besides goods, such as boxes or glue. Goods belong to purchases. */
export const expense = pgTable(
  'expense',
  {
    id: id(),
    description: text('description').notNull(),
    category: text('category').$type<ExpenseCategory>().notNull(),
    paidOn: date('paid_on').notNull(),
    amountCents: cents('amount_cents').notNull(),
    inputVatCents: cents('input_vat_cents'),
    supplierName: text('supplier_name'),
    externalId: text('external_id'),
    paymentMethod: text('payment_method').$type<PaymentMethod>(),
    notes: text('notes'),
    /** Set if it was entered by mistake or undone. Expenses are never deleted. */
    cancelReason: text('cancel_reason'),
    ...tracked,
  },
  (t) => [index('expense_paid_idx').on(t.paidOn)],
)

/** Every attempt to make a backup. */
export const backupRun = pgTable(
  'backup_run',
  {
    id: uuid('id').primaryKey(),
    startedAt: time('started_at').notNull(),
    finishedAt: time('finished_at'),
    manual: boolean('manual').notNull(),
    error: text('error').$type<BackupError>(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    filesTotal: integer('files_total'),
    filesCopied: integer('files_copied'),
    filesDamaged: integer('files_damaged'),
  },
  (t) => [index('backup_run_started_idx').on(t.startedAt)],
)

/** One row once backups are set up. The same value is in the backup directory, so that two installations never mix. */
export const backupStore = pgTable(
  'backup_store',
  { id: integer('id').primaryKey().default(1), storeId: uuid('store_id').notNull() },
  (t) => [check('backup_store_one_row', sql`${t.id} = 1`)],
)

/** One row with what is filled in again for the next Eigenbeleg. */
export const settings = pgTable(
  'settings',
  {
    id: integer('id').primaryKey().default(1),
    buyerName: text('buyer_name').notNull(),
    buyerAddress: text('buyer_address').notNull(),
    issuedAt: text('issued_at').notNull(),
  },
  (t) => [check('settings_one_row', sql`${t.id} = 1`)],
)

export const attachment = pgTable(
  'attachment',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').$type<AttachmentKind>().notNull(),
    purchaseId: uuid('purchase_id').references(() => purchase.id),
    saleId: uuid('sale_id').references(() => sale.id),
    itemId: uuid('item_id').references(() => item.id),
    expenseId: uuid('expense_id').references(() => expense.id),
    path: text('path').notNull().unique(),
    thumbnailPath: text('thumbnail_path'),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    voidedAt: time('voided_at'),
    voidReason: text('void_reason'),
  },
  (t) => [
    index('attachment_purchase_idx').on(t.purchaseId),
    index('attachment_sale_idx').on(t.saleId),
    index('attachment_item_idx').on(t.itemId),
    index('attachment_expense_idx').on(t.expenseId),
    index('attachment_sha256_idx').on(t.sha256),
    check(
      'attachment_one_owner',
      sql`num_nonnulls(${t.purchaseId}, ${t.saleId}, ${t.itemId}, ${t.expenseId}) = 1`,
    ),
  ],
)

/** Change log for tax records. A trigger in the migration rejects updates and deletions. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    at: time('at').notNull().defaultNow(),
    entity: text('entity').$type<AuditEntity>().notNull(),
    entityId: uuid('entity_id').notNull(),
    action: text('action').notNull(),
    reason: text('reason'),
    changes: jsonb('changes').$type<Record<string, [unknown, unknown]>>().notNull(),
  },
  (t) => [index('audit_log_entity_idx').on(t.entityId, t.id)],
)
