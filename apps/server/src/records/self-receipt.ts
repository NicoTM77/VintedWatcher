import { Readable } from 'node:stream'
import type {
  BuyerDetails,
  PaymentMethod,
  PurchaseSource,
  SupplierVatType,
  selfReceiptSchema,
} from '@vw/shared'
import { asc, eq } from 'drizzle-orm'
import type { z } from 'zod'
import type { Db } from '../db/index.ts'
import { item, purchase, settings } from '../db/schema.ts'
import { fontFile } from '../fonts.ts'
import { Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'
import type { FileStore } from './files.ts'
import { touched } from './items.ts'
import { lockPurchase, totalOf } from './purchases.ts'

// The document is for German tax records, so its words do not follow the language of the interface.
const sources: Record<PurchaseSource, string> = {
  vinted: 'Vinted',
  ebay: 'eBay',
  classifieds: 'Kleinanzeigen',
  local: 'Flohmarkt',
  private_stock: 'Eigener Privatbesitz',
  other: 'Sonstige',
}
const sellers: Record<SupplierVatType, string> = {
  unknown: 'Nicht bekannt',
  private: 'Privatperson',
  small_business: 'Kleinunternehmer',
  margin_scheme: 'Händler mit Differenzbesteuerung',
  vat_invoice: 'Unternehmen, regelbesteuert',
}
const payments: Record<PaymentMethod, string> = {
  balance: 'Guthaben auf der Plattform',
  paypal: 'PayPal',
  card: 'Kredit- oder Debitkarte',
  mobile_pay: 'Apple Pay oder Google Pay',
  klarna: 'Klarna',
  bank_transfer: 'Überweisung',
  cash: 'Bar',
  other: 'Andere',
}
const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const money = (cents: number) => euro.format(cents / 100)
const day = (value: string | null) => (value ? value.split('-').reverse().join('.') : null)

type Input = z.output<typeof selfReceiptSchema>
type Purchase = typeof purchase.$inferSelect
type Style = 'plain' | 'total' | 'box'

const DARK = '#14545c'
const LINE = '#cfdddc'
const LEFT = 50
const WIDTH = 495
const VALUE = 175
const BOTTOM = 790

/** Draws the Eigenbeleg. Long texts make a row higher, and a full page continues on the next one. */
export async function drawSelfReceipt(p: Purchase, items: string[], input: Input): Promise<Buffer> {
  // Loaded on first use, because most of the time nobody creates a PDF.
  const { default: PDFDocument } = await import('pdfkit')
  const regular = fontFile('DejaVuSans')
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 45, bottom: 30, left: LEFT, right: 50 },
    font: regular,
    info: { Title: `Eigenbeleg ${input.number}`, Creator: 'VintedWatcher' },
  })
  doc.registerFont('regular', regular).registerFont('bold', fontFile('DejaVuSans-Bold'))
  const chunks: Buffer[] = []
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  let y = 45
  const room = (height: number) => {
    if (y + height <= BOTTOM) return
    doc.addPage()
    y = 45
  }
  const section = (title: string) => {
    room(50)
    doc.rect(LEFT, y, WIDTH, 17).fill(DARK)
    doc
      .font('bold')
      .fontSize(8.5)
      .fillColor('white')
      .text(title, LEFT + 5, y + 4)
    y += 17
  }
  const row = (label: string, value: string | null, style: Style = 'plain') => {
    const text = value || '–'
    doc.font(style === 'total' ? 'bold' : 'regular').fontSize(8.5)
    const options = { width: WIDTH - VALUE - 10, lineGap: 1.5 }
    const height = Math.max(doc.heightOfString(text, options) + 9, style === 'box' ? 34 : 20)
    room(height)
    if (style === 'total') doc.rect(LEFT, y, WIDTH, height).fill('#e5efee')
    if (style === 'box') doc.rect(LEFT + VALUE, y, WIDTH - VALUE, height).fill('#eff2f1')
    doc.fillColor('black').text(label, LEFT + 5, y + 5, { width: VALUE - 10 })
    doc.text(text, LEFT + VALUE + 5, y + 5, options)
    y += height
    doc
      .moveTo(LEFT, y)
      .lineTo(LEFT + WIDTH, y)
      .lineWidth(0.7)
      .strokeColor(LINE)
      .stroke()
  }

  doc.font('bold').fontSize(15).fillColor(DARK).text('Eigenbeleg für Wareneinkauf', LEFT, y)
  y += 23
  doc
    .moveTo(LEFT, y)
    .lineTo(LEFT + WIDTH, y)
    .lineWidth(1.2)
    .strokeColor(DARK)
    .stroke()
  y += 8
  row('Belegnummer', input.number)
  y += 8
  section('Käufer / Unternehmen')
  row('Firma / Name', input.buyerName)
  row('Anschrift', input.buyerAddress)
  row('Bezugsquelle', sources[p.source])
  section('Einkauf und Lieferant')
  row('Kaufdatum', day(p.orderedOn))
  row('Wareneingang', day(p.receivedOn))
  row('Verkäufer / Name', p.supplierName)
  row('Verkäuferanschrift', p.supplierAddress)
  row('Konto / Verkäufername', p.supplierUsername)
  row('Verkäufertyp', sellers[p.supplierVatType])
  // One row each, so that a large bundle can continue on the next page.
  for (const [i, title] of items.entries()) row(i === 0 ? 'Artikel' : '', title)
  row('Transaktionsnummer', p.externalId)
  row('Zahlungsart', p.paymentMethod && payments[p.paymentMethod])
  row('Belegverweis', input.reference)
  row('Flohmarkt / Ort', p.place)
  section('Kaufbetrag und Nebenkosten')
  row('Warenpreis', money(p.goodsCents ?? 0))
  row('Versand an Verkäufer', money(p.sellerShippingCents))
  row('Versand an Dritte', money(p.shippingCents))
  row('Käuferschutz', money(p.feeCents))
  row('Weitere EK-Kosten', money(p.otherCents))
  row('Gesamtkosten Einkauf', money(totalOf(p) ?? 0), 'total')
  row('Belegart', 'Eigenbeleg')
  row('Grund für Eigenbeleg', input.reason, 'box')
  row('Anlagen', input.enclosures, 'box')

  // The closing part stays together on one page.
  room(95)
  doc
    .font('regular')
    .fontSize(8.5)
    .fillColor('black')
    .text(
      'Der Eigenbeleg dokumentiert den Geschäftsvorfall. Er ersetzt keine zum Vorsteuerabzug erforderliche Rechnung.',
      LEFT + 5,
      y + 10,
      { width: WIDTH - 10 },
    )
  y += 36
  doc.text('Erstellt am / Ort:', LEFT + 5, y)
  doc.text(`${day(input.issuedOn)}, ${input.issuedAt}`, LEFT + VALUE + 5, y, { width: WIDTH - VALUE - 10 })
  y += 40
  doc.text('Unterschrift:', LEFT + 5, y)
  doc
    .moveTo(LEFT + VALUE, y + 12)
    .lineTo(LEFT + WIDTH, y + 12)
    .lineWidth(1)
    .strokeColor(DARK)
    .stroke()
  doc.end()
  return finished
}

/** Saves the details in the purchase, draws the document from it and stores it with the other files. */
export async function createSelfReceipt(tx: Tx, files: FileStore, id: string, input: Input) {
  const before = await lockPurchase(tx, id, input.version)
  if (before.goodsCents === null) throw new Problem(409, 'PURCHASE_PRICE_MISSING')
  const { supplierVatType, supplierName, supplierAddress, supplierUsername } = input
  const { place, paymentMethod, externalId } = input
  const changes = {
    supplierVatType,
    supplierName,
    supplierAddress,
    supplierUsername,
    place,
    paymentMethod,
    externalId,
  }
  await tx
    .update(purchase)
    .set({ ...changes, ...touched, version: before.version + 1 })
    .where(eq(purchase.id, id))
  await audit(tx, 'purchase', id, 'updated', before, changes)

  const { buyerName, buyerAddress, issuedAt } = input
  const buyer = { buyerName, buyerAddress, issuedAt }
  await tx.insert(settings).values(buyer).onConflictDoUpdate({ target: settings.id, set: buyer })

  const items = await tx
    .select({ number: item.number, title: item.title, scope: item.scope })
    .from(item)
    .where(eq(item.purchaseId, id))
    .orderBy(asc(item.position), asc(item.number))
  const titles = items.map((i) => `${i.number} ${i.title}${i.scope === 'private' ? ' (privat)' : ''}`)
  const pdf = await drawSelfReceipt({ ...before, ...changes }, titles, input)
  const name = `Eigenbeleg ${input.number}.pdf`
  return files.save(tx, Readable.from([pdf]), {
    owner: 'purchase',
    ownerId: id,
    kind: 'self_issued_receipt',
    name,
  })
}

export async function lastBuyer(db: Db): Promise<BuyerDetails> {
  const [row] = await db.select().from(settings)
  return {
    buyerName: row?.buyerName ?? '',
    buyerAddress: row?.buyerAddress ?? '',
    issuedAt: row?.issuedAt ?? '',
  }
}
