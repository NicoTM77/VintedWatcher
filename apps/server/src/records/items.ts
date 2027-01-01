import {
  type ItemDetail,
  type ItemRow,
  type ItemState,
  type itemCreateSchema,
  type itemQuerySchema,
  type itemUpdateSchema,
  type NoPurchase,
  type noPurchaseSchema,
  type Page,
  type Scope,
  type scopeChangeSchema,
  today,
} from '@vw/shared'
import { and, asc, desc, eq, type SQL, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import {
  attachment,
  item,
  itemCounter,
  itemTrade,
  purchase,
  sale,
  saleItem,
  salesAccount,
} from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'
import { attachmentsOf } from './files.ts'

/** Gives out readable stock numbers such as 2027-0042. */
export async function nextNumbers(tx: Tx, n: number): Promise<string[]> {
  const year = Number(today().slice(0, 4))
  const [row] = await tx
    .insert(itemCounter)
    .values({ year, last: n })
    .onConflictDoUpdate({ target: itemCounter.year, set: { last: sql`${itemCounter.last} + ${n}` } })
    .returning()
  const last = row?.last ?? n
  return Array.from({ length: n }, (_, i) => `${year}-${String(last - n + 1 + i).padStart(4, '0')}`)
}

/** Where an item is follows from its purchase and its active sale, so it cannot contradict them. */
const state = sql<ItemState>`case
  when ${purchase.status} in ('cancelled', 'returned') then 'gone'
  when ${sale.status} = 'lost' then 'lost'
  when ${sale.status} = 'offered' then 'offered'
  when ${sale.status} <> 'draft' then 'sold'
  when ${purchase.status} in ('ordered', 'shipped') then 'incoming'
  else 'stock' end`

const photo = sql<string | null>`(select a.id from ${attachment} a where a.item_id = ${item.id}
  and a.voided_at is null and a.thumbnail_path is not null order by a.created_at limit 1)`

const trade = (column: 'bought_cents' | 'sold_cents') =>
  sql<number | null>`(select ${sql.raw(`tr.${column}`)} from ${itemTrade} tr where tr.item_id = ${item.id})`

const rowFields = {
  id: item.id,
  version: item.version,
  number: item.number,
  title: item.title,
  brand: item.brand,
  size: item.size,
  scope: item.scope,
  state,
  costCents: item.costCents,
  purchaseId: item.purchaseId,
  noPurchase: item.noPurchase,
  boughtCents: trade('bought_cents'),
  saleId: sale.id,
  saleStatus: sale.status,
  soldCents: trade('sold_cents'),
  photoId: photo,
}

const selectItems = (db: Db | Tx) =>
  db
    .select(rowFields)
    .from(item)
    .leftJoin(purchase, eq(purchase.id, item.purchaseId))
    .leftJoin(saleItem, and(eq(saleItem.itemId, item.id), eq(saleItem.active, true)))
    .leftJoin(sale, eq(sale.id, saleItem.saleId))
    .$dynamic()

export const itemRows = (db: Db | Tx, where: SQL | undefined): Promise<ItemRow[]> =>
  selectItems(db).where(where).orderBy(asc(item.position), asc(item.number))

/** Pattern that finds a text anywhere. Characters with a special meaning are taken literally. */
export const contains = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`

export async function listItems(
  db: Db,
  query: z.output<typeof itemQuerySchema>,
): Promise<Page<ItemRow, ItemState>> {
  const filter = and(
    query.q
      ? sql`concat_ws(' ', ${item.number}, ${item.title}, ${item.brand}, ${item.size}, ${item.category},
          ${purchase.supplierName}, ${purchase.supplierUsername}, ${purchase.externalId}) ilike ${contains(query.q)}`
      : undefined,
    query.scope ? eq(item.scope, query.scope) : undefined,
    query.available ? sql`${state} in ('stock', 'incoming') and ${sale.id} is null` : undefined,
    query.linkable ? sql`${state} in ('stock', 'incoming') and ${item.purchaseId} is not null` : undefined,
    query.unlinked ? sql`${item.purchaseId} is null and ${item.noPurchase} is null` : undefined,
  )
  const counted = db.$with('counted').as(
    db
      .select({ state: state.as('state') })
      .from(item)
      .leftJoin(purchase, eq(purchase.id, item.purchaseId))
      .leftJoin(saleItem, and(eq(saleItem.itemId, item.id), eq(saleItem.active, true)))
      .leftJoin(sale, eq(sale.id, saleItem.saleId))
      .where(filter),
  )
  const [rows, groups] = await Promise.all([
    selectItems(db)
      .where(and(filter, query.state ? sql`${state} = ${query.state}` : undefined))
      .orderBy(desc(item.number))
      .limit(query.limit)
      .offset(query.offset),
    db
      .with(counted)
      .select({ key: counted.state, n: sql<number>`count(*)::int` })
      .from(counted)
      .groupBy(counted.state),
  ])
  return { rows, ...totals(groups, query.state) }
}

export function totals<K extends string>(groups: { key: K; n: number }[], selected: K | undefined) {
  const counts = Object.fromEntries(groups.map((g) => [g.key, g.n])) as Partial<Record<K, number>>
  const all = groups.reduce((sum, g) => sum + g.n, 0)
  return { counts, total: selected ? (counts[selected] ?? 0) : all }
}

export async function getItem(db: Db, id: string): Promise<ItemDetail> {
  const [[row], [more], sales, attachments] = await Promise.all([
    itemRows(db, eq(item.id, id)),
    db.select().from(item).where(eq(item.id, id)),
    db
      .select({
        id: sale.id,
        status: sale.status,
        accountName: salesAccount.name,
        priceCents: saleItem.priceCents,
      })
      .from(saleItem)
      .innerJoin(sale, eq(sale.id, saleItem.saleId))
      .innerJoin(salesAccount, eq(salesAccount.id, sale.salesAccountId))
      .where(eq(saleItem.itemId, id))
      .orderBy(desc(sale.createdAt)),
    attachmentsOf(db, 'item', id),
  ])
  if (!row || !more) throw notFound()
  const { version, description, category, color, condition } = more
  return { ...row, version, description, category, color, condition, sales, attachments }
}

export async function insertItem(
  tx: Tx,
  input: z.output<typeof itemCreateSchema> & { scope?: Scope; noPurchase?: NoPurchase | null },
) {
  const [number] = await nextNumbers(tx, 1)
  const [row] = await tx
    .insert(item)
    .values({ scope: 'private', ...input, number: number as string })
    .returning()
  if (!row) throw new Error('item was not saved')
  await audit(tx, 'item', row.id, 'created', {}, row)
  return row
}

export async function lockItem(tx: Tx, id: string, version?: number) {
  const [row] = await tx.select().from(item).where(eq(item.id, id)).for('update')
  if (!row) throw notFound()
  if (version !== undefined && row.version !== version) throw new Problem(409, 'CHANGED_ELSEWHERE')
  return row
}

export const touched = { updatedAt: sql`now()` }

export async function updateItem(tx: Tx, id: string, input: z.output<typeof itemUpdateSchema>) {
  const { version, ...values } = input
  const before = await lockItem(tx, id, version)
  await tx
    .update(item)
    .set({ ...values, ...touched, version: version + 1 })
    .where(eq(item.id, id))
  await audit(tx, 'item', id, 'updated', before, values)
}

export async function setItemScope(
  tx: Tx,
  before: typeof item.$inferSelect,
  scope: Scope,
  reason: string,
  valueCents: number | null = null,
) {
  if (before.scope === scope) return
  let { purchaseId, costCents } = before
  if (scope === 'business' && !purchaseId) {
    // Business goods need a record of where they came from, here the owner's private property.
    if (valueCents === null) throw new Problem(400, 'VALUE_MISSING')
    const day = today()
    const [origin] = await tx
      .insert(purchase)
      .values({
        source: 'private_stock',
        status: 'received',
        supplierVatType: 'private',
        orderedOn: day,
        receivedOn: day,
        goodsCents: valueCents,
      })
      .returning()
    if (!origin) throw new Error('purchase was not saved')
    await audit(tx, 'purchase', origin.id, 'created', {}, origin, reason)
    purchaseId = origin.id
    costCents = valueCents
  }
  const values = { scope, purchaseId, costCents, noPurchase: purchaseId ? null : before.noPurchase }
  await tx
    .update(item)
    .set({ ...values, ...touched, version: sql`${item.version} + 1` })
    .where(eq(item.id, before.id))
  await audit(tx, 'item', before.id, 'scope_changed', before, values, reason)
}

export async function changeItemScope(tx: Tx, id: string, input: z.output<typeof scopeChangeSchema>) {
  const before = await lockItem(tx, id, input.version)
  const [inSale] = await tx
    .select({ id: saleItem.id })
    .from(saleItem)
    .where(and(eq(saleItem.itemId, id), eq(saleItem.active, true)))
  // The sale and all its items must change together, which is done on the sale.
  if (inSale) throw new Problem(409, 'ITEM_IN_SALE')
  await setItemScope(tx, before, input.scope, input.reason, input.valueCents)
}

/** Records that an item was never bought, or takes that back. */
export async function setNoPurchase(tx: Tx, id: string, input: z.output<typeof noPurchaseSchema>) {
  const before = await lockItem(tx, id, input.version)
  if (before.purchaseId) throw new Problem(409, 'HAS_PURCHASE')
  const values = { noPurchase: input.noPurchase }
  await tx
    .update(item)
    .set({ ...values, ...touched, version: input.version + 1 })
    .where(eq(item.id, id))
  await audit(tx, 'item', id, 'updated', before, values)
}
