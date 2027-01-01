import { NOT_STATED, type PurchaseCreate, type PurchaseDetail, type YearFigures } from '@vw/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
let account: string
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
  account = (await c.get('/api/v1/sales-accounts')).body[0].id
})
afterAll(() => t.close())

const getPurchase = async (id: string): Promise<PurchaseDetail> =>
  (await c.get(`/api/v1/purchases/${id}`)).body
async function purchase(extra: Partial<PurchaseCreate> = {}): Promise<PurchaseDetail> {
  const res = await c.post('/api/v1/purchases', {
    source: 'vinted',
    status: 'received',
    orderedOn: '2025-01-10',
    receivedOn: '2025-01-12',
    goodsCents: 1000,
    supplierVatType: 'private',
    supplierName: 'Erika Beispiel',
    supplierAddress: 'Musterweg 1',
    items: [{ title: 'Lampe' }],
    ...extra,
  })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return getPurchase(res.body.id)
}
async function sell(items: object[], extra: object = {}): Promise<string> {
  const body = { salesAccountId: account, status: 'send_pending', soldOn: '2025-03-08', priceCents: 3000 }
  const res = await c.post('/api/v1/sales', { ...body, items, ...extra })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return res.body.id
}
const year = async (y = 2025): Promise<YearFigures> => (await c.get(`/api/v1/year?year=${y}`)).body
const item = (p: PurchaseDetail, n = 0) => ({ itemId: p.items[n]?.id })

describe('figures of a year', () => {
  it('needs a login and a sensible year', async () => {
    expect((await new Client(t).get('/api/v1/year?year=2025')).status).toBe(401)
    expect((await c.get('/api/v1/year?year=abc')).status).toBe(400)
  })

  it('calculates each kind of taxation like the spreadsheet', async () => {
    const costs = { shippingCents: 200, feeCents: 100, sellerShippingCents: 300, otherCents: 50 }
    // Price 10.00 and 3.00 to the seller, 16.50 in all.
    await sell([item(await purchase(costs))], { vatType: 'margin' })
    expect((await year()).months[2]).toEqual({
      boughtCents: 0,
      soldCents: 3000,
      soldCount: 1,
      // 30.00 - 13.00 = 17.00, which contains 2.71
      vatCents: 271,
      inputVatCents: 0,
      resultCents: 3000 - 1650 - 271,
      openCount: 0,
    })
    expect((await year()).months[0]?.boughtCents).toBe(1650)

    const invoice = { supplierVatType: 'vat_invoice' as const, inputVatCents: 160 }
    await sell([item(await purchase(invoice))], { vatType: 'standard', soldOn: '2025-04-01' })
    expect((await year()).months[3]).toMatchObject({
      vatCents: 479,
      inputVatCents: 160,
      resultCents: 3000 - 1000 - 479 + 160,
    })

    await sell([item(await purchase(invoice))], { vatType: 'small_business', soldOn: '2025-05-01' })
    expect((await year()).months[4]).toMatchObject({ vatCents: 0, inputVatCents: 0, resultCents: 2000 })

    // Sold below the buying price: no VAT, but a loss.
    await sell([item(await purchase())], { vatType: 'margin', soldOn: '2025-06-01', priceCents: 400 })
    expect((await year()).months[5]).toMatchObject({ vatCents: 0, resultCents: -600, openCount: 0 })

    const { total, months } = await year()
    expect(total.soldCents).toBe(9400)
    expect(total.resultCents).toBe(months.reduce((n, m) => n + m.resultCents, 0))
  })

  it('leaves open what cannot be calculated', async () => {
    const before = await year(2024)
    expect(before.total.soldCount).toBe(0)
    const at = { orderedOn: '2024-01-10', receivedOn: '2024-01-12' }
    const sold = { soldOn: '2024-07-31' }
    await sell([item(await purchase(at))], sold)
    await sell([item(await purchase({ ...at, goodsCents: null }))], { ...sold, vatType: 'small_business' })
    await sell([item(await purchase({ ...at, supplierVatType: 'vat_invoice' }))], {
      ...sold,
      vatType: 'margin',
    })
    await sell([{ newTitle: 'Ohne Einkauf', scope: 'business' }], { ...sold, vatType: 'margin' })
    const after = await year(2024)
    expect(after.months[6]).toMatchObject({ soldCents: 12_000, soldCount: 4, openCount: 4, resultCents: 0 })
    // All of these lack a receipt or something else.
    expect(after.hints).toBeGreaterThanOrEqual(4)
    expect(after.years).toEqual(expect.arrayContaining([2024, 2025]))
    expect((await c.get('/api/v1/sales?missing=vat')).body.total).toBe(1)
    expect((await c.get('/api/v1/overview')).body.missingVat).toBe(1)
  })

  it('leaves out private items, ended purchases and returned sales, and subtracts refunds', async () => {
    const at = { orderedOn: '2023-02-10', receivedOn: '2023-02-12' }
    const mixed = await purchase({ ...at, items: [{ title: 'A' }, { title: 'B', scope: 'private' }] })
    await sell([item(mixed, 1)], { soldOn: '2023-03-01' })
    const back = await purchase(at)
    await c.post(`/api/v1/purchases/${back.id}/status`, {
      status: 'returned',
      date: '2023-02-20',
      refundCents: 1000,
      version: back.version,
    })
    const id = await sell([item(mixed)], { soldOn: '2023-03-01', vatType: 'small_business' })
    expect((await year(2023)).total).toMatchObject({ boughtCents: 500, soldCents: 3000, resultCents: 2500 })
    await c.post(`/api/v1/sales/${id}/status`, { status: 'returned', date: '2023-03-09', version: 1 })
    expect((await year(2023)).total).toMatchObject({ boughtCents: 500, soldCents: 0, soldCount: 0 })

    await purchase({ ...at, refundCents: 250, refundOn: '2023-02-15' })
    expect((await year(2023)).total.boughtCents).toBe(1250)
  })

  it('splits the costs of a bundle to the cent', async () => {
    const at = { orderedOn: '2022-02-10', receivedOn: '2022-02-12' }
    const costs = { goodsCents: 1000, shippingCents: 101, otherCents: 7, sellerShippingCents: 13 }
    const p = await purchase({ ...at, ...costs, items: [{ title: 'A' }, { title: 'B' }, { title: 'C' }] })
    expect((await year(2022)).total.boughtCents).toBe(1121)
    await sell([item(p), item(p, 1), item(p, 2)], { soldOn: '2022-05-05', vatType: 'small_business' })
    expect((await year(2022)).total).toMatchObject({ soldCount: 3, resultCents: 3000 - 1121 })
    expect((await getPurchase(p.id)).soldBoughtCents).toBe(1013)
  })
})

describe('details of the seller', () => {
  it('can be added when the goods arrive, and stay if nothing is sent', async () => {
    const p = await purchase({ status: 'ordered', receivedOn: null, supplierName: null, notes: 'Notiz' })
    const arrive = (version: number, extra = {}) =>
      c.post(`/api/v1/purchases/${p.id}/status`, {
        status: 'received',
        date: '2025-01-15',
        version,
        ...extra,
      })
    const supplier = {
      supplierVatType: 'private',
      supplierName: NOT_STATED,
      supplierAddress: NOT_STATED,
      supplierUsername: 'erika_test',
    }
    expect((await arrive(p.version, { supplier })).status).toBe(200)
    const after = await getPurchase(p.id)
    expect(after).toMatchObject({ ...supplier, status: 'received', notes: 'Notiz', missing: ['receipt'] })
    expect((await arrive(after.version)).status).toBe(200)
    expect(await getPurchase(p.id)).toMatchObject(supplier)
  })
})

describe('title of the listing', () => {
  it('replaces the name of the item only in the sale', async () => {
    const p = await purchase({ items: [{ title: 'Jacke alt' }] })
    const id = await sell([item(p)], { listingTitle: '  Vintage Jacke  ' })
    const get = async () => (await c.get(`/api/v1/sales/${id}`)).body
    expect(await get()).toMatchObject({ title: 'Vintage Jacke', listingTitle: 'Vintage Jacke' })
    expect((await c.get('/api/v1/sales?q=vintage')).body.rows[0].title).toBe('Vintage Jacke')
    expect((await c.get(`/api/v1/items/${p.items[0]?.id}`)).body.title).toBe('Jacke alt')
    const { version } = await get()
    await c.put(`/api/v1/sales/${id}`, {
      salesAccountId: account,
      soldOn: '2025-03-08',
      priceCents: 3000,
      listingTitle: ' ',
      items: [item(p)],
      version,
    })
    expect(await get()).toMatchObject({ title: 'Jacke alt', listingTitle: null })
  })
})

describe('Eigenbeleg', () => {
  const receipt = {
    supplierVatType: 'private',
    supplierName: 'Łukasz Żółć',
    supplierAddress: NOT_STATED,
    supplierUsername: null,
    place: 'Flohmarkt Musterstadt',
    paymentMethod: 'cash',
    externalId: null,
    number: '2027-0001',
    buyerName: 'Muster Handel',
    buyerAddress: 'Musterweg 1\n12345 Musterstadt',
    reference: null,
    reason: 'Der Verkäufer hat keinen Beleg ausgestellt.',
    enclosures: null,
    issuedOn: '2026-01-02',
    issuedAt: 'Musterstadt',
  }
  const create = (p: PurchaseDetail, extra = {}) =>
    c.post(`/api/v1/purchases/${p.id}/self-issued-receipt`, { ...receipt, version: p.version, ...extra })

  it('is stored as a PDF and completes the purchase', async () => {
    expect((await c.get('/api/v1/buyer')).body).toEqual({ buyerName: '', buyerAddress: '', issuedAt: '' })
    const p = await purchase({ source: 'local', supplierName: null, supplierAddress: null })
    expect(p.missing).toEqual(['receipt', 'supplier'])
    const res = await create(p)
    expect(res.status, JSON.stringify(res.body)).toBe(201)
    const after = await getPurchase(p.id)
    expect(after).toMatchObject({ missing: [], place: receipt.place, paymentMethod: 'cash' })
    expect(after.attachments).toMatchObject([
      { kind: 'self_issued_receipt', name: 'Eigenbeleg 2027-0001.pdf', mimeType: 'application/pdf' },
    ])
    const file = await c.get(`/api/v1/attachments/${res.body.id}/file`)
    expect(file.raw.rawPayload.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await c.get('/api/v1/buyer')).body).toMatchObject({
      buyerName: 'Muster Handel',
      issuedAt: 'Musterstadt',
    })
  })

  it('handles a large bundle and long texts', async () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ title: `Artikel ${i} ${'lang '.repeat(30)}` }))
    const p = await purchase({ items })
    const res = await create(p, { reason: 'x '.repeat(249), enclosures: 'Zeile\n'.repeat(160) })
    expect(res.status, JSON.stringify(res.body)).toBe(201)
    const file = (await c.get(`/api/v1/attachments/${res.body.id}/file`)).raw.rawPayload.toString('latin1')
    expect(file.match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(3)
  })

  it('leaves everything as it was if something is missing or outdated', async () => {
    const unknown = await purchase({ goodsCents: null, supplierName: null })
    expect((await create(unknown)).body.code).toBe('PURCHASE_PRICE_MISSING')
    const p = await purchase({ supplierName: null })
    for (const [extra, code] of [
      [{ version: 9 }, 'CHANGED_ELSEWHERE'],
      [{ reason: '' }, 'REASON_MISSING'],
      [{ buyerName: ' ' }, 'NAME_MISSING'],
      [{ issuedOn: '2999-01-01' }, 'FUTURE_DATE'],
    ] as const)
      expect((await create(p, extra)).body.code).toBe(code)
    expect(await getPurchase(p.id)).toMatchObject({ supplierName: null, attachments: [], version: p.version })
  })
})
