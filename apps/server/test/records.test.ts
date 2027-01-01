import type { PurchaseCreate, PurchaseDetail, SaleCreate, SaleDetail } from '@vw/shared'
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

const bought = (extra: Partial<PurchaseCreate> = {}): PurchaseCreate => ({
  source: 'vinted',
  status: 'received',
  orderedOn: '2026-03-01',
  receivedOn: '2026-03-04',
  goodsCents: 1000,
  items: [{ title: 'Testjacke' }],
  ...extra,
})
async function purchase(extra: Partial<PurchaseCreate> = {}): Promise<PurchaseDetail> {
  const res = await c.post('/api/v1/purchases', bought(extra))
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return (await c.get(`/api/v1/purchases/${res.body.id}`)).body
}
const offer = (items: SaleCreate['items'], extra: Partial<SaleCreate> = {}): SaleCreate => ({
  salesAccountId: account,
  status: 'offered',
  offeredOn: '2026-03-05',
  askingCents: 2500,
  items,
  ...extra,
})
const getSale = async (id: string): Promise<SaleDetail> => (await c.get(`/api/v1/sales/${id}`)).body
async function sale(items: SaleCreate['items'], extra: Partial<SaleCreate> = {}) {
  const res = await c.post('/api/v1/sales', offer(items, extra))
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return getSale(res.body.id)
}
async function move(s: SaleDetail, status: string, extra: object = {}) {
  const res = await c.post(`/api/v1/sales/${s.id}/status`, {
    status,
    date: '2026-03-10',
    version: s.version,
    ...extra,
  })
  return { status: res.status, code: res.body.code, sale: await getSale(s.id) }
}
const itemState = async (id: string) => (await c.get(`/api/v1/items/${id}`)).body.state
const firstId = (p: PurchaseDetail) => p.items[0]?.id as string

describe('access', () => {
  it('answers nothing without a login', async () => {
    const stranger = new Client(t)
    for (const path of ['purchases', 'items', 'sales', 'overview', 'sales-accounts']) {
      expect((await stranger.get(`/api/v1/${path}`)).status, path).toBe(401)
    }
    expect((await stranger.post('/api/v1/purchases', bought())).status).toBe(401)
    expect((await stranger.upload('owner=item&id=x&kind=other', Buffer.from('x'))).status).toBe(401)
  })
})

describe('purchases', () => {
  it('splits the cost of a bundle and keeps every cent', async () => {
    const p = await purchase({
      goodsCents: 1000,
      shippingCents: 299,
      feeCents: 101,
      items: [{ title: 'A' }, { title: 'B' }, { title: 'C', scope: 'private' }],
    })
    expect(p.totalCents).toBe(1400)
    expect(p.items.map((i) => i.costCents)).toEqual([468, 466, 466])
    expect(p.items.map((i) => i.scope)).toEqual(['business', 'business', 'private'])
    expect(p.items[0]?.number).toMatch(/^\d{4}-\d{4}$/)
  })

  it('rejects shares that do not match the total', async () => {
    const items = [
      { title: 'A', costCents: 500 },
      { title: 'B', costCents: 499 },
    ]
    const res = await c.post('/api/v1/purchases', bought({ items }))
    expect(res).toMatchObject({ status: 400, body: { code: 'SHARES_DO_NOT_ADD_UP' } })
  })

  it('lets a price stay unknown and reports what is missing', async () => {
    const p = await purchase({ goodsCents: null })
    expect(p.totalCents).toBeNull()
    expect(p.items[0]?.costCents).toBeNull()
    expect(p.missing).toEqual(['price', 'receipt', 'supplier'])
    const list = (await c.get('/api/v1/purchases?missing=price')).body
    expect(list.rows.map((r: { id: string }) => r.id)).toContain(p.id)
    const onlyPrivate = await purchase({ goodsCents: null, items: [{ title: 'P', scope: 'private' }] })
    expect(onlyPrivate.missing).toEqual([])
  })

  it.each([
    [{ orderedOn: '2999-01-01' }, 'FUTURE_DATE'],
    [{ receivedOn: '2026-02-01' }, 'DATE_ORDER'],
    [{ receivedOn: null }, 'DATE_MISSING'],
    [{ sourceUrl: 'javascript:alert(1)' }, 'INVALID_URL'],
    [{ items: [{ title: '  ' }] }, 'TITLE_MISSING'],
    [{ goodsCents: 10.5 }, 'INVALID_INPUT'],
    [{ goodsCents: -1 }, 'INVALID_INPUT'],
  ])('rejects %j', async (extra, code) => {
    const res = await c.post('/api/v1/purchases', bought(extra as Partial<PurchaseCreate>))
    expect(res).toMatchObject({ status: 400, body: { code } })
  })

  it('adds, changes and removes items of a bundle', async () => {
    const p = await purchase({ items: [{ title: 'A' }, { title: 'B' }] })
    const [a, b] = p.items
    const body = { ...bought(), version: p.version, items: [{ id: b?.id, title: 'B2' }, { title: 'New' }] }
    expect((await c.put(`/api/v1/purchases/${p.id}`, body)).status).toBe(200)
    const after: PurchaseDetail = (await c.get(`/api/v1/purchases/${p.id}`)).body
    expect(after.items.map((i) => [i.title, i.costCents])).toEqual([
      ['B2', 500],
      ['New', 500],
    ])
    expect((await c.get(`/api/v1/items/${a?.id}`)).status).toBe(404)
    const log = (await c.get(`/api/v1/history/${p.id}`)).body
    expect(log.map((e: { action: string }) => e.action)).toContain('item_removed')
    // The same form sent again is outdated by now.
    expect((await c.put(`/api/v1/purchases/${p.id}`, body)).body.code).toBe('CHANGED_ELSEWHERE')
  })

  it('does not remove an item that was offered', async () => {
    const p = await purchase({ items: [{ title: 'A' }, { title: 'B' }] })
    await sale([{ itemId: firstId(p) }])
    const body = { ...bought(), version: p.version, items: [{ id: p.items[1]?.id, title: 'B' }] }
    expect((await c.put(`/api/v1/purchases/${p.id}`, body)).body.code).toBe('ITEM_IN_USE')
  })

  it('follows the delivery and cannot be cancelled while an item is offered', async () => {
    const p = await purchase({ status: 'ordered', receivedOn: null })
    expect(await itemState(firstId(p))).toBe('incoming')
    const set = (status: string, version: number) =>
      c.post(`/api/v1/purchases/${p.id}/status`, { status, date: '2026-03-06', version })
    expect((await set('received', 1)).status).toBe(200)
    expect(await itemState(firstId(p))).toBe('stock')
    const s = await sale([{ itemId: firstId(p) }])
    expect((await set('returned', 2)).body.code).toBe('ITEM_IN_SALE')
    await move(s, 'withdrawn')
    expect((await set('returned', 2)).status).toBe(200)
    expect(await itemState(firstId(p))).toBe('gone')
    expect((await c.post('/api/v1/sales', offer([{ itemId: firstId(p) }]))).body.code).toBe('ITEM_GONE')
  })
})

describe('sales', () => {
  it('goes from offer to completed', async () => {
    const id = firstId(await purchase())
    let s = await sale([{ itemId: id }])
    expect(await itemState(id)).toBe('offered')
    expect((await move(s, 'send_pending')).code).toBe('PRICE_MISSING')
    s = (await move(s, 'send_pending', { priceCents: 2200 })).sale
    expect(s).toMatchObject({ soldOn: '2026-03-10', priceCents: 2200, items: [{ priceCents: 2200 }] })
    expect(await itemState(id)).toBe('sold')
    s = (await move(s, 'sent', { carrier: 'dhl', trackingNumber: 'TEST123' })).sale
    s = (await move(s, 'received')).sale
    expect((await move(s, 'completed')).code).toBe('CREDIT_MISSING')
    s = (await move(s, 'completed', { creditedCents: 2200 })).sale
    expect(s).toMatchObject({ status: 'completed', completedOn: '2026-03-10', carrier: 'dhl' })
    const log = (await c.get(`/api/v1/history/${s.id}`)).body
    expect(log.map((e: { action: string }) => e.action)).toEqual([
      ...Array(4).fill('status_changed'),
      'created',
    ])
    expect(log[0].changes.status).toEqual(['received', 'completed'])
  })

  it('never offers an item twice, even at the same moment', async () => {
    const id = firstId(await purchase())
    const results = await Promise.all([1, 2, 3].map(() => c.post('/api/v1/sales', offer([{ itemId: id }]))))
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    expect(results.find((r) => r.status === 409)?.body.code).toBe('ITEM_TAKEN')
  })

  it.each(['withdrawn', 'cancelled', 'returned'])('returns the item to the stock when %s', async (end) => {
    const id = firstId(await purchase())
    let s = await sale([{ itemId: id }])
    if (end !== 'withdrawn') s = (await move(s, 'send_pending', { priceCents: 2000 })).sale
    const ended = await move(s, end, end === 'returned' ? { refundCents: 2000 } : {})
    expect(ended.status).toBe(200)
    if (end === 'returned') expect(ended.sale).toMatchObject({ refundCents: 2000, refundOn: '2026-03-10' })
    expect(await itemState(id)).toBe('stock')
    await sale([{ itemId: id }])
    // The ended sale cannot be reopened, because its item is offered again.
    expect((await move(ended.sale, 'offered')).code).toBe('ITEM_TAKEN')
  })

  it('keeps a lost item out of the stock', async () => {
    const id = firstId(await purchase())
    const s = await sale([{ itemId: id }], {
      status: 'sent',
      soldOn: '2026-03-06',
      sentOn: '2026-03-07',
      priceCents: 900,
    })
    expect((await move(s, 'lost', { compensationCents: 900 })).sale.compensationCents).toBe(900)
    expect(await itemState(id)).toBe('lost')
  })

  it('clears later steps when a status is corrected, and logs them', async () => {
    const s = await sale([{ itemId: firstId(await purchase()) }], {
      status: 'completed',
      soldOn: '2026-03-06',
      completedOn: '2026-03-09',
      priceCents: 1500,
      creditedCents: 1500,
    })
    const back = await move(s, 'send_pending', { date: '2026-03-06' })
    expect(back.sale).toMatchObject({ soldOn: '2026-03-06', completedOn: null, creditedCents: null })
    const [entry] = (await c.get(`/api/v1/history/${s.id}`)).body
    expect(entry).toMatchObject({ action: 'status_corrected', changes: { creditedCents: [1500, null] } })
  })

  it('splits the price between several items and accepts own shares', async () => {
    const p = await purchase({ items: [{ title: 'A' }, { title: 'B' }] })
    const ids = p.items.map((i) => ({ itemId: i.id }))
    const s = await sale(ids, { status: 'send_pending', soldOn: '2026-03-06', priceCents: 1501 })
    expect(s.items.map((i) => i.priceCents)).toEqual([751, 750])
    const edit = (shares: number[], version: number) =>
      c.put(`/api/v1/sales/${s.id}`, {
        ...offer(ids.map((i, n) => ({ ...i, priceCents: shares[n] ?? null }))),
        soldOn: '2026-03-06',
        priceCents: 1501,
        version,
      })
    expect((await edit([1000, 500], 1)).body.code).toBe('SHARES_DO_NOT_ADD_UP')
    expect((await edit([1000, 501], 1)).status).toBe(200)
    // A status change leaves the chosen shares alone.
    const sent = (await move(await getSale(s.id), 'sent')).sale
    expect(sent.items.map((i) => i.priceCents)).toEqual([1000, 501])
  })

  it('moves several sales at once, but only together', async () => {
    const extra = { status: 'send_pending', soldOn: '2026-03-06', priceCents: 1000 } as const
    const make = async () => sale([{ itemId: firstId(await purchase()) }], extra)
    const [a, b, other] = [await make(), await make(), await sale([{ itemId: firstId(await purchase()) }])]
    const bulk = (list: SaleDetail[], status: string) =>
      c.post('/api/v1/sales/status', {
        status,
        date: '2026-03-08',
        sales: list.map(({ id, version }) => ({ id, version })),
      })
    expect((await bulk([a, b, other], 'sent')).body.code).toBe('DIFFERENT_STATUS')
    expect((await getSale(a.id)).status).toBe('send_pending')
    expect((await bulk([a, b], 'sent')).status).toBe(200)
    const sent = [await getSale(a.id), await getSale(b.id)]
    expect(sent.map((s) => [s.status, s.sentOn])).toEqual(Array(2).fill(['sent', '2026-03-08']))
    await bulk(sent, 'received')
    await bulk([await getSale(a.id), await getSale(b.id)], 'completed')
    expect((await getSale(a.id)).creditedCents).toBe(1000)
  })

  it('limits refunds and the order of dates', async () => {
    const id = firstId(await purchase())
    const sold = { status: 'sent', soldOn: '2026-03-06', priceCents: 1000 } as const
    const post = (extra: object) => c.post('/api/v1/sales', offer([{ itemId: id }], { ...sold, ...extra }))
    expect((await post({ sentOn: '2026-03-05' })).body.code).toBe('DATE_ORDER')
    const sentOn = '2026-03-07'
    expect((await post({ sentOn, refundCents: 200 })).body.code).toBe('REFUND_DATE_MISSING')
    expect((await post({ sentOn, refundCents: 1001, refundOn: sentOn })).body.code).toBe('REFUND_TOO_HIGH')
    expect((await post({ sentOn, refundCents: 200, refundOn: sentOn })).status).toBe(201)
  })
})

describe('private and business', () => {
  it('does not mix both in one sale', async () => {
    const p = await purchase({ items: [{ title: 'A' }, { title: 'B', scope: 'private' }] })
    const res = await c.post('/api/v1/sales', offer(p.items.map((i) => ({ itemId: i.id }))))
    expect(res.body.code).toBe('MIXED_SCOPE')
  })

  it('records a private item directly with its sale', async () => {
    const s = await sale([{ newTitle: 'Altes Regal' }])
    expect(s).toMatchObject({ scope: 'private', items: [{ title: 'Altes Regal', purchaseId: null }] })
  })

  it('needs a reason, and changes a sale together with its items', async () => {
    const id = firstId(await purchase())
    const s = await sale([{ itemId: id }])
    const change = { scope: 'private', reason: 'Falsch erfasst', version: 1 }
    expect((await c.post(`/api/v1/items/${id}/scope`, change)).body.code).toBe('ITEM_IN_SALE')
    const url = `/api/v1/sales/${s.id}/scope`
    expect((await c.post(url, { ...change, reason: '' })).body.code).toBe('REASON_MISSING')
    expect((await c.post(url, change)).status).toBe(200)
    const after = await getSale(s.id)
    expect([after.scope, after.items[0]?.scope]).toEqual(['private', 'private'])
    expect((await c.get(`/api/v1/history/${id}`)).body[0]).toMatchObject({ reason: 'Falsch erfasst' })
  })

  it('checks the items again when an ended sale is reopened', async () => {
    const p = await purchase()
    const s = (await move(await sale([{ itemId: firstId(p) }]), 'withdrawn')).sale
    const change = { scope: 'private', reason: 'Behalten', version: 1 }
    await c.post(`/api/v1/items/${firstId(p)}/scope`, change)
    expect((await getSale(s.id)).scope).toBe('business')
    const open = (await move(s, 'offered')).sale
    expect(open.scope).toBe('private')
    const ended = (await move(open, 'withdrawn')).sale
    await c.post(`/api/v1/purchases/${p.id}/status`, { status: 'returned', date: '2026-03-20', version: 1 })
    expect((await move(ended, 'offered')).code).toBe('ITEM_GONE')
  })

  it('records the origin when a private item moves into the business', async () => {
    const { id } = (await c.post('/api/v1/items', { title: 'Lampe' })).body
    const change = { scope: 'business', reason: 'Wird verkauft', version: 1 }
    expect((await c.post(`/api/v1/items/${id}/scope`, change)).body.code).toBe('VALUE_MISSING')
    expect((await c.post(`/api/v1/items/${id}/scope`, { ...change, valueCents: 800 })).status).toBe(200)
    const item = (await c.get(`/api/v1/items/${id}`)).body
    expect(item).toMatchObject({ scope: 'business', costCents: 800 })
    const origin: PurchaseDetail = (await c.get(`/api/v1/purchases/${item.purchaseId}`)).body
    expect(origin).toMatchObject({ source: 'private_stock', title: 'Lampe', missing: [] })
  })
})

describe('lists and change log', () => {
  it('finds, filters and counts', async () => {
    const p = await purchase({ items: [{ title: '100% Wolle_Schal' }] })
    const found = (await c.get(`/api/v1/items?q=${encodeURIComponent('100% wolle_')}`)).body
    expect(found.rows.map((r: { id: string }) => r.id)).toEqual([firstId(p)])
    expect(found.counts).toEqual({ stock: 1 })
    expect((await c.get('/api/v1/items?q=Wolle%25Schal')).body.total).toBe(0)

    const all = (await c.get('/api/v1/sales?limit=2')).body
    expect(all.rows).toHaveLength(2)
    const sum = Object.values<number>(all.counts).reduce((a, b) => a + b, 0)
    expect(all.total).toBe(sum)
    const offered = (await c.get('/api/v1/sales?status=offered&limit=100')).body
    expect(offered.total).toBe(all.counts.offered)
    expect(offered.rows).toHaveLength(all.counts.offered)
    const overview = (await c.get('/api/v1/overview')).body
    expect(overview.offered).toBe(all.counts.offered)
  })

  it('cannot be changed afterwards', async () => {
    for (const q of ['update audit_log set action = $$x$$', 'delete from audit_log', 'truncate audit_log']) {
      await expect(t.pool.query(q), q).rejects.toThrow('cannot be changed')
    }
  })
})
