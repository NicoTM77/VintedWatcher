import {
  type ItemState,
  type itemQuerySchema,
  type Page,
  type ProofFile,
  purchaseProofs,
  saleProofs,
  splitByWeight,
  type TableRow,
} from '@vw/shared'
import { and, asc, inArray, isNull, or } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { attachment, item } from '../db/schema.ts'
import { listItems } from './items.ts'
import { purchasesById } from './purchases.ts'
import { salesOfItems } from './sales.ts'

/** Items with everything about their purchase and sale, a page at a time. */
export async function listTable(
  db: Db,
  query: z.output<typeof itemQuerySchema>,
): Promise<Page<TableRow, ItemState>> {
  const { rows, ...numbers } = await listItems(db, query)
  const ids = rows.map((r) => r.id)
  const purchaseIds = [...new Set(rows.flatMap((r) => (r.purchaseId ? [r.purchaseId] : [])))]
  if (ids.length === 0) return { rows: [], ...numbers }
  const [purchases, sales, details, siblings] = await Promise.all([
    purchasesById(db, purchaseIds),
    salesOfItems(db, ids),
    db.select({ id: item.id, description: item.description }).from(item).where(inArray(item.id, ids)),
    // All items of these purchases, because a share depends on the others.
    db
      .select({ id: item.id, purchaseId: item.purchaseId, costCents: item.costCents })
      .from(item)
      .where(inArray(item.purchaseId, purchaseIds))
      .orderBy(asc(item.position), asc(item.number)),
  ])
  const saleIds = [...new Set(sales.map((s) => s.id))]
  const files = await db
    .select()
    .from(attachment)
    .where(
      and(
        isNull(attachment.voidedAt),
        or(inArray(attachment.purchaseId, purchaseIds), inArray(attachment.saleId, saleIds)),
      ),
    )
    .orderBy(asc(attachment.createdAt))
  const filesOf = (owner: 'purchaseId' | 'saleId', id: string): ProofFile[] =>
    files
      .filter((f) => f[owner] === id)
      .filter((f) => (owner === 'purchaseId' ? purchaseProofs : saleProofs).includes(f.kind))
      .map((f) => ({ id: f.id, kind: f.kind, name: f.originalName }))

  const purchaseOf = new Map(purchases.map((p) => [p.id, p]))
  const saleOf = new Map(sales.map((s) => [s.itemId, s]))
  const descriptionOf = new Map(details.map((d) => [d.id, d.description]))

  const toRow = (row: (typeof rows)[number]): TableRow => {
    const p = row.purchaseId ? purchaseOf.get(row.purchaseId) : undefined
    const s = saleOf.get(row.id)
    const all = siblings.filter((i) => i.purchaseId === p?.id)
    const costs = all.map((i) => i.costCents)
    const share = (amount: number | null) =>
      amount === null || (costs.includes(null) && all.length > 1)
        ? null
        : (splitByWeight(
            amount,
            costs.map((c) => c ?? 0),
          )[all.findIndex((i) => i.id === row.id)] ?? null)
    return {
      id: row.id,
      item: { ...row, description: descriptionOf.get(row.id) ?? null },
      purchase: p
        ? {
            id: p.id,
            status: p.status,
            source: p.source,
            orderedOn: p.orderedOn,
            receivedOn: p.receivedOn,
            supplierName: p.supplierName,
            supplierAddress: p.supplierAddress,
            supplierUsername: p.supplierUsername,
            supplierVatType: p.supplierVatType,
            externalId: p.externalId,
            paymentMethod: p.paymentMethod,
            goodsCents: share(p.goodsCents),
            shippingCents: share(p.shippingCents + p.sellerShippingCents),
            feeCents: share(p.feeCents),
            otherCents: share(p.otherCents),
            refundCents: share(p.refundCents),
            // Nothing is required for the private items of a mixed bundle.
            missing: row.scope === 'business' ? p.missing : [],
            files: filesOf('purchaseId', p.id),
          }
        : null,
      sale: s
        ? {
            id: s.id,
            status: s.status,
            soldOn: s.soldOn,
            priceCents: s.priceCents,
            missingPurchase: s.missingPurchase,
            hasLabel: s.hasLabel,
            files: filesOf('saleId', s.id),
          }
        : null,
    }
  }
  return { rows: rows.map(toRow), ...numbers }
}
