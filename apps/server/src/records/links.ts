import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { attachment, item, purchase, sale, saleItem, salesAccount } from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'
import { touched } from './items.ts'
import { labels, whileAvailable } from './sales.ts'

type Item = typeof item.$inferSelect

/** One sale per item that still has to be offered. */
export async function createDrafts(tx: Tx, items: Item[]) {
  const accounts = await tx.select().from(salesAccount).orderBy(asc(salesAccount.createdAt))
  const active = accounts.filter((a) => a.isActive)
  for (const { id, scope } of items) {
    const account = active.find((a) => a.defaultScope === scope) ?? active[0] ?? accounts[0]
    if (!account) throw new Problem(409, 'NO_ACCOUNT')
    const [row] = await tx
      .insert(sale)
      .values({ salesAccountId: account.id, scope, status: 'draft' })
      .returning()
    if (!row) throw new Error('sale was not saved')
    await tx.insert(saleItem).values({ saleId: row.id, itemId: id, active: true })
    await audit(tx, 'sale', row.id, 'created', {}, { ...row, items: await labels(tx, row.id) })
  }
}

/**
 * Removes the reminders to offer these items. Nothing was offered yet, so no record is lost.
 * A draft with files or with further items stays.
 */
export async function dropDrafts(tx: Tx, itemIds: string[]) {
  if (itemIds.length === 0) return
  const drafts = await tx
    .select({ sale })
    .from(sale)
    .innerJoin(saleItem, eq(saleItem.saleId, sale.id))
    .where(
      and(
        eq(sale.status, 'draft'),
        inArray(saleItem.itemId, itemIds),
        sql`(select count(*) from ${saleItem} si where si.sale_id = ${sale.id}) = 1`,
        sql`not exists (select 1 from ${attachment} a where a.sale_id = ${sale.id})`,
      ),
    )
  for (const { sale: row } of drafts) {
    const before = { ...row, items: await labels(tx, row.id) }
    const after = Object.fromEntries(Object.keys(before).map((key) => [key, null]))
    await audit(tx, 'sale', row.id, 'sale_removed', before, after)
    await tx.delete(saleItem).where(eq(saleItem.saleId, row.id))
    await tx.delete(sale).where(eq(sale.id, row.id))
  }
}

/**
 * An item that was only named in a sale turns out to be a bought one. The bought item takes its
 * place in every sale and gets its files and details. The other entry is then no longer needed.
 */
export async function linkItem(tx: Tx, namedId: string, boughtId: string) {
  if (namedId === boughtId) throw new Problem(400, 'INVALID_INPUT')
  const both = [namedId, boughtId]
  // Sales before items, in the same order as everywhere else.
  const ofBoth = tx.select({ id: saleItem.saleId }).from(saleItem).where(inArray(saleItem.itemId, both))
  await tx.select({ id: sale.id }).from(sale).where(inArray(sale.id, ofBoth)).orderBy(sale.id).for('update')
  const rows = await tx.select().from(item).where(inArray(item.id, both)).orderBy(item.id).for('update')
  const named = rows.find((r) => r.id === namedId)
  const bought = rows.find((r) => r.id === boughtId)
  if (!named || !bought) throw notFound()
  if (named.purchaseId) throw new Problem(409, 'HAS_PURCHASE')
  if (!bought.purchaseId) throw new Problem(409, 'NO_PURCHASE')
  if (named.scope !== bought.scope) throw new Problem(400, 'LINK_SCOPE')
  const [origin] = await tx
    .select({ status: purchase.status })
    .from(purchase)
    .where(eq(purchase.id, bought.purchaseId))
    .for('share')
  if (origin?.status === 'cancelled' || origin?.status === 'returned') throw new Problem(409, 'ITEM_GONE')

  await dropDrafts(tx, [boughtId])
  const sales = await tx.select({ id: saleItem.saleId }).from(saleItem).where(eq(saleItem.itemId, namedId))
  const before = new Map<string, unknown>()
  for (const { id } of sales) before.set(id, await labels(tx, id))
  await whileAvailable(() =>
    tx.update(saleItem).set({ itemId: boughtId }).where(eq(saleItem.itemId, namedId)),
  )
  for (const { id } of sales) {
    await tx
      .update(sale)
      .set({ ...touched, version: sql`${sale.version} + 1` })
      .where(eq(sale.id, id))
    await audit(tx, 'sale', id, 'linked', { items: before.get(id) }, { items: await labels(tx, id) })
  }

  await tx.update(attachment).set({ itemId: boughtId }).where(eq(attachment.itemId, namedId))
  const values = {
    description: bought.description ?? named.description,
    brand: bought.brand ?? named.brand,
    category: bought.category ?? named.category,
    size: bought.size ?? named.size,
    color: bought.color ?? named.color,
    condition: bought.condition ?? named.condition,
  }
  await tx
    .update(item)
    .set({ ...values, ...touched, version: bought.version + 1 })
    .where(eq(item.id, boughtId))
  const label = `${named.number} ${named.title}`
  await audit(tx, 'item', boughtId, 'linked', bought, { ...values, item: label })
  await audit(tx, 'item', namedId, 'linked', { item: label }, { item: `${bought.number} ${bought.title}` })
  await tx.delete(item).where(eq(item.id, namedId))
}
