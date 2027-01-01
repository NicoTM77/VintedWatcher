import {
  allocate,
  nextSaleStatus,
  type Page,
  type SaleDetail,
  type SaleRow,
  type SaleStatus,
  type saleBulkSchema,
  type saleCreateSchema,
  type saleQuerySchema,
  type saleStatusSchema,
  type saleUpdateSchema,
  type scopeChangeSchema,
  splitEqually,
} from '@vw/shared'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { attachment, item, itemTrade, purchase, sale, saleItem, salesAccount } from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, itemsOfSale, type Tx } from './audit.ts'
import { attachmentsOf } from './files.ts'
import { contains, insertItem, itemRows, setItemScope, totals, touched } from './items.ts'
import { dateField, isActive, settle } from './sale-rules.ts'

const shownTitle = sql<string>`coalesce(${sale.listingTitle}, (select i.title from ${saleItem} si join ${item} i on i.id = si.item_id
  where si.sale_id = ${sale.id} order by si.position limit 1), '')`

/** An ended sale needs no purchase, its item is no longer sold. */
// The names are written out, because Drizzle shortens them in queries on one table.
export const missingPurchase = sql<boolean>`("sale"."status" not in ('withdrawn', 'cancelled', 'returned')
  and exists (select 1 from ${saleItem} si join ${item} i on i.id = si.item_id where si.sale_id = "sale"."id"
    and i.scope = 'business' and i.purchase_id is null and i.no_purchase is null))`

/** Business items were sold, but it is not recorded how the sale is taxed. */
export const missingVat = sql<boolean>`("sale"."scope" = 'business' and "sale"."vat_type" is null
  and "sale"."status" in ('send_pending', 'sent', 'received', 'completed', 'lost'))`

const rowFields = {
  id: sale.id,
  version: sale.version,
  title: shownTitle,
  itemCount: sql<number>`(select count(*)::int from ${saleItem} si where si.sale_id = ${sale.id})`,
  status: sale.status,
  scope: sale.scope,
  accountName: salesAccount.name,
  platform: salesAccount.platform,
  vatType: sale.vatType,
  defaultVatType: salesAccount.defaultVatType,
  statusOn: sql<string | null>`case ${sale.status} when 'offered' then ${sale.offeredOn}
    when 'send_pending' then ${sale.soldOn} when 'sent' then ${sale.sentOn} when 'received' then ${sale.receivedOn}
    when 'completed' then ${sale.completedOn}
    when 'draft' then (${sale.createdAt} at time zone 'Europe/Berlin')::date else ${sale.endedOn} end`,
  askingCents: sale.askingCents,
  priceCents: sale.priceCents,
  shippingChargedCents: sale.shippingChargedCents,
  boughtCents: sql<
    number | null
  >`(select case when bool_and(tr.bought_cents is not null) then sum(tr.bought_cents)::int end
    from ${saleItem} si join ${itemTrade} tr on tr.item_id = si.item_id where si.sale_id = ${sale.id})`,
  soldCents: sql<number | null>`case when ${sale.status} = 'lost' then coalesce(${sale.compensationCents}, 0)
    when ${sale.status} in ('send_pending', 'sent', 'received', 'completed')
    then ${sale.priceCents} + ${sale.shippingChargedCents} - coalesce(${sale.refundCents}, 0) end::float8`,
  missingPurchase,
  hasLabel: sql<boolean>`exists (select 1 from ${attachment} a where a.sale_id = ${sale.id}
    and a.kind = 'shipping_label' and a.voided_at is null)`,
  photoId: sql<string | null>`(select a.id from ${attachment} a
    left join ${saleItem} si on si.item_id = a.item_id
    where (si.sale_id = ${sale.id} or (a.sale_id = ${sale.id} and a.kind in ('item_photo', 'listing_photo')))
    and a.voided_at is null and a.thumbnail_path is not null order by a.created_at limit 1)`,
}

export async function listSales(
  db: Db,
  query: z.output<typeof saleQuerySchema>,
): Promise<Page<SaleRow, SaleStatus>> {
  const filter = and(
    query.q
      ? sql`(concat_ws(' ', ${sale.listingTitle}, ${sale.buyerName}, ${sale.buyerUsername}, ${sale.trackingNumber}, ${sale.externalId}) ilike ${contains(query.q)}
          or exists (select 1 from ${saleItem} si join ${item} i on i.id = si.item_id where si.sale_id = ${sale.id}
            and concat_ws(' ', i.number, i.title, i.brand) ilike ${contains(query.q)}))`
      : undefined,
    query.scope ? eq(sale.scope, query.scope) : undefined,
    query.account ? eq(sale.salesAccountId, query.account) : undefined,
    query.missing && { purchase: missingPurchase, vat: missingVat }[query.missing],
  )
  const [rows, groups] = await Promise.all([
    db
      .select(rowFields)
      .from(sale)
      .innerJoin(salesAccount, eq(salesAccount.id, sale.salesAccountId))
      .where(and(filter, query.status ? eq(sale.status, query.status) : undefined))
      .orderBy(sql`${rowFields.statusOn} desc nulls last`, desc(sale.createdAt), sale.id)
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ key: sale.status, n: sql<number>`count(*)::int` })
      .from(sale)
      .where(filter)
      .groupBy(sale.status),
  ])
  return { rows, ...totals(groups, query.status) }
}

/** The sales that these items are part of now, for the table. */
export async function salesOfItems(db: Db, itemIds: string[]) {
  if (itemIds.length === 0) return []
  return db
    .select({
      itemId: saleItem.itemId,
      id: sale.id,
      status: sale.status,
      soldOn: sale.soldOn,
      priceCents: saleItem.priceCents,
      missingPurchase,
      hasLabel: rowFields.hasLabel,
    })
    .from(saleItem)
    .innerJoin(sale, eq(sale.id, saleItem.saleId))
    .where(and(inArray(saleItem.itemId, itemIds), eq(saleItem.active, true)))
}

export async function getSale(db: Db, id: string): Promise<SaleDetail> {
  const [[row], [full], parts, attachments] = await Promise.all([
    db
      .select(rowFields)
      .from(sale)
      .innerJoin(salesAccount, eq(salesAccount.id, sale.salesAccountId))
      .where(eq(sale.id, id)),
    db.select().from(sale).where(eq(sale.id, id)),
    db.select().from(saleItem).where(eq(saleItem.saleId, id)).orderBy(saleItem.position),
    attachmentsOf(db, 'sale', id),
  ])
  if (!row || !full) throw notFound()
  const details = new Map(
    (
      await itemRows(
        db,
        inArray(
          item.id,
          parts.map((p) => p.itemId),
        ),
      )
    ).map((i) => [i.id, i]),
  )
  const items = parts.flatMap((p) => {
    const found = details.get(p.itemId)
    return found ? [{ ...found, priceCents: p.priceCents }] : []
  })
  const { createdAt: _c, updatedAt: _u, ...fields } = full
  return { ...fields, ...row, items, attachments }
}

type ItemInput = z.output<typeof saleCreateSchema>['items'][number]

/** Creates new items and checks that all items may be sold together. */
async function resolveItems(tx: Tx, inputs: ItemInput[], own: string[] = []) {
  const ids: string[] = []
  for (const input of inputs) {
    if ('itemId' in input) {
      ids.push(input.itemId)
      continue
    }
    const { newTitle: title, scope, noPurchase } = input
    const empty = { description: null, brand: null, category: null, size: null, color: null, condition: null }
    ids.push((await insertItem(tx, { title, scope, noPurchase, ...empty })).id)
  }
  if (new Set(ids).size !== ids.length) throw new Problem(400, 'INVALID_INPUT')
  const rows = await tx
    .select({ id: item.id, scope: item.scope, purchaseId: item.purchaseId })
    .from(item)
    .where(inArray(item.id, ids))
    .for('update')
  if (rows.length !== ids.length) throw notFound()
  const purchases = rows.flatMap((r) => (r.purchaseId && !own.includes(r.id) ? [r.purchaseId] : []))
  if (purchases.length > 0) {
    // Locked so that the purchase cannot be cancelled while its item is being offered.
    const states = await tx
      .select({ status: purchase.status })
      .from(purchase)
      .where(inArray(purchase.id, purchases))
      .for('share')
    if (states.some((p) => p.status === 'cancelled' || p.status === 'returned')) {
      throw new Problem(409, 'ITEM_GONE')
    }
  }
  const scope = rows[0]?.scope
  if (!scope || rows.some((r) => r.scope !== scope)) throw new Problem(400, 'MIXED_SCOPE')
  return { ids, scope }
}

function prices(total: number | null, shares: (number | null)[]) {
  const result = allocate(total, total === null ? shares.map(() => null) : shares)
  if (!result) throw new Problem(400, 'SHARES_DO_NOT_ADD_UP')
  return result
}

/** The index on active sale items rejects an item that is already being sold. */
export async function whileAvailable<T>(work: () => Promise<T>) {
  try {
    return await work()
  } catch (error) {
    const cause = (error as { cause?: { code?: string; constraint?: string } }).cause
    if (cause?.code === '23505' && cause.constraint?.startsWith('sale_item_')) {
      throw new Problem(409, 'ITEM_TAKEN')
    }
    throw error
  }
}

async function requireAccount(tx: Tx, id: string) {
  const [found] = await tx.select({ id: salesAccount.id }).from(salesAccount).where(eq(salesAccount.id, id))
  if (!found) throw new Problem(400, 'INVALID_INPUT')
}

const insertParts = (tx: Tx, saleId: string, ids: string[], shares: (number | null)[], active: boolean) =>
  whileAvailable(() =>
    tx.insert(saleItem).values(
      ids.map((itemId, position) => ({
        saleId,
        itemId,
        position,
        priceCents: shares[position] ?? null,
        active,
      })),
    ),
  )

export async function createSale(tx: Tx, input: z.output<typeof saleCreateSchema>) {
  const { items, ...fields } = input
  await requireAccount(tx, fields.salesAccountId)
  const values = settle(fields)
  const { ids, scope } = await resolveItems(tx, items)
  const shares = prices(
    values.priceCents,
    items.map((i) => i.priceCents),
  )
  const [row] = await tx
    .insert(sale)
    .values({ ...values, scope })
    .returning()
  if (!row) throw new Error('sale was not saved')
  await insertParts(tx, row.id, ids, shares, true)
  await audit(tx, 'sale', row.id, 'created', {}, { ...row, items: await labels(tx, row.id) })
  return row.id
}

/** Items of a sale in a readable form for the change log. */
export async function labels(tx: Tx, saleId: string) {
  const rows = await tx
    .select({ number: item.number, title: item.title, priceCents: saleItem.priceCents })
    .from(saleItem)
    .innerJoin(item, eq(item.id, saleItem.itemId))
    .where(eq(saleItem.saleId, saleId))
    .orderBy(saleItem.position)
  return rows.map((r) => [`${r.number} ${r.title}`, r.priceCents])
}

async function lockSale(tx: Tx, id: string, version: number) {
  const [row] = await tx.select().from(sale).where(eq(sale.id, id)).for('update')
  if (!row) throw notFound()
  if (row.version !== version) throw new Problem(409, 'CHANGED_ELSEWHERE')
  return row
}

export async function updateSale(tx: Tx, id: string, input: z.output<typeof saleUpdateSchema>) {
  const { items, version, ...fields } = input
  const before = await lockSale(tx, id, version)
  await requireAccount(tx, fields.salesAccountId)
  const values = settle({ ...fields, status: before.status })
  const itemsBefore = await labels(tx, id)
  const own = (await itemsOfSale(tx, id)).map((p) => p.itemId)
  const resolved = await resolveItems(tx, items, own)
  const shares = prices(
    values.priceCents,
    items.map((i) => i.priceCents),
  )
  await tx.delete(saleItem).where(eq(saleItem.saleId, id))
  await insertParts(tx, id, resolved.ids, shares, isActive(before.status))
  // An ended sale keeps what it was, even if its item has changed since then.
  const after = { ...values, scope: isActive(before.status) ? resolved.scope : before.scope }
  await tx
    .update(sale)
    .set({ ...after, ...touched, version: version + 1 })
    .where(eq(sale.id, id))
  const itemsAfter = await labels(tx, id)
  await audit(tx, 'sale', id, 'updated', { ...before, items: itemsBefore }, { ...after, items: itemsAfter })
}

export async function setSaleStatus(tx: Tx, id: string, input: z.output<typeof saleStatusSchema>) {
  const before = await lockSale(tx, id, input.version)
  const { version, status, date, ...given } = input
  const field = dateField(status)
  const values = settle({
    ...before,
    ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)),
    status,
    ...(field ? { [field]: date } : {}),
    ...(given.refundCents ? { refundOn: date } : {}),
  })
  const parts = await itemsOfSale(tx, id)
  const active = isActive(status)
  if (active && !isActive(before.status)) {
    // While the sale was over, its items may have been sent back or changed to private.
    const items = parts.map((p) => ({ itemId: p.itemId, priceCents: null }))
    values.scope = (await resolveItems(tx, items)).scope
  }
  const old = parts.map((p) => p.priceCents)
  const keep = values.priceCents !== null && allocate(values.priceCents, old) !== null
  const shares = prices(values.priceCents, keep ? old : old.map(() => null))
  await whileAvailable(async () => {
    for (const [i, part] of parts.entries()) {
      const priceCents = shares[i] ?? null
      if (part.priceCents === priceCents && part.active === active) continue
      await tx.update(saleItem).set({ priceCents, active }).where(eq(saleItem.id, part.id))
    }
  })
  const { createdAt: _c, updatedAt: _u, id: _i, version: _v, ...after } = values
  await tx
    .update(sale)
    .set({ ...after, ...touched, version: version + 1 })
    .where(eq(sale.id, id))
  const action =
    nextSaleStatus(before.status) === status || saleEnds(status) ? 'status_changed' : 'status_corrected'
  await audit(tx, 'sale', id, action, before, after)
}
const saleEnds = (status: SaleStatus) => !isActive(status) || status === 'lost'

/** Moves several sales to their next status. Either all of them change or none. */
export async function advanceSales(tx: Tx, input: z.output<typeof saleBulkSchema>) {
  // A fixed order keeps two requests from waiting for each other.
  const sales = input.sales.toSorted((a, b) => a.id.localeCompare(b.id))
  for (const { id, version } of sales) {
    const before = await lockSale(tx, id, version)
    if (nextSaleStatus(before.status) !== input.status) throw new Problem(409, 'DIFFERENT_STATUS')
    await setSaleStatus(tx, id, {
      status: input.status,
      date: input.date,
      version,
      ...(input.status === 'completed'
        ? {
            creditedCents: (before.priceCents ?? 0) + before.shippingChargedCents - (before.refundCents ?? 0),
          }
        : {}),
    })
  }
}

export async function changeSaleScope(tx: Tx, id: string, input: z.output<typeof scopeChangeSchema>) {
  const before = await lockSale(tx, id, input.version)
  if (before.scope === input.scope) return
  const parts = await itemsOfSale(tx, id)
  // An ended sale is history. Its items may already be part of another one.
  if (!isActive(before.status)) throw new Problem(409, 'SALE_ENDED')
  const items = await tx
    .select()
    .from(item)
    .where(
      inArray(
        item.id,
        parts.map((p) => p.itemId),
      ),
    )
    .for('update')
  const noOrigin = items.filter((row) => !row.purchaseId)
  const values =
    input.valueCents === null || noOrigin.length === 0 ? [] : splitEqually(input.valueCents, noOrigin.length)
  for (const row of items) {
    await setItemScope(tx, row, input.scope, input.reason, values[noOrigin.indexOf(row)] ?? null)
  }
  await tx
    .update(sale)
    .set({ scope: input.scope, ...touched, version: input.version + 1 })
    .where(eq(sale.id, id))
  await audit(tx, 'sale', id, 'scope_changed', before, { scope: input.scope }, input.reason)
}
