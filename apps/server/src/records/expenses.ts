import type {
  ExpenseDetail,
  ExpensePage,
  expenseCancelSchema,
  expenseCreateSchema,
  expenseQuerySchema,
  expenseUpdateSchema,
} from '@vw/shared'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { attachment, expense } from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'
import { attachmentsOf } from './files.ts'
import { contains, totals, touched } from './items.ts'

// Written out, because Drizzle leaves out the table name and the column would then belong to the file.
const noReceipt = sql<boolean>`("expense"."cancel_reason" is null and not exists (
  select 1 from ${attachment} a where a.expense_id = "expense"."id" and a.voided_at is null
  and a.kind in ('receipt', 'invoice', 'self_issued_receipt')))`
const yearOf = sql<number>`extract(year from ${expense.paidOn})::int`

const rowFields = {
  id: expense.id,
  version: expense.version,
  description: expense.description,
  category: expense.category,
  paidOn: expense.paidOn,
  amountCents: expense.amountCents,
  supplierName: expense.supplierName,
  cancelReason: expense.cancelReason,
  missingReceipt: noReceipt,
}

export async function listExpenses(db: Db, query: z.output<typeof expenseQuerySchema>): Promise<ExpensePage> {
  const filter = and(
    query.q
      ? sql`concat_ws(' ', ${expense.description}, ${expense.supplierName}, ${expense.externalId}, ${expense.notes})
          ilike ${contains(query.q)}`
      : undefined,
    query.year ? sql`${yearOf} = ${query.year}` : undefined,
    query.missing ? noReceipt : undefined,
  )
  const chosen = and(filter, query.category ? eq(expense.category, query.category) : undefined)
  const [rows, groups, [sum], years] = await Promise.all([
    db
      .select(rowFields)
      .from(expense)
      .where(chosen)
      .orderBy(desc(expense.paidOn), desc(expense.createdAt), expense.id)
      .limit(query.limit)
      .offset(query.offset),
    db
      .select({ key: expense.category, n: sql<number>`count(*)::int` })
      .from(expense)
      .where(filter)
      .groupBy(expense.category),
    db
      .select({ cents: sql<string>`coalesce(sum(${expense.amountCents}), 0)` })
      .from(expense)
      .where(and(chosen, isNull(expense.cancelReason))),
    db.selectDistinct({ year: yearOf }).from(expense).orderBy(desc(yearOf)),
  ])
  return {
    rows,
    ...totals(groups, query.category),
    sumCents: Number(sum?.cents ?? 0),
    years: years.map((y) => y.year),
  }
}

export async function getExpense(db: Db, id: string): Promise<ExpenseDetail> {
  const [[row], attachments] = await Promise.all([
    db
      .select({
        ...rowFields,
        inputVatCents: expense.inputVatCents,
        externalId: expense.externalId,
        paymentMethod: expense.paymentMethod,
        notes: expense.notes,
      })
      .from(expense)
      .where(eq(expense.id, id)),
    attachmentsOf(db, 'expense', id),
  ])
  if (!row) throw notFound()
  return { ...row, attachments }
}

export async function createExpense(tx: Tx, input: z.output<typeof expenseCreateSchema>) {
  const [row] = await tx.insert(expense).values(input).returning()
  if (!row) throw new Error('expense was not saved')
  await audit(tx, 'expense', row.id, 'created', {}, row)
  return row.id
}

/** A cancelled expense stays as it is. */
async function lock(tx: Tx, id: string, version: number) {
  const [row] = await tx.select().from(expense).where(eq(expense.id, id)).for('update')
  if (!row) throw notFound()
  if (row.version !== version) throw new Problem(409, 'CHANGED_ELSEWHERE')
  if (row.cancelReason) throw new Problem(409, 'EXPENSE_CANCELLED')
  return row
}

export async function updateExpense(tx: Tx, id: string, input: z.output<typeof expenseUpdateSchema>) {
  const { version, ...values } = input
  const before = await lock(tx, id, version)
  await tx
    .update(expense)
    .set({ ...values, ...touched, version: version + 1 })
    .where(eq(expense.id, id))
  await audit(tx, 'expense', id, 'updated', before, values)
}

export async function cancelExpense(tx: Tx, id: string, input: z.output<typeof expenseCancelSchema>) {
  await lock(tx, id, input.version)
  await tx
    .update(expense)
    .set({ cancelReason: input.reason, ...touched, version: input.version + 1 })
    .where(eq(expense.id, id))
  await audit(tx, 'expense', id, 'cancelled', { valid: true }, { valid: false }, input.reason)
}
