import { type PurchaseDetail, splitByWeight, type TableRow } from '@vw/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
})
afterAll(() => t.close())

const pdf = (text: string) => Buffer.from(`%PDF-1.4 ${text}`)
const table = async (query = ''): Promise<TableRow[]> => (await c.get(`/api/v1/table${query}`)).body.rows
const created = async (path: string, body: object): Promise<string> => {
  const res = await c.post(`/api/v1/${path}`, body)
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return res.body.id
}

describe('splitByWeight', () => {
  it.each([
    [100, [1, 1, 1]],
    [1, [3, 3, 3]],
    [0, [1, 2]],
    [299, [0, 0]],
    [99_999_999, [33, 0, 66, 1]],
  ])('splits %i by %j without losing a cent', (amount, weights) => {
    const shares = splitByWeight(amount, weights)
    expect(shares.reduce((a, b) => a + b, 0)).toBe(amount)
    expect(Math.min(...shares)).toBeGreaterThanOrEqual(0)
  })
})

describe('table', () => {
  it('needs a login', async () => {
    expect((await new Client(t).get('/api/v1/table')).status).toBe(401)
  })

  it('shows every item with its purchase, sale and receipts', async () => {
    const id = await created('purchases', {
      source: 'ebay',
      status: 'received',
      orderedOn: '2026-03-01',
      receivedOn: '2026-03-04',
      goodsCents: 1000,
      shippingCents: 500,
      feeCents: 100,
      supplierName: 'Erika Beispiel',
      supplierUsername: 'erika_test',
      supplierVatType: 'private',
      externalId: 'T-4711',
      paymentMethod: 'paypal',
      items: [{ title: 'A' }, { title: 'B' }, { title: 'C', scope: 'private' }],
    })
    const p: PurchaseDetail = (await c.get(`/api/v1/purchases/${id}`)).body
    expect(p.paymentMethod).toBe('paypal')
    const files: Record<string, string> = {}
    for (const kind of ['self_issued_receipt', 'listing_photo', 'receipt']) {
      files[kind] = (await c.upload(`owner=purchase&id=${id}&kind=${kind}`, pdf(kind))).body.id
    }
    await c.post(`/api/v1/attachments/${files.receipt}/void`, { reason: 'Falsche Datei' })
    const account = (await c.get('/api/v1/sales-accounts')).body[0].id
    const saleId = await created('sales', {
      salesAccountId: account,
      status: 'send_pending',
      soldOn: '2026-03-08',
      priceCents: 3000,
      items: [{ itemId: p.items[0]?.id }],
    })
    await c.upload(`owner=sale&id=${saleId}&kind=receipt`, pdf('sale'))
    await c.upload(`owner=sale&id=${saleId}&kind=shipping_label`, pdf('label'))

    const rows = (await table('?q=erika_test')).toReversed()
    expect(rows.map((r) => r.item.title)).toEqual(['A', 'B', 'C'])
    const sum = (key: 'goodsCents' | 'shippingCents' | 'feeCents') =>
      rows.reduce((n, r) => n + (r.purchase?.[key] ?? 0), 0)
    expect([sum('goodsCents'), sum('shippingCents'), sum('feeCents')]).toEqual([1000, 500, 100])
    const [a, b, own] = rows
    expect(a?.purchase).toMatchObject({
      source: 'ebay',
      externalId: 'T-4711',
      supplierName: 'Erika Beispiel',
      paymentMethod: 'paypal',
      // The Eigenbeleg counts as a receipt, a file marked as wrong is left out.
      missing: ['supplier'],
      files: [{ id: files.self_issued_receipt, kind: 'self_issued_receipt' }],
    })
    expect(a?.sale).toMatchObject({ id: saleId, soldOn: '2026-03-08', priceCents: 3000, hasLabel: true })
    expect(a?.sale?.files.map((f) => f.kind)).toEqual(['receipt'])
    expect(b?.sale).toBeNull()
    expect(own?.purchase?.missing).toEqual([])
  })

  it('handles unknown prices and items without a purchase', async () => {
    await created('purchases', {
      source: 'vinted',
      status: 'ordered',
      orderedOn: '2026-03-01',
      shippingCents: 300,
      supplierName: 'Offener Preis',
      items: [{ title: 'D' }, { title: 'E' }],
    })
    for (const row of await table('?q=Offener'))
      expect(row.purchase).toMatchObject({ goodsCents: null, shippingCents: null })
    await created('items', { title: 'Erbstück' })
    expect((await table('?q=Erbst'))[0]).toMatchObject({ purchase: null, sale: null })
    expect(await table('?q=gibtesnicht')).toEqual([])
  })
})
