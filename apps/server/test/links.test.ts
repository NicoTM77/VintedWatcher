import type { ItemDetail, Overview, PurchaseCreate, PurchaseDetail, SaleCreate, SaleDetail } from '@vw/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
let account: string
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
  account = (await c.get('/api/v1/sales-accounts')).body[0].id
})
afterAll(() => t.close())

async function purchase(extra: Partial<PurchaseCreate> = {}): Promise<PurchaseDetail> {
  const res = await c.post('/api/v1/purchases', {
    source: 'vinted',
    status: 'received',
    orderedOn: '2026-03-01',
    receivedOn: '2026-03-04',
    goodsCents: 1000,
    items: [{ title: 'Testjacke' }],
    ...extra,
  })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return getPurchase(res.body.id)
}
const getPurchase = async (id: string): Promise<PurchaseDetail> =>
  (await c.get(`/api/v1/purchases/${id}`)).body
const getItem = async (id: string): Promise<ItemDetail> => (await c.get(`/api/v1/items/${id}`)).body
const getSale = async (id: string): Promise<SaleDetail> => (await c.get(`/api/v1/sales/${id}`)).body
const overview = async (): Promise<Overview> => (await c.get('/api/v1/overview')).body
async function sale(items: SaleCreate['items'], extra: Partial<SaleCreate> = {}): Promise<SaleDetail> {
  const res = await c.post('/api/v1/sales', {
    salesAccountId: account,
    status: 'send_pending',
    soldOn: '2026-03-08',
    priceCents: 3000,
    items,
    ...extra,
  })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return getSale(res.body.id)
}
const move = (s: SaleDetail, status: string, extra: object = {}) =>
  c.post(`/api/v1/sales/${s.id}/status`, { status, date: '2026-03-10', version: s.version, ...extra })
const link = (named: string, itemId: string) => c.post(`/api/v1/items/${named}/link`, { itemId })
const first = (r: { items: { id: string }[] }) => r.items[0]?.id as string
const named = (title: string, extra: object = {}) => [
  { newTitle: title, scope: 'business' as const, ...extra },
]

describe('drafts', () => {
  it('creates a reminder for every item of a purchase if wanted', async () => {
    expect((await purchase()).items[0]?.saleId).toBeNull()
    const before = await overview()
    const p = await purchase({ offer: true, items: [{ title: 'A' }, { title: 'B' }] })
    expect(p.items.map((i) => [i.state, i.saleStatus])).toEqual([
      ['stock', 'draft'],
      ['stock', 'draft'],
    ])
    const after = await overview()
    expect(after.toOffer - before.toOffer).toBe(2)
    expect(after.inStock - before.inStock).toBe(2)
    const draft = await getSale(p.items[0]?.saleId as string)
    expect(draft).toMatchObject({ status: 'draft', offeredOn: null, priceCents: null, soldCents: null })
    expect(draft.statusOn).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const free = (await c.get('/api/v1/items?available=1')).body.rows
    expect(free.map((r: { id: string }) => r.id)).not.toContain(first(p))

    expect((await move(draft, 'offered', { askingCents: 2500 })).status).toBe(200)
    const offered = await getSale(draft.id)
    expect(offered).toMatchObject({ status: 'offered', offeredOn: '2026-03-10', askingCents: 2500 })
    expect((await move(offered, 'draft')).status).toBe(200)
    expect(await getSale(draft.id)).toMatchObject({ status: 'draft', offeredOn: null })
  })

  it('moves several drafts on together', async () => {
    const p = await purchase({ offer: true, items: [{ title: 'A' }, { title: 'B' }] })
    const sales = p.items.map((i) => ({ id: i.saleId, version: 1 }))
    expect(
      (await c.post('/api/v1/sales/status', { status: 'offered', date: '2026-03-10', sales })).status,
    ).toBe(200)
    expect((await getPurchase(p.id)).items.map((i) => i.state)).toEqual(['offered', 'offered'])
  })

  it('goes away with a cancelled purchase or a removed item', async () => {
    const p = await purchase({ offer: true, items: [{ title: 'A' }, { title: 'B' }] })
    const [a, b] = p.items
    const body = {
      source: 'vinted',
      orderedOn: '2026-03-01',
      receivedOn: '2026-03-04',
      goodsCents: 1000,
      version: 1,
      items: [{ id: a?.id, title: 'A' }],
    }
    expect((await c.put(`/api/v1/purchases/${p.id}`, body)).status).toBe(200)
    expect((await c.get(`/api/v1/sales/${b?.saleId}`)).status).toBe(404)
    const end = { status: 'returned', date: '2026-03-20', version: 2 }
    expect((await c.post(`/api/v1/purchases/${p.id}/status`, end)).status).toBe(200)
    expect((await c.get(`/api/v1/sales/${a?.saleId}`)).status).toBe(404)
  })
})

describe('buying and selling price', () => {
  it('compares what was paid to the seller with what the sale brought in', async () => {
    const p = await purchase({ goodsCents: 1250, shippingCents: 300, feeCents: 133 })
    const s = await sale([{ itemId: first(p) }], {
      priceCents: 2800,
      refundCents: 300,
      refundOn: '2026-03-09',
    })
    expect(s).toMatchObject({ boughtCents: 1250, soldCents: 2500, missingPurchase: false })
    expect(await getItem(first(p))).toMatchObject({ costCents: 1683, boughtCents: 1250, soldCents: 2500 })
    expect(await getPurchase(p.id)).toMatchObject({ soldCount: 1, soldCents: 2500, soldBoughtCents: 1250 })
    await move(s, 'returned')
    expect((await getItem(first(p))).soldCents).toBeNull()
    expect(await getPurchase(p.id)).toMatchObject({ soldCount: 0, soldCents: null, soldBoughtCents: null })
  })

  it('splits bundles without losing a cent', async () => {
    const p = await purchase({
      goodsCents: 1000,
      shippingCents: 299,
      feeCents: 101,
      refundCents: 100,
      refundOn: '2026-03-05',
      items: [{ title: 'A' }, { title: 'B' }, { title: 'C' }],
    })
    const s = await sale(
      p.items.map((i) => ({ itemId: i.id })),
      { priceCents: 1000, shippingChargedCents: 1 },
    )
    const sum = (values: (number | null)[]) => values.reduce<number>((n, v) => n + (v ?? 0), 0)
    expect(sum(s.items.map((i) => i.boughtCents))).toBe(900)
    expect(sum(s.items.map((i) => i.soldCents))).toBe(1001)
    expect(s).toMatchObject({ boughtCents: 900, soldCents: 1001 })
  })

  it('counts a compensation, a free item and an unknown price correctly', async () => {
    const free = await purchase({ goodsCents: 0 })
    const s = await sale([{ itemId: first(free) }], { priceCents: 0, shippingChargedCents: 500 })
    expect(await getItem(first(free))).toMatchObject({ boughtCents: 0, soldCents: 500 })
    await move(s, 'lost', { compensationCents: 700 })
    expect(await getItem(first(free))).toMatchObject({ state: 'lost', soldCents: 700 })
    expect((await getSale(s.id)).soldCents).toBe(700)
    const open = await purchase({ goodsCents: null, shippingCents: 300 })
    expect((await sale([{ itemId: first(open) }])).boughtCents).toBeNull()
  })
})

describe('linking', () => {
  it('reports a sale without a purchase until it is linked', async () => {
    const before = (await overview()).missingPurchase
    const s = await sale(named('Jacke ohne Einkauf'))
    expect(s).toMatchObject({ scope: 'business', missingPurchase: true, boughtCents: null })
    expect((await overview()).missingPurchase).toBe(before + 1)
    const list = (await c.get('/api/v1/sales?missing=purchase')).body
    expect(list.rows.map((r: { id: string }) => r.id)).toContain(s.id)
    await c.put(`/api/v1/items/${first(s)}`, { title: 'Jacke ohne Einkauf', brand: 'Testmarke', version: 1 })
    const photo = Buffer.from('%PDF-1.4 test')
    await c.upload(`owner=item&id=${first(s)}&kind=other`, photo)

    // The bought item has a reminder of its own, which is no longer needed.
    const p = await purchase({ offer: true })
    const draft = p.items[0]?.saleId
    const choice = (await c.get('/api/v1/items?linkable=1')).body.rows
    expect(choice.map((r: { id: string }) => r.id)).toContain(first(p))
    expect((await link(first(s), first(p))).status).toBe(200)

    const after = await getSale(s.id)
    expect(after).toMatchObject({ missingPurchase: false, boughtCents: 1000, soldCents: 3000, version: 2 })
    expect(first(after)).toBe(first(p))
    const item = await getItem(first(p))
    expect(item).toMatchObject({ title: 'Testjacke', brand: 'Testmarke', state: 'sold', saleId: s.id })
    expect(item.attachments).toHaveLength(1)
    expect((await c.get(`/api/v1/items/${first(s)}`)).status).toBe(404)
    expect((await c.get(`/api/v1/sales/${draft}`)).status).toBe(404)
    expect((await overview()).missingPurchase).toBe(before)
    for (const id of [s.id, first(p)]) {
      const log = (await c.get(`/api/v1/history/${id}`)).body
      expect(log.map((e: { action: string }) => e.action)).toContain('linked')
    }
  })

  it('refuses links that make no sense and then changes nothing', async () => {
    const s = await sale(named('Ohne Einkauf'))
    const sold = await purchase()
    await sale([{ itemId: first(sold) }])
    expect((await link(first(s), first(sold))).body.code).toBe('ITEM_TAKEN')
    const own = await purchase({ items: [{ title: 'P', scope: 'private' }] })
    expect((await link(first(s), first(own))).body.code).toBe('LINK_SCOPE')
    const back = await purchase()
    await c.post(`/api/v1/purchases/${back.id}/status`, {
      status: 'returned',
      date: '2026-03-20',
      version: 1,
    })
    expect((await link(first(s), first(back))).body.code).toBe('ITEM_GONE')
    expect((await link(first(sold), first(back))).body.code).toBe('HAS_PURCHASE')
    const other = await sale(named('Auch ohne'))
    expect((await link(first(s), first(other))).body.code).toBe('NO_PURCHASE')
    expect((await link(first(s), first(s))).status).toBe(400)
    expect(await getSale(s.id)).toMatchObject({ missingPurchase: true, version: 1 })
  })
})

describe('items that were never bought', () => {
  it('overrides the missing purchase and can be taken back', async () => {
    const s = await sale(named('Geschenk'))
    const set = (noPurchase: string | null, version: number) =>
      c.post(`/api/v1/items/${first(s)}/no-purchase`, { noPurchase, version })
    expect((await set('gift', 1)).status).toBe(200)
    expect(await getSale(s.id)).toMatchObject({ missingPurchase: false, boughtCents: null })
    expect((await getItem(first(s))).noPurchase).toBe('gift')
    expect((await set(null, 1)).body.code).toBe('CHANGED_ELSEWHERE')
    expect((await set(null, 2)).status).toBe(200)
    expect((await getSale(s.id)).missingPurchase).toBe(true)
    expect((await set('nonsense', 3)).status).toBe(400)
  })

  it('can be set together with the sale, but not for a bought item', async () => {
    const s = await sale(named('Erbstück', { noPurchase: 'own' }))
    expect(s.missingPurchase).toBe(false)
    // If a purchase turns up after all, it can still be linked.
    const p = await purchase()
    expect((await link(first(s), first(p))).status).toBe(200)
    const res = await c.post(`/api/v1/items/${first(p)}/no-purchase`, { noPurchase: 'gift', version: 2 })
    expect(res.body.code).toBe('HAS_PURCHASE')
  })

  it('never asks for the purchase of private items', async () => {
    expect((await sale([{ newTitle: 'Altes Regal' }])).missingPurchase).toBe(false)
  })
})
