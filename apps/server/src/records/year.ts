import { type MonthFigures, today, type YearFigures } from '@vw/shared'
import { and, eq, or, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { item, itemTrade, purchase, sale, saleItem } from '../db/schema.ts'
import { gaps } from './purchases.ts'

const sold = sql`${itemTrade.soldCents}`
/** The margin scheme is only possible if the seller did not charge VAT. */
const margin = sql`case when ${purchase.supplierVatType} in ('private', 'small_business', 'margin_scheme')
  then greatest(${sold} - ${itemTrade.boughtCents}, 0) end`
/** VAT that is contained in a gross amount. */
const contained = (gross: typeof sold) => sql`(${gross}) - round((${gross}) / 1.19)`
/** VAT of a sold item. Empty as long as something is missing. */
const vat = sql`case ${sale.vatType} when 'small_business' then 0
  when 'standard' then ${contained(sold)} when 'margin' then ${contained(margin)} end`
const inputVat = sql`case when ${sale.vatType} in ('standard', 'margin')
  then coalesce(${itemTrade.inputVatCents}, 0) else 0 end`
const result = sql`${sold} - ${itemTrade.costCents} - (${vat}) + ${inputVat}`

const monthOf = (column: typeof sale.soldOn | typeof purchase.orderedOn) =>
  sql<number>`extract(month from ${column})::int`
const inYear = (column: typeof sale.soldOn | typeof purchase.orderedOn, year: number) =>
  sql`${column} between ${`${year}-01-01`} and ${`${year}-12-31`}`
const sum = (value: typeof sold) => sql<number>`coalesce(sum(${value}), 0)::float8`

const none: MonthFigures = {
  boughtCents: 0,
  soldCents: 0,
  soldCount: 0,
  vatCents: 0,
  inputVatCents: 0,
  resultCents: 0,
  openCount: 0,
}

/** What the business bought and sold in a year, month by month. Private items are left out. */
export async function yearFigures(db: Db, year: number): Promise<YearFigures> {
  const business = eq(item.scope, 'business')
  const [bought, sales, [hints], used] = await Promise.all([
    db
      .select({ month: monthOf(purchase.orderedOn), boughtCents: sum(sql`${itemTrade.costCents}`) })
      .from(item)
      .innerJoin(purchase, eq(purchase.id, item.purchaseId))
      .innerJoin(itemTrade, eq(itemTrade.itemId, item.id))
      .where(
        and(
          business,
          inYear(purchase.orderedOn, year),
          sql`${purchase.status} not in ('cancelled', 'returned')`,
        ),
      )
      .groupBy(sql`1`),
    db
      .select({
        month: monthOf(sale.soldOn),
        soldCents: sum(sold),
        soldCount: sql<number>`count(*)::int`,
        vatCents: sum(vat),
        inputVatCents: sum(inputVat),
        resultCents: sum(result),
        openCount: sql<number>`count(*) filter (where (${result}) is null)::int`,
      })
      .from(item)
      .innerJoin(itemTrade, eq(itemTrade.itemId, item.id))
      .innerJoin(sale, eq(sale.id, itemTrade.saleId))
      .leftJoin(purchase, eq(purchase.id, item.purchaseId))
      .where(and(business, sql`${sold} is not null`, inYear(sale.soldOn, year)))
      .groupBy(sql`1`),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(item)
      .innerJoin(itemTrade, eq(itemTrade.itemId, item.id))
      .leftJoin(purchase, eq(purchase.id, item.purchaseId))
      .leftJoin(sale, eq(sale.id, itemTrade.saleId))
      .where(
        and(
          business,
          or(
            gaps.receipt,
            gaps.supplier,
            gaps.price,
            sql`(${item.purchaseId} is null and ${item.noPurchase} is null)`,
            sql`(${sold} is not null and (${result}) is null)`,
          ),
        ),
      ),
    db
      .select({ year: sql<number>`extract(year from ${purchase.orderedOn})::int` })
      .from(purchase)
      .union(
        db
          .select({ year: sql<number>`extract(year from ${sale.soldOn})::int` })
          .from(sale)
          .innerJoin(saleItem, and(eq(saleItem.saleId, sale.id), eq(saleItem.active, true)))
          .where(sql`${sale.soldOn} is not null`),
      ),
  ])
  const months = Array.from({ length: 12 }, (_, i) => {
    const { month: _b, ...costs } = bought.find((row) => row.month === i + 1) ?? { month: 0 }
    const { month: _s, ...earned } = sales.find((row) => row.month === i + 1) ?? { month: 0 }
    return { ...none, ...costs, ...earned }
  })
  const total = { ...none }
  for (const month of months)
    for (const key of Object.keys(none) as (keyof MonthFigures)[]) total[key] += month[key]
  const years = new Set([Number(today().slice(0, 4)), year, ...used.map((row) => row.year)])
  return { year, years: [...years].sort((a, b) => b - a), months, total, hints: hints?.n ?? 0 }
}
