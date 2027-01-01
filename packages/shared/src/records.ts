import { MAX_CENTS } from './money.ts'
import { z } from './zod.ts'

/** What a purchase still lacks. */
export const purchaseGaps = ['receipt', 'supplier', 'price', 'arrival'] as const
export type PurchaseGap = (typeof purchaseGaps)[number]

/** What a sale still lacks. */
export const saleGaps = ['purchase', 'vat'] as const
export type SaleGap = (typeof saleGaps)[number]

export const scopes = ['business', 'private'] as const
export const purchaseSources = ['vinted', 'ebay', 'classifieds', 'local', 'private_stock', 'other'] as const
export const purchaseStatuses = ['ordered', 'shipped', 'received', 'cancelled', 'returned'] as const
export const supplierVatTypes = [
  'unknown',
  'private',
  'small_business',
  'margin_scheme',
  'vat_invoice',
] as const
/** `balance` is money that was already on the platform, for example from own sales. */
export const paymentMethods = [
  'balance',
  'paypal',
  'card',
  'mobile_pay',
  'klarna',
  'bank_transfer',
  'cash',
  'other',
] as const
/** Files that prove a purchase. */
export const purchaseProofs: readonly AttachmentKind[] = ['receipt', 'invoice', 'self_issued_receipt']
/** Files that prove a sale. */
export const saleProofs: readonly AttachmentKind[] = ['receipt', 'invoice', 'dropoff_receipt']
/** Entered where a seller stays unknown, for example at a flea market. German, like all tax records. */
export const NOT_STATED = 'Keine Angabe'
/** How a business sale is taxed. Without it the VAT of the sale stays open. */
export const saleVatTypes = ['small_business', 'standard', 'margin'] as const
export const platforms = ['vinted', 'ebay', 'other'] as const
export const saleStatuses = [
  'draft',
  'offered',
  'send_pending',
  'sent',
  'received',
  'completed',
  'withdrawn',
  'cancelled',
  'returned',
  'lost',
] as const
export const carriers = ['dhl', 'hermes', 'dpd', 'inpost', 'gls', 'ups', 'other'] as const
/** Why an item has no purchase. Without a reason the purchase is missing. */
export const noPurchaseReasons = ['own', 'gift', 'other'] as const
export const itemStates = ['incoming', 'stock', 'offered', 'sold', 'lost', 'gone'] as const
export const attachmentKinds = [
  'receipt',
  'invoice',
  'self_issued_receipt',
  'shipping_label',
  'dropoff_receipt',
  'listing_photo',
  'item_photo',
  'other',
] as const
export const attachmentOwners = ['purchase', 'sale', 'item', 'expense'] as const
export const auditEntities = ['purchase', 'item', 'sale', 'sales_account', 'attachment', 'expense'] as const
/** What the business pays for besides the goods it sells. */
export const expenseCategories = [
  'material',
  'packaging',
  'postage',
  'tools',
  'office',
  'fees',
  'travel',
  'other',
] as const
export const exportFormats = ['xlsx', 'csv', 'pdf'] as const

export type Scope = (typeof scopes)[number]
export type PurchaseSource = (typeof purchaseSources)[number]
export type PurchaseStatus = (typeof purchaseStatuses)[number]
export type SupplierVatType = (typeof supplierVatTypes)[number]
export type PaymentMethod = (typeof paymentMethods)[number]
export type SaleVatType = (typeof saleVatTypes)[number]
export type Platform = (typeof platforms)[number]
export type SaleStatus = (typeof saleStatuses)[number]
export type NoPurchase = (typeof noPurchaseReasons)[number]
export type Carrier = (typeof carriers)[number]
export type ItemState = (typeof itemStates)[number]
export type AttachmentKind = (typeof attachmentKinds)[number]
export type AttachmentOwner = (typeof attachmentOwners)[number]
export type ExpenseCategory = (typeof expenseCategories)[number]
export type ExportFormat = (typeof exportFormats)[number]
export type AuditEntity = (typeof auditEntities)[number]

/** The usual way of a sale. Everything else ends it early. A draft is only a reminder to offer the item. */
export const saleSteps = ['draft', 'offered', 'send_pending', 'sent', 'received', 'completed'] as const
/** After these the item is back in stock and can be offered again. */
export const releasingStatuses: readonly SaleStatus[] = ['withdrawn', 'cancelled', 'returned']
export const endedPurchase: readonly PurchaseStatus[] = ['cancelled', 'returned']

export function nextSaleStatus(status: SaleStatus): SaleStatus | null {
  const step = (saleSteps as readonly SaleStatus[]).indexOf(status)
  return step < 0 ? null : (saleSteps[step + 1] ?? null)
}

/** Today's tax date. Dates always follow German time, wherever the server or browser is. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now)

export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const MAX_ITEMS = 100

// Messages in capitals are codes that the interface translates.
const cents = z.number().int().min(0).max(MAX_CENTS)
const amount = cents.nullable().default(null)
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .default(null)
const title = z.string().trim().min(1, 'TITLE_MISSING').max(200)
const day = z.iso
  .date()
  .refine((d) => d >= '2000-01-01', 'INVALID_DATE')
  .refine((d) => d <= today(), 'FUTURE_DATE')
const optionalDay = day.nullable().default(null)
// Only web addresses, because they are shown as links.
const url = z
  .union([
    z.literal('').transform(() => null),
    z.url({ protocol: /^https?$/, error: 'INVALID_URL' }).max(2000),
  ])
  .nullable()
  .default(null)
const version = z.number().int().min(1)
const reason = z.string().trim().min(3, 'REASON_MISSING').max(500)

export const salesAccountSchema = z.object({
  platform: z.enum(platforms),
  name: z.string().trim().min(1, 'NAME_MISSING').max(80),
  defaultScope: z.enum(scopes),
  defaultVatType: z.enum(saleVatTypes).nullable().default(null),
  isActive: z.boolean().default(true),
})

const supplier = {
  supplierVatType: z.enum(supplierVatTypes).default('unknown'),
  supplierName: text(200),
  supplierAddress: text(500),
  supplierUsername: text(100),
}
const purchaseItem = z.object({
  id: z.uuid().optional(),
  title,
  scope: z.enum(scopes).default('business'),
  costCents: amount,
})
const purchaseFields = z.object({
  source: z.enum(purchaseSources),
  sourceUrl: url,
  externalId: text(100),
  orderedOn: day,
  receivedOn: optionalDay,
  ...supplier,
  place: text(200),
  paymentMethod: z.enum(paymentMethods).nullable().default(null),
  goodsCents: amount,
  shippingCents: cents.default(0),
  feeCents: cents.default(0),
  /** Shipping that went to the seller. It belongs to the price for the margin scheme. */
  sellerShippingCents: cents.default(0),
  otherCents: cents.default(0),
  /** VAT from proper invoices that may be deducted. */
  inputVatCents: amount,
  refundCents: amount,
  refundOn: optionalDay,
  originalCurrency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'INVALID_CURRENCY')
    .nullable()
    .default(null),
  originalAmountCents: amount,
  notes: text(5000),
  items: z.array(purchaseItem).min(1).max(MAX_ITEMS),
})
/** What a listing says about an item. */
const itemDetails = {
  description: text(5000),
  brand: text(100),
  category: text(100),
  size: text(50),
  color: text(50),
  condition: text(100),
}
export const purchaseCreateSchema = purchaseFields.extend({
  items: z.array(purchaseItem.extend(itemDetails)).min(1).max(MAX_ITEMS),
  status: z.enum(['ordered', 'shipped', 'received']),
  /** Also creates a sale with the status `draft` for every item. */
  offer: z.boolean().default(false),
})
export const purchaseUpdateSchema = purchaseFields.extend({ version })
export const purchaseStatusSchema = z.object({
  status: z.enum(purchaseStatuses),
  date: day,
  refundCents: cents.nullable().optional(),
  /** Replaces what is known about the seller. Asked for when the goods arrive. */
  supplier: z.object(supplier).optional(),
  version,
})
/** Creates an Eigenbeleg. Details of the purchase that are entered on the way are saved there too. */
export const selfReceiptSchema = z.object({
  ...supplier,
  place: text(200),
  paymentMethod: z.enum(paymentMethods).nullable().default(null),
  externalId: text(100),
  number: z.string().trim().min(1, 'NUMBER_MISSING').max(50),
  buyerName: z.string().trim().min(1, 'NAME_MISSING').max(200),
  buyerAddress: z.string().trim().min(1, 'ADDRESS_MISSING').max(500),
  reference: text(300),
  reason,
  enclosures: text(1000),
  issuedOn: day,
  issuedAt: z.string().trim().min(1, 'PLACE_MISSING').max(100),
  version,
})

const itemFields = z.object({ title, ...itemDetails })
/** Creates a private item. Other items come from a purchase or are named in a sale. */
export const itemCreateSchema = itemFields
export const itemUpdateSchema = itemFields.extend({ version })
/** For an item and for a sale with all of its items. */
export const scopeChangeSchema = z.object({
  scope: z.enum(scopes),
  reason,
  /** Value of private items without a purchase when they move into the business. */
  valueCents: cents.nullable().default(null),
  version,
})

/** Connects an item that was only named in a sale with the bought item that it really is. */
export const itemLinkSchema = z.object({ itemId: z.uuid() })
export const noPurchaseSchema = z.object({ noPurchase: z.enum(noPurchaseReasons).nullable(), version })

const saleFields = z.object({
  salesAccountId: z.uuid(),
  /** Title of the own listing. Without it the title of the item is shown. */
  listingTitle: text(200),
  vatType: z.enum(saleVatTypes).nullable().default(null),
  listingUrl: url,
  externalId: text(100),
  offeredOn: optionalDay,
  soldOn: optionalDay,
  sentOn: optionalDay,
  receivedOn: optionalDay,
  completedOn: optionalDay,
  endedOn: optionalDay,
  askingCents: amount,
  priceCents: amount,
  shippingChargedCents: cents.default(0),
  creditedCents: amount,
  refundCents: amount,
  refundOn: optionalDay,
  compensationCents: amount,
  buyerName: text(200),
  buyerAddress: text(500),
  buyerUsername: text(100),
  carrier: z.enum(carriers).nullable().default(null),
  trackingNumber: text(100),
  notes: text(5000),
  items: z
    .array(
      z.union([
        z.object({ itemId: z.uuid(), priceCents: amount }),
        /** An item that was never recorded before. Its purchase can be linked later. */
        z.object({
          newTitle: title,
          scope: z.enum(scopes).default('private'),
          noPurchase: z.enum(noPurchaseReasons).nullable().default(null),
          priceCents: amount,
        }),
      ]),
    )
    .min(1, 'ITEM_MISSING')
    .max(MAX_ITEMS),
})
export const saleCreateSchema = saleFields.extend({ status: z.enum(saleSteps) })
export const saleUpdateSchema = saleFields.extend({ version })
export const saleStatusSchema = z.object({
  status: z.enum(saleStatuses),
  date: day,
  vatType: z.enum(saleVatTypes).nullable().optional(),
  askingCents: cents.nullable().optional(),
  priceCents: cents.optional(),
  creditedCents: cents.optional(),
  refundCents: cents.nullable().optional(),
  compensationCents: cents.nullable().optional(),
  carrier: z.enum(carriers).nullable().optional(),
  trackingNumber: z.string().trim().max(100).optional(),
  version,
})
export const saleBulkSchema = z.object({
  status: z.enum(['offered', 'sent', 'received', 'completed']),
  date: day,
  sales: z
    .array(z.object({ id: z.uuid(), version }))
    .min(1)
    .max(200),
})
const expenseFields = z.object({
  description: title,
  category: z.enum(expenseCategories),
  /** Day of the payment. It decides the tax year. */
  paidOn: day,
  /** Everything paid, including VAT. */
  amountCents: cents.min(1, 'AMOUNT_MISSING'),
  /** VAT from a proper invoice that may be deducted. */
  inputVatCents: amount,
  supplierName: text(200),
  externalId: text(100),
  paymentMethod: z.enum(paymentMethods).nullable().default(null),
  notes: text(5000),
})
const vatFits = (e: { amountCents: number; inputVatCents: number | null }) =>
  (e.inputVatCents ?? 0) < e.amountCents
export const expenseCreateSchema = expenseFields.refine(vatFits, 'VAT_TOO_HIGH')
export const expenseUpdateSchema = expenseFields.extend({ version }).refine(vatFits, 'VAT_TOO_HIGH')
export const expenseCancelSchema = z.object({ reason, version })

export const voidSchema = z.object({ reason })

const page = {
  // The database cannot store or compare this character.
  q: z
    .string()
    .trim()
    .max(100)
    .refine((q) => !q.includes('\0'))
    .default(''),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
}
export const purchaseQuerySchema = z.object({
  ...page,
  status: z.enum(purchaseStatuses).optional(),
  missing: z.enum(purchaseGaps).optional(),
})
export const itemQuerySchema = z.object({
  ...page,
  state: z.enum(itemStates).optional(),
  /** Only what can be offered: in stock or on its way, and not part of a sale. */
  available: z.literal('1').optional(),
  /** Only bought items that a sale can be linked to. */
  linkable: z.literal('1').optional(),
  /** Only items without a purchase, unless it is recorded that there is none. */
  unlinked: z.literal('1').optional(),
  scope: z.enum(scopes).optional(),
})
export const tableExportSchema = itemQuerySchema
  .pick({ q: true, state: true, scope: true })
  .extend({ format: z.enum(exportFormats) })
export const expenseQuerySchema = z.object({
  ...page,
  category: z.enum(expenseCategories).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  missing: z.literal('receipt').optional(),
})
export const saleQuerySchema = z.object({
  ...page,
  status: z.enum(saleStatuses).optional(),
  scope: z.enum(scopes).optional(),
  account: z.uuid().optional(),
  missing: z.enum(saleGaps).optional(),
})
export const yearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) })

export type SalesAccountInput = z.input<typeof salesAccountSchema>
export type PurchaseInput = z.input<typeof purchaseFields>
export type PurchaseCreate = z.input<typeof purchaseCreateSchema>
export type PurchaseUpdate = z.input<typeof purchaseUpdateSchema>
export type PurchaseStatusInput = z.input<typeof purchaseStatusSchema>
export type SelfReceiptInput = z.input<typeof selfReceiptSchema>
export type ItemInput = z.input<typeof itemFields>
export type ItemUpdate = z.input<typeof itemUpdateSchema>
export type ScopeChange = z.input<typeof scopeChangeSchema>
export type NoPurchaseInput = z.input<typeof noPurchaseSchema>
export type SaleInput = z.input<typeof saleFields>
export type SaleCreate = z.input<typeof saleCreateSchema>
export type SaleUpdate = z.input<typeof saleUpdateSchema>
export type SaleStatusInput = z.input<typeof saleStatusSchema>
export type SaleBulk = z.input<typeof saleBulkSchema>

export type ExpenseInput = z.input<typeof expenseCreateSchema>
export type ExpenseUpdate = z.input<typeof expenseUpdateSchema>

// Answers of the API

export interface Page<T, S extends string = string> {
  rows: T[]
  total: number
  /** Number of records per status, with the same search but without the status filter. */
  counts: Partial<Record<S, number>>
}
export interface SalesAccount {
  id: string
  platform: Platform
  name: string
  defaultScope: Scope
  /** Suggested for new sales. */
  defaultVatType: SaleVatType | null
  isActive: boolean
}
export interface Attachment {
  id: string
  kind: AttachmentKind
  name: string
  mimeType: string
  sizeBytes: number
  hasThumbnail: boolean
  createdAt: string
  voidReason: string | null
}
export interface UploadResult extends Attachment {
  /** The same file is already stored somewhere else. */
  duplicate: boolean
}

export interface ItemRow {
  id: string
  version: number
  number: string
  title: string
  brand: string | null
  size: string | null
  scope: Scope
  state: ItemState
  /** Share of everything paid, including shipping and fees. */
  costCents: number | null
  purchaseId: string | null
  noPurchase: NoPurchase | null
  /** Share of the price paid to the seller, without shipping and fees. The margin is based on it. */
  boughtCents: number | null
  /** The sale the item is part of now. */
  saleId: string | null
  saleStatus: SaleStatus | null
  /** What the item brought in, after refunds. Empty until it is sold. */
  soldCents: number | null
  photoId: string | null
}
export interface ItemDetail extends ItemRow {
  description: string | null
  category: string | null
  color: string | null
  condition: string | null
  sales: { id: string; status: SaleStatus; accountName: string; priceCents: number | null }[]
  attachments: Attachment[]
}

export interface PurchaseRow {
  id: string
  version: number
  title: string
  itemCount: number
  source: PurchaseSource
  status: PurchaseStatus
  orderedOn: string
  totalCents: number | null
  /** Set if at least one item is for the business. */
  hasBusiness: boolean
  missing: ('receipt' | 'supplier' | 'price')[]
  /** Its items that are sold, with what they cost and brought in. */
  soldCount: number
  soldCents: number | null
  soldBoughtCents: number | null
  photoId: string | null
}
export interface PurchaseDetail extends PurchaseRow {
  sourceUrl: string | null
  externalId: string | null
  receivedOn: string | null
  endedOn: string | null
  supplierVatType: SupplierVatType
  supplierName: string | null
  supplierAddress: string | null
  supplierUsername: string | null
  /** Where it was bought, for example the name of the flea market. */
  place: string | null
  paymentMethod: PaymentMethod | null
  goodsCents: number | null
  shippingCents: number
  feeCents: number
  sellerShippingCents: number
  otherCents: number
  inputVatCents: number | null
  refundCents: number | null
  refundOn: string | null
  originalCurrency: string | null
  originalAmountCents: number | null
  notes: string | null
  items: ItemRow[]
  attachments: Attachment[]
}

/** One item with everything about its purchase and its current sale. */
export interface TableRow {
  id: string
  item: ItemRow & { description: string | null }
  /** Amounts are the share of this item. Over all items of a purchase they add up exactly. */
  purchase:
    | (Pick<
        PurchaseDetail,
        | 'id'
        | 'status'
        | 'source'
        | 'orderedOn'
        | 'receivedOn'
        | 'supplierName'
        | 'supplierAddress'
        | 'supplierUsername'
        | 'supplierVatType'
        | 'externalId'
        | 'paymentMethod'
        | 'missing'
      > & {
        goodsCents: number | null
        shippingCents: number | null
        feeCents: number | null
        otherCents: number | null
        refundCents: number | null
        files: ProofFile[]
      })
    | null
  sale:
    | (Pick<SaleDetail, 'id' | 'status' | 'soldOn' | 'priceCents' | 'missingPurchase' | 'hasLabel'> & {
        files: ProofFile[]
      })
    | null
}
export type ProofFile = Pick<Attachment, 'id' | 'kind' | 'name'>

export interface SaleRow {
  id: string
  version: number
  title: string
  itemCount: number
  status: SaleStatus
  scope: Scope
  accountName: string
  platform: Platform
  vatType: SaleVatType | null
  /** Usual value of the account, as a suggestion. */
  defaultVatType: SaleVatType | null
  /** When the sale reached its current status. */
  statusOn: string | null
  askingCents: number | null
  priceCents: number | null
  shippingChargedCents: number
  /** Price paid for all items. Empty if it is unknown for one of them. */
  boughtCents: number | null
  /** What the sale brought in, after refunds. */
  soldCents: number | null
  /** A business item has no purchase, and nothing says that there is none. */
  missingPurchase: boolean
  hasLabel: boolean
  photoId: string | null
}
export interface SaleDetail extends SaleRow {
  salesAccountId: string
  listingTitle: string | null
  listingUrl: string | null
  externalId: string | null
  offeredOn: string | null
  soldOn: string | null
  sentOn: string | null
  receivedOn: string | null
  completedOn: string | null
  endedOn: string | null
  creditedCents: number | null
  refundCents: number | null
  refundOn: string | null
  compensationCents: number | null
  buyerName: string | null
  buyerAddress: string | null
  buyerUsername: string | null
  carrier: Carrier | null
  trackingNumber: string | null
  notes: string | null
  items: (ItemRow & { priceCents: number | null })[]
  attachments: Attachment[]
}

export interface ExpenseRow {
  id: string
  version: number
  description: string
  category: ExpenseCategory
  paidOn: string
  amountCents: number
  supplierName: string | null
  /** Why it does not count. Empty for a valid expense. */
  cancelReason: string | null
  missingReceipt: boolean
}
export interface ExpenseDetail extends ExpenseRow {
  inputVatCents: number | null
  externalId: string | null
  paymentMethod: PaymentMethod | null
  notes: string | null
  attachments: Attachment[]
}
export interface ExpensePage extends Page<ExpenseRow, ExpenseCategory> {
  /** Sum of everything that matches, without cancelled expenses. */
  sumCents: number
  /** Years with expenses, the newest first. */
  years: number[]
}

export interface AuditEntry {
  id: string
  at: string
  entity: AuditEntity
  action: string
  reason: string | null
  /** Field name to value before and after. */
  changes: Record<string, [unknown, unknown]>
}

/** Business figures of one month. Purchases count by date of purchase, sales by date of sale. */
export interface MonthFigures {
  boughtCents: number
  soldCents: number
  soldCount: number
  vatCents: number
  inputVatCents: number
  /** Proceeds minus all costs of the sold items and VAT. */
  resultCents: number
  /** Sold items whose VAT or result cannot be calculated yet. They are missing in both sums. */
  openCount: number
}
export interface YearFigures {
  year: number
  /** Years with entries, the newest first. */
  years: number[]
  /** January to December. */
  months: MonthFigures[]
  total: MonthFigures
  /** Business items of all years that lack something. */
  hints: number
}
/** Filled in for the next Eigenbeleg. */
export interface BuyerDetails {
  buyerName: string
  buyerAddress: string
  issuedAt: string
}

export interface Overview {
  missingVat: number
  toOffer: number
  missingPurchase: number
  toSend: number
  toComplete: number
  incoming: number
  missingReceipt: number
  missingSupplier: number
  missingPrice: number
  inStock: number
  offered: number
}
