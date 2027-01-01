import type { ExportFormat } from '@vw/shared'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { item } from '../src/db/schema.ts'
import { Client, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
  const purchase = await c.post('/api/v1/purchases', {
    source: 'ebay',
    status: 'received',
    orderedOn: '2026-03-01',
    receivedOn: '2026-03-04',
    goodsCents: 123_456,
    shippingCents: 500,
    supplierName: '=HYPERLINK("http://example.test")',
    supplierAddress: 'Musterweg 1\n12345 Musterstadt',
    supplierVatType: 'private',
    paymentMethod: 'paypal',
    items: [{ title: 'Kanne "alt"; <blau> & groß' }],
  })
  expect(purchase.status).toBe(201)
  const own = await c.post('/api/v1/items', { title: 'Eigene Vase', scope: 'private' })
  expect(own.status).toBe(201)
})
afterAll(() => t.close())

async function exported(format: ExportFormat, query = '') {
  const res = await c.get(`/api/v1/table/export?format=${format}${query}`)
  expect(res.status, res.raw.body.slice(0, 200)).toBe(200)
  expect(res.headers['content-disposition']).toMatch(
    new RegExp(`^attachment; filename="VintedWatcher Tabelle \\d{4}-\\d\\d-\\d\\d\\.${format}"$`),
  )
  return res.raw.rawPayload
}
const sheetOf = (file: Buffer) => strFromU8(unzipSync(file)['xl/worksheets/sheet1.xml'] as Uint8Array)

describe('export of the table', () => {
  it('needs a login and a known format', async () => {
    expect((await new Client(t).get('/api/v1/table/export?format=csv')).status).toBe(401)
    expect((await c.get('/api/v1/table/export?format=doc')).status).toBe(400)
  })

  it('writes a CSV that a German Excel understands and that cannot run formulas', async () => {
    const text = (await exported('csv')).toString()
    expect(text.startsWith('\ufeffArtikelnummer;Kaufdatum;Wareneingang;')).toBe(true)
    expect(text).toContain(';01.03.2026;04.03.2026;eBay;')
    expect(text).toContain(`;"'=HYPERLINK(""http://example.test"")";`)
    expect(text).toContain(';Musterweg 1, 12345 Musterstadt;')
    expect(text).toContain(';"Kanne ""alt""; <blau> & groß";')
    expect(text).toContain(';1234,56;5,00;')
    expect(text.trim().split('\r\n')).toHaveLength(3)
  })

  it('writes an Excel file with real dates and amounts', async () => {
    const sheet = sheetOf(await exported('xlsx'))
    // 1 March 2026 is day 46082 in Excel.
    expect(sheet).toMatch(/<c r="B\d" s="3"><v>46082<\/v><\/c>/)
    expect(sheet).toMatch(/<c r="M\d" s="4"><v>1234.56<\/v><\/c>/)
    expect(sheet).toContain('Kanne &quot;alt&quot;; &lt;blau&gt; &amp; groß')
    expect(sheet).toContain('>=HYPERLINK(&quot;http://example.test&quot;)<')
    expect(sheet).not.toContain('<f>')
  })

  it('writes a PDF', async () => {
    expect((await exported('pdf')).subarray(0, 5).toString()).toBe('%PDF-')
  })

  it('follows the filters', async () => {
    const own = (await exported('csv', '&scope=private')).toString()
    expect(own).toContain('Eigene Vase')
    expect(own).not.toContain('Kanne')
    expect((await exported('csv', '&q=kanne')).toString()).not.toContain('Eigene Vase')
    for (const format of ['csv', 'xlsx', 'pdf'] as const) await exported(format, '&q=nichtvorhanden')
  })

  it('contains every item, not only the first page', async () => {
    const many = Array.from({ length: 1100 }, (_, i) => ({
      number: `T-${i}`,
      title: `Menge ${i}`,
      scope: 'business',
    }))
    await t.db.insert(item).values(many as (typeof item.$inferInsert)[])
    const numbers = (await exported('csv', '&q=menge')).toString().match(/^T-\d+/gm)
    expect(new Set(numbers).size).toBe(1100)
    expect(numbers).toHaveLength(1100)
    expect(sheetOf(await exported('xlsx', '&q=menge')).match(/<row /g)).toHaveLength(1101)
  })
})
