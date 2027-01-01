import { setImmediate } from 'node:timers/promises'
import { german, type TableRow, today } from '@vw/shared'
import { fontFile } from '../fonts.ts'
import { germanDay, notesOf, sourceOf } from './export-words.ts'

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const c = german.columns
type Lines = (string | null | undefined | false)[]
/** A line with the name of the value. Empty values are left out. */
const named = (label: string, value: string | null | undefined) => value && `${label}: ${value}`
const day = (value: string | null | undefined) => value && germanDay(value)
const money = (cents: number | null | undefined) =>
  cents === null || cents === undefined ? null : euro.format(cents / 100)
const extra = (cents: number | null | undefined) => (cents ? money(cents) : null)
const shorten = (value: string | null, max: number) =>
  value && value.length > max ? `${value.slice(0, max).toWellFormed()} …` : value

/** All columns of the table, grouped so that they fit on A4 and stay readable. */
const columns: {
  label: string
  width: number
  bold?: (r: TableRow) => string
  lines: (r: TableRow) => Lines
}[] = [
  { label: 'Artikel-Nr.', width: 66, bold: (r) => r.item.number, lines: () => [] },
  {
    label: c.purchase,
    width: 96,
    lines: (r) => [
      named('Datum', day(r.purchase?.orderedOn)),
      named('Eingang', day(r.purchase?.receivedOn)),
      sourceOf(r),
    ],
  },
  {
    label: 'Verkäufer',
    width: 124,
    lines: ({ purchase: p }) =>
      p
        ? [
            p.supplierName,
            shorten(p.supplierAddress, 250),
            named('Konto', p.supplierUsername),
            german.vatTypes[p.supplierVatType],
          ]
        : [],
  },
  {
    label: c.description,
    width: 138,
    bold: (r) => r.item.title,
    lines: (r) => [shorten(r.item.description, 250)],
  },
  {
    label: 'Nummer, Beleg, Zahlung',
    width: 104,
    lines: ({ purchase: p }) => [
      p?.externalId,
      ...new Set(p?.files.map((f) => german.kinds[f.kind])),
      p?.paymentMethod && german.paymentMethods[p.paymentMethod],
    ],
  },
  {
    label: 'Einkaufskosten',
    width: 104,
    lines: ({ purchase: p }) => [
      named('Ware', money(p?.goodsCents)),
      named('Versand', extra(p?.shippingCents)),
      named('Käuferschutz', extra(p?.feeCents)),
      named('Weitere', extra(p?.otherCents)),
      named(german.refund, extra(p?.refundCents)),
    ],
  },
  {
    label: c.sale,
    width: 84,
    bold: (r) => money(r.sale?.priceCents) ?? '',
    lines: ({ sale: s }) => [day(s?.soldOn), ...new Set(s?.files.map((f) => german.kinds[f.kind]))],
  },
  { label: c.tags, width: 84, lines: notesOf },
]

const LEFT = 28
const TOP = 28
const WIDTH = columns.reduce((sum, col) => sum + col.width, 0)
const BOTTOM = 595 - 40
const PAD = 4
const SIZE = 7

/** The table as a document on A4 in landscape, with the head repeated on every page. */
export async function drawTable(rows: TableRow[], filters: string[]): Promise<Buffer> {
  // Loaded on first use, because most of the time nobody creates a PDF.
  const { default: PDFDocument } = await import('pdfkit')
  // Fonts are named by their file. With registered names the library would read the file every time.
  const regular = fontFile('DejaVuSans')
  const strong = fontFile('DejaVuSans-Bold')
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 0,
    // Otherwise it looks for its own fonts, which are not part of the finished program.
    font: regular,
    lang: 'de-DE',
    info: { Title: `VintedWatcher: ${german.table}`, Producer: 'VintedWatcher', Creator: 'VintedWatcher' },
  })
  const chunks: Buffer[] = []
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  doc.font(strong).fontSize(14).text('Einkäufe und Verkäufe', LEFT, TOP)
  const about = [`Stand ${germanDay(today())}`, `${rows.length} Artikel`, ...filters]
  doc
    .font(regular)
    .fontSize(8)
    .text(about.join(' · '), LEFT, TOP + 20, { width: WIDTH })
  let y = doc.y + 8

  // Pages are finished one by one instead of being kept, because memory is short. The total number of
  // pages is therefore not known yet.
  let page = 1
  const foot = () =>
    doc
      .font(regular)
      .fontSize(SIZE)
      .fillColor('black')
      .text(`Seite ${page}`, LEFT, BOTTOM + 12, { width: WIDTH, align: 'right' })
  foot()

  const head = () => {
    doc.rect(LEFT, y, WIDTH, 24).fill('#e7e5e4')
    doc.fillColor('black').font(strong).fontSize(SIZE)
    let x = LEFT
    for (const col of columns) {
      doc.text(col.label, x + PAD, y + PAD, { width: col.width - 2 * PAD })
      x += col.width
    }
    y += 24
  }
  head()
  for (const [n, row] of rows.entries()) {
    // Lets the app answer other requests in between.
    if (n % 20 === 0) await setImmediate()
    // The library remembers the shape of every word, which is fast but would fill the memory.
    if (n % 200 === 0) {
      for (const font of [regular, strong])
        (doc.font(font) as unknown as { _font: { layoutCache?: object } })._font.layoutCache = {}
    }
    const cells = columns.map((col) => {
      const width = col.width - 2 * PAD
      const bold = col.bold?.(row) ?? ''
      const text = col.lines(row).filter(Boolean).join('\n')
      const boldHeight = bold ? doc.font(strong).fontSize(SIZE).heightOfString(bold, { width }) : 0
      const height = text ? doc.font(regular).fontSize(SIZE).heightOfString(text, { width }) : 0
      return { bold, text, boldHeight, height: boldHeight + height, width }
    })
    const height = Math.max(...cells.map((cell) => cell.height)) + 2 * PAD
    if (y + height > BOTTOM) {
      doc.addPage()
      page += 1
      foot()
      y = TOP
      head()
    }
    let x = LEFT
    for (const [i, { bold, text, boldHeight, width }] of cells.entries()) {
      if (bold) doc.font(strong).text(bold, x + PAD, y + PAD, { width })
      if (text) doc.font(regular).text(text, x + PAD, y + PAD + boldHeight, { width })
      x += columns[i]?.width ?? 0
    }
    y += height
    doc
      .moveTo(LEFT, y)
      .lineTo(LEFT + WIDTH, y)
      .lineWidth(0.5)
      .strokeColor('#d6d3d1')
      .stroke()
  }

  doc.end()
  return finished
}
