import {
  allocate,
  endedPurchase,
  type Page,
  type PurchaseDetail,
  type PurchaseRow,
  type PurchaseStatus,
  type purchaseCreateSchema,
  type purchaseQuerySchema,
  type purchaseStatusSchema,
  type purchaseUpdateSchema,
} from '@vw/shared'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { attachment, item, itemTrade, purchase, saleItem } from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'
import { attachmentsOf } from './files.ts'
import { contains, itemRows, nextNumbers, totals, touched } from './items.ts'
import { createDrafts, dropDrafts } from './links.ts'

type Purchase = typeof purchase.$inferSelect
type State = Pick<Purchase, 'status' | 'orderedOn' | 'receivedOn' | 'endedOn' | 'refundCents' | 'refundOn'>

type Amounts = Pick<
  Purchase,
  'goodsCents' | 'shippingCents' | 'feeCents' | 'sellerShippingCents' | 'otherCents'
>
export const totalOf = (p: Amounts) =>
  p.goodsCents === null
    ? null
    : p.goodsCents + p.shippingCents + p.feeCents + p.sellerShippingCents + p.otherCents

/** Clears dates that do not fit the status and checks the rest. */
function settle<T extends State>(input: T): T {
  const p = { ...input }
  if (p.status === 'ordered' || p.status === 'shipped') p.receivedOn = null
  const ended = endedPurchase.includes(p.status)
  if (!ended) p.endedOn = null
  if (p.status === 'received' && !p.receivedOn) throw new Problem(400, 'DATE_MISSING')
  if (ended && !p.endedOn) throw new Problem(400, 'DATE_MISSING')
  if (!p.refundCents) {
    p.refundCents = p.refundOn = null
  } else {
    p.refundOn ??= p.endedOn
    if (!p.refundOn) throw new Problem(400, 'REFUND_DATE_MISSING')
  }
  const dates = [p.orderedOn, p.receivedOn, p.endedOn].filter((d) => d !== null)
  if (dates.some((d, i) => i > 0 && d < (dates[i - 1] as string))) throw new Problem(400, 'DATE_ORDER')
  return p
}

// Drizzle leaves out the table name in queries on one table. Inside a subquery the column would
// then belong to the wrong table, so these names are written out.
const col = {
  id: sql.raw('"purchase"."id"'),
  status: sql.raw('"purchase"."status"'),
  source: sql.raw('"purchase"."source"'),
  supplierName: sql.raw('"purchase"."supplier_name"'),
  supplierAddress: sql.raw('"purchase"."supplier_address"'),
  goodsCents: sql.raw('"purchase"."goods_cents"'),
}
const isBusiness = sql`exists (select 1 from ${item} i where i.purchase_id = ${col.id} and i.scope = 'business')`
// Private purchases, ended ones and goods from the owner's own property need no proof of purchase.
const needsProof = sql`(${col.status} not in ('cancelled', 'returned')
  and ${col.source} <> 'private_stock' and ${isBusiness})`
const noReceipt = sql<boolean>`(${needsProof} and not exists (select 1 from ${attachment} a
  where a.purchase_id = ${col.id} and a.voided_at is null and a.kind in ('receipt', 'invoice', 'self_issued_receipt')))`
const noSupplier = sql<boolean>`(${needsProof}
  and (${col.supplierName} is null or ${col.supplierAddress} is null))`
const noPrice = sql<boolean>`(${col.goodsCents} is null and ${col.status} not in ('cancelled', 'returned')
  and ${isBusiness})`
const notArrived = sql<boolean>`${col.status} in ('ordered', 'shipped')`
export const gaps = { receipt: noReceipt, supplier: noSupplier, price: noPrice, arrival: notArrived }

const firstItem = (column: string) =>
  sql`(select ${sql.raw(`i.${column}`)} from ${item} i where i.purchase_id = ${col.id} order by i.position, i.number limit 1)`

/** Sums up the items of a purchase that are sold. */
const soldItems = <T>(expression: string) =>
  sql<T>`(select (${sql.raw(expression)})::int from ${item} i join ${itemTrade} tr on tr.item_id = i.id
    where i.purchase_id = ${col.id} and tr.sold_cents is not null)`

const rowFields = {
  id: purchase.id,
  version: purchase.version,
  title: sql<string>`coalesce(${firstItem('title')}, '')`,
  itemCount: sql<number>`(select count(*)::int from ${item} i where i.purchase_id = ${col.id})`,
  source: purchase.source,
  status: purchase.status,
  orderedOn: purchase.orderedOn,
  goodsCents: purchase.goodsCents,
  shippingCents: purchase.shippingCents,
  feeCents: purchase.feeCents,
  sellerShippingCents: purchase.sellerShippingCents,
  otherCents: purchase.otherCents,
  hasBusiness: sql<boolean>`${isBusiness}`,
  noReceipt,
  noSupplier,
  noPrice,
  soldCount: soldItems<number>('count(tr.sold_cents)'),
  soldCents: soldItems<number | null>('sum(tr.sold_cents)'),
  soldBoughtCents: soldItems<number | null>(
    'case when bool_and(tr.bought_cents is not null) then sum(tr.bought_cents) end',
  ),
  photoId: sql<string | null>`(select a.id from ${attachment} a left join ${item} i on i.id = a.item_id
    where (i.purchase_id = ${col.id} or a.purchase_id = ${col.id}) and a.voided_at is null
    and a.thumbnail_path is not null and a.kind in ('item_photo', 'listing_photo') order by a.created_at limit 1)`,
}
type Raw = Amounts & {
  noReceipt: boolean
  noSupplier: boolean
  noPrice: boolean
} & Omit<PurchaseRow, 'totalCents' | 'missing'>

function toRow(raw: Raw): PurchaseRow {
  const { goodsCents, shippingCents, feeCents, sellerShippingCents, otherCents, ...rest } = raw
  const { noReceipt, noSupplier, noPrice, ...row } = rest
  const missing: PurchaseRow['missing'] = []
  if (noPrice) missing.push('price')
  if (noReceipt) missing.push('receipt')
  if (noSupplier) missing.push('supplier')
  return { ...row, totalCents: totalOf(raw), missing }
}

export async function listPurchases(
  db: Db,
  query: z.output<typeof purchaseQuerySchema>,
): Promise<Page<PurchaseRow, PurchaseStatus>> {
  const filter = and(
    query.q
      ? sql`(concat_ws(' ', ${purchase.supplierName}, ${purchase.supplierUsername}, ${purchase.externalId}) ilike ${contains(query.q)}
          or exists (select 1 from ${item} i where i.purchase_id = ${col.id}
            and concat_ws(' ', i.number, i.title, i.brand) ilike ${contains(query.q)}))`
      : undefined,
    query.missing ? gaps[query.missing] : undefined,
  )
  const [rows, groups] = await Promise.all([
    db
      .select(rowFields)
      .from(purchase)
      .where(and(filter, query.status ? eq(purchase.status, query.status) : undefined))
      .orderBy(desc(purchase.orderedOn), desc(purchase.createdAt), purchase.id)
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ key: purchase.status, n: sql<number>`count(*)::int` })
      .from(purchase)
      .where(filter)
      .groupBy(purchase.status),
  ])
  return { rows: rows.map(toRow), ...totals(groups, query.status) }
}

/** Several purchases with all their fields, for the table. */
export async function purchasesById(db: Db, ids: string[]) {
  if (ids.length === 0) return []
  const [rows, full] = await Promise.all([
    db.select(rowFields).from(purchase).where(inArray(purchase.id, ids)),
    db.select().from(purchase).where(inArray(purchase.id, ids)),
  ])
  const missing = new Map(rows.map((row) => [row.id, toRow(row).missing]))
  return full.map((p) => ({ ...p, missing: missing.get(p.id) ?? [] }))
}

export async function getPurchase(db: Db, id: string): Promise<PurchaseDetail> {
  const [[raw], [full], items, attachments] = await Promise.all([
    db.select(rowFields).from(purchase).where(eq(purchase.id, id)),
    db.select().from(purchase).where(eq(purchase.id, id)),
    itemRows(db, eq(item.purchaseId, id)),
    attachmentsOf(db, 'purchase', id),
  ])
  if (!raw || !full) throw notFound()
  const { createdAt: _c, updatedAt: _u, ...fields } = full
  return { ...fields, ...toRow(raw), items, attachments }
}

type ItemInput = z.output<typeof purchaseUpdateSchema>['items'][number]
function costs(total: number | null, items: ItemInput[]) {
  const shares = allocate(
    total,
    items.map((i) => i.costCents),
  )
  if (!shares) throw new Problem(400, 'SHARES_DO_NOT_ADD_UP')
  return shares
}

async function insertItems(
  tx: Tx,
  purchaseId: string,
  entries: Omit<typeof item.$inferInsert, 'number' | 'purchaseId'>[],
) {
  if (entries.length === 0) return []
  const numbers = await nextNumbers(tx, entries.length)
  const rows = await tx
    .insert(item)
    .values(entries.map((entry, i) => ({ ...entry, purchaseId, number: numbers[i] as string })))
    .returning()
  for (const row of rows) await audit(tx, 'item', row.id, 'created', {}, row)
  return rows
}

export async function createPurchase(tx: Tx, input: z.output<typeof purchaseCreateSchema>) {
  const { items, offer, ...fields } = input
  const shares = costs(totalOf(fields), items)
  const values = settle({ ...fields, endedOn: null })
  const [row] = await tx.insert(purchase).values(values).returning()
  if (!row) throw new Error('purchase was not saved')
  await audit(tx, 'purchase', row.id, 'created', {}, row)
  const rows = await insertItems(
    tx,
    row.id,
    items.map(({ id: _, ...fields }, position) => ({
      ...fields,
      position,
      costCents: shares[position] ?? null,
    })),
  )
  if (offer) await createDrafts(tx, rows)
  return { id: row.id, itemIds: rows.map((r) => r.id) }
}

export async function lockPurchase(tx: Tx, id: string, version: number) {
  const [row] = await tx.select().from(purchase).where(eq(purchase.id, id)).for('update')
  if (!row) throw notFound()
  if (row.version !== version) throw new Problem(409, 'CHANGED_ELSEWHERE')
  return row
}

export async function updatePurchase(tx: Tx, id: string, input: z.output<typeof purchaseUpdateSchema>) {
  const { items, version, ...fields } = input
  const before = await lockPurchase(tx, id, version)
  const shares = costs(totalOf(fields), items)
  const values = settle({ ...fields, status: before.status, endedOn: before.endedOn })
  await tx
    .update(purchase)
    .set({ ...values, ...touched, version: version + 1 })
    .where(eq(purchase.id, id))
  await audit(tx, 'purchase', id, 'updated', before, values)

  const existing = new Map(
    (await tx.select().from(item).where(eq(item.purchaseId, id)).for('update')).map((row) => [row.id, row]),
  )
  const added: Parameters<typeof insertItems>[2] = []
  for (const [position, entry] of items.entries()) {
    const costCents = shares[position] ?? null
    if (!entry.id) {
      added.push({ title: entry.title, scope: entry.scope, costCents, position })
      continue
    }
    const old = existing.get(entry.id)
    if (!old) throw new Problem(400, 'INVALID_INPUT')
    existing.delete(entry.id)
    // Private or business is not changed here, because that needs a reason.
    const next = { title: entry.title, costCents, position }
    if (old.title === next.title && old.costCents === costCents && old.position === position) continue
    await tx
      .update(item)
      .set({ ...next, ...touched, version: old.version + 1 })
      .where(eq(item.id, old.id))
    await audit(tx, 'item', old.id, 'updated', old, { title: next.title, costCents })
  }
  await removeItems(tx, [...existing.values()])
  await insertItems(tx, id, added)
}

/** Only for entries made by mistake. An item that was ever offered or has files stays. */
async function removeItems(tx: Tx, rows: (typeof item.$inferSelect)[]) {
  if (rows.length === 0) return
  const ids = rows.map((r) => r.id)
  await dropDrafts(tx, ids)
  const [sold] = await tx
    .select({ id: saleItem.id })
    .from(saleItem)
    .where(inArray(saleItem.itemId, ids))
    .limit(1)
  const [file] = await tx
    .select({ id: attachment.id })
    .from(attachment)
    .where(inArray(attachment.itemId, ids))
    .limit(1)
  if (sold || file) throw new Problem(409, 'ITEM_IN_USE')
  for (const row of rows) {
    const { number, title, scope, costCents } = row
    const empty = { number: null, title: null, scope: null, costCents: null }
    await audit(tx, 'item', row.id, 'removed', { number, title, scope, costCents }, empty)
    // The item is gone afterwards, so its purchase keeps the record.
    await audit(
      tx,
      'purchase',
      row.purchaseId as string,
      'item_removed',
      { item: `${number} ${title}` },
      { item: null },
    )
  }
  await tx.delete(item).where(inArray(item.id, ids))
}

export async function setPurchaseStatus(tx: Tx, id: string, input: z.output<typeof purchaseStatusSchema>) {
  const before = await lockPurchase(tx, id, input.version)
  const ended = endedPurchase.includes(input.status)
  if (ended) {
    const own = await tx.select({ id: item.id }).from(item).where(eq(item.purchaseId, id))
    await dropDrafts(
      tx,
      own.map((i) => i.id),
    )
    const [inSale] = await tx
      .select({ id: saleItem.id })
      .from(saleItem)
      .innerJoin(item, eq(item.id, saleItem.itemId))
      .where(and(eq(item.purchaseId, id), eq(saleItem.active, true)))
      .limit(1)
    if (inSale) throw new Problem(409, 'ITEM_IN_SALE')
  }
  const { status, orderedOn, receivedOn, endedOn, refundCents, refundOn } = settle({
    status: input.status,
    orderedOn: before.orderedOn,
    receivedOn: input.status === 'received' ? input.date : before.receivedOn,
    endedOn: ended ? input.date : null,
    refundCents: input.refundCents === undefined ? before.refundCents : input.refundCents,
    refundOn: input.refundCents ? input.date : before.refundOn,
  })
  const values = { status, orderedOn, receivedOn, endedOn, refundCents, refundOn, ...input.supplier }
  await tx
    .update(purchase)
    .set({ ...values, ...touched, version: input.version + 1 })
    .where(eq(purchase.id, id))
  await audit(tx, 'purchase', id, 'status_changed', before, values)
}
