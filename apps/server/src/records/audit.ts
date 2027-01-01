import type { AuditEntity, AuditEntry } from '@vw/shared'
import { desc, eq, inArray, or } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { attachment, auditLog, item, saleItem } from '../db/schema.ts'

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Values = Record<string, unknown>

const technical = new Set(['id', 'version', 'createdAt', 'updatedAt', 'path', 'thumbnailPath'])

/** Fields that differ, with their value before and after. */
export function diff(before: Values, after: Values) {
  const changes: Record<string, [unknown, unknown]> = {}
  for (const key of Object.keys(after)) {
    if (technical.has(key)) continue
    const [a, b] = [before[key] ?? null, after[key] ?? null]
    if (JSON.stringify(a) !== JSON.stringify(b)) changes[key] = [a, b]
  }
  return changes
}

/** Writes to the change log, in the same transaction as the change. Without a difference nothing is written. */
export async function audit(
  tx: Tx,
  entity: AuditEntity,
  entityId: string,
  action: string,
  before: Values,
  after: Values,
  reason: string | null = null,
) {
  const changes = diff(before, after)
  if (Object.keys(changes).length === 0) return
  await tx.insert(auditLog).values({ entity, entityId, action, changes, reason })
}

/** Changes of a record, including those of its items and files. */
export async function history(db: Db, entityId: string): Promise<AuditEntry[]> {
  const items = db.select({ id: item.id }).from(item).where(eq(item.purchaseId, entityId))
  const files = db
    .select({ id: attachment.id })
    .from(attachment)
    .where(
      or(
        eq(attachment.purchaseId, entityId),
        eq(attachment.saleId, entityId),
        eq(attachment.itemId, entityId),
        eq(attachment.expenseId, entityId),
      ),
    )
  const rows = await db
    .select()
    .from(auditLog)
    .where(
      or(
        eq(auditLog.entityId, entityId),
        inArray(auditLog.entityId, items),
        inArray(auditLog.entityId, files),
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(200)
  return rows.map(({ entityId: _, ...row }) => ({ ...row, id: String(row.id), at: row.at.toISOString() }))
}

export const itemsOfSale = (tx: Tx, saleId: string) =>
  tx.select().from(saleItem).where(eq(saleItem.saleId, saleId)).orderBy(saleItem.position)
