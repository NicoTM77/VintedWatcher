import {
  type ExportFormat,
  german,
  type ProofFile,
  type TableRow,
  type tableExportSchema,
  today,
} from '@vw/shared'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { drawTable } from './export-pdf.ts'
import { germanDay, notesOf, sourceOf } from './export-words.ts'
import { type Column, createXlsx } from './export-xlsx.ts'
import { listTable } from './table.ts'

const c = german.columns
const kindsOf = (files: ProofFile[] | undefined) =>
  [...new Set((files ?? []).map((f) => german.kinds[f.kind]))].join(', ')

/** The columns of the table, in the same order. Only refunds have a column of their own here. */
const columns: Column<TableRow>[] = [
  { label: c.number, width: 14, text: (r) => r.item.number },
  { label: c.orderedOn, width: 12, day: (r) => r.purchase?.orderedOn },
  { label: c.receivedOn, width: 14, day: (r) => r.purchase?.receivedOn },
  { label: c.source, width: 18, text: sourceOf },
  { label: c.supplierName, width: 24, text: (r) => r.purchase?.supplierName },
  { label: c.supplierAddress, width: 28, text: (r) => r.purchase?.supplierAddress },
  { label: c.supplierUsername, width: 22, text: (r) => r.purchase?.supplierUsername },
  {
    label: c.supplierVatType,
    width: 22,
    text: (r) => r.purchase && german.vatTypes[r.purchase.supplierVatType],
  },
  {
    label: c.description,
    width: 44,
    text: (r) => [r.item.title, r.item.description].filter(Boolean).join('\n'),
  },
  { label: c.externalId, width: 24, text: (r) => r.purchase?.externalId },
  { label: c.proof, width: 24, text: (r) => kindsOf(r.purchase?.files) },
  {
    label: german.paymentMethod,
    width: 22,
    text: (r) => r.purchase?.paymentMethod && german.paymentMethods[r.purchase.paymentMethod],
  },
  { label: c.goods, width: 13, cents: (r) => r.purchase?.goodsCents },
  { label: c.shipping, width: 14, cents: (r) => r.purchase?.shippingCents },
  { label: c.fee, width: 13, cents: (r) => r.purchase?.feeCents },
  { label: c.other, width: 15, cents: (r) => r.purchase?.otherCents },
  { label: german.refund, width: 13, cents: (r) => r.purchase?.refundCents || null },
  { label: c.soldOn, width: 14, day: (r) => r.sale?.soldOn },
  { label: `${c.saleProof} (${c.sale})`, width: 24, text: (r) => kindsOf(r.sale?.files) },
  { label: c.price, width: 14, cents: (r) => r.sale?.priceCents },
  { label: c.tags, width: 44, text: (r) => notesOf(r).join(', ') },
]

/**
 * Text for a cell of a CSV file. Names and titles come from strangers, and a spreadsheet would run a
 * text that starts like a formula. The apostrophe prevents that.
 */
function csvText(value: string) {
  const line = value.replace(/\s*\r?\n\s*/g, ', ')
  const safe = /^[\s]*[=+\-@\t\r]/.test(line) ? `'${line}` : line
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
/** With semicolons, decimal commas and a byte order mark, so that a German Excel opens it correctly. */
export function createCsv<T>(cols: Column<T>[], rows: T[]) {
  const cell = (col: Column<T>, row: T) => {
    if (col.cents) {
      const cents = col.cents(row)
      return typeof cents !== 'number' ? '' : (cents / 100).toFixed(2).replace('.', ',')
    }
    const day = col.day?.(row)
    return day ? germanDay(day) : csvText(col.text?.(row) || '')
  }
  const lines = [
    cols.map((col) => csvText(col.label)),
    ...rows.map((row) => cols.map((col) => cell(col, row))),
  ]
  return Buffer.from(`\ufeff${lines.map((l) => `${l.join(';')}\r\n`).join('')}`)
}

const BATCH = 1000
const types: Record<ExportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
}

let previous: Promise<unknown> = Promise.resolve()
/** One file at a time, because several large ones together could fill the memory. */
export function exportTable(db: Db, query: z.output<typeof tableExportSchema>) {
  const result = previous.then(() => createFile(db, query))
  previous = result.catch(() => {})
  return result
}

/** The whole table with the chosen filters, not only the part that is loaded on the screen. */
async function createFile(db: Db, query: z.output<typeof tableExportSchema>) {
  const { format, ...filters } = query
  const rows: TableRow[] = []
  for (;;) {
    const page = await listTable(db, { ...filters, limit: BATCH, offset: rows.length })
    rows.push(...page.rows)
    if (page.rows.length < BATCH) break
  }
  const chosen = [
    filters.q && `Suche „${filters.q}“`,
    filters.state && german.itemStates[filters.state],
    filters.scope && german.scopes[filters.scope],
  ].filter((v) => typeof v === 'string')
  const body =
    format === 'xlsx'
      ? createXlsx(german.table, columns, rows)
      : format === 'csv'
        ? createCsv(columns, rows)
        : await drawTable(rows, chosen)
  return { body, type: types[format], name: `VintedWatcher Tabelle ${today()}.${format}` }
}
