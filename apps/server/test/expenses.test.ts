import type { ExpenseDetail, ExpenseInput, ExpensePage } from '@vw/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
})
afterAll(() => t.close())

const boxes: ExpenseInput = {
  description: '50 Kartons',
  category: 'packaging',
  paidOn: '2026-03-01',
  amountCents: 1990,
  supplierName: 'Musterladen',
}
async function add(extra: Partial<ExpenseInput> = {}) {
  const res = await c.post('/api/v1/expenses', { ...boxes, ...extra })
  expect(res.status, JSON.stringify(res.body)).toBe(201)
  return res.body.id as string
}
const read = async (id: string): Promise<ExpenseDetail> => (await c.get(`/api/v1/expenses/${id}`)).body
const list = async (query = ''): Promise<ExpensePage> => (await c.get(`/api/v1/expenses${query}`)).body

describe('expenses', () => {
  it('needs a login', async () => {
    const stranger = new Client(t)
    expect((await stranger.get('/api/v1/expenses')).status).toBe(401)
    expect((await stranger.post('/api/v1/expenses', boxes)).status).toBe(401)
  })

  it('finds, filters and adds up expenses without the cancelled ones', async () => {
    const id = await add()
    await add({ description: 'Kleber', category: 'material', amountCents: 450, paidOn: '2026-05-02' })
    await add({ description: 'Briefmarken', category: 'postage', amountCents: 1000, paidOn: '2025-12-31' })
    const wrong = await add({ amountCents: 99_999 })
    const cancel = { reason: 'Doppelt erfasst', version: 1 }
    expect((await c.post(`/api/v1/expenses/${wrong}/cancel`, cancel)).status).toBe(200)

    const all = await list()
    expect(all.rows.map((r) => r.description)).toEqual(['Kleber', '50 Kartons', '50 Kartons', 'Briefmarken'])
    expect(all).toMatchObject({
      total: 4,
      sumCents: 3440,
      years: [2026, 2025],
      counts: { packaging: 2, material: 1, postage: 1 },
    })
    expect(await list('?year=2026')).toMatchObject({ total: 3, sumCents: 2440, years: [2026, 2025] })
    expect(await list('?year=2026&category=material')).toMatchObject({ total: 1, sumCents: 450 })
    expect((await list('?q=musterladen')).total).toBe(4)
    expect((await list('?q=marken')).total).toBe(1)

    // A receipt that is marked as wrong does not count, and a cancelled expense needs none.
    expect((await list('?missing=receipt')).total).toBe(3)
    const file = await c.upload(`owner=expense&id=${id}&kind=invoice`, Buffer.from('%PDF-1.4 x'))
    expect(file.status).toBe(201)
    expect((await list('?missing=receipt')).total).toBe(2)
    expect(await read(id)).toMatchObject({ missingReceipt: false, attachments: [{ kind: 'invoice' }] })
    await c.post(`/api/v1/attachments/${file.body.id}/void`, { reason: 'Falsche Datei' })
    expect((await read(id)).missingReceipt).toBe(true)
  })

  it('records every change and keeps cancelled expenses', async () => {
    const id = await add()
    await c.upload(`owner=expense&id=${id}&kind=receipt`, Buffer.from('%PDF-1.4 y'))
    const change = { ...boxes, amountCents: 2000, inputVatCents: 319, version: 1 }
    expect((await c.put(`/api/v1/expenses/${id}`, change)).status).toBe(200)
    expect(await c.put(`/api/v1/expenses/${id}`, change)).toMatchObject({
      status: 409,
      body: { code: 'CHANGED_ELSEWHERE' },
    })
    const cancel = { reason: 'Zurückgegeben', version: 2 }
    expect((await c.post(`/api/v1/expenses/${id}/cancel`, cancel)).status).toBe(200)
    expect(await c.put(`/api/v1/expenses/${id}`, { ...change, version: 3 })).toMatchObject({
      status: 409,
      body: { code: 'EXPENSE_CANCELLED' },
    })
    expect(await read(id)).toMatchObject({
      amountCents: 2000,
      inputVatCents: 319,
      cancelReason: 'Zurückgegeben',
      attachments: [{ kind: 'receipt' }],
    })
    const changes = (await c.get(`/api/v1/history/${id}`)).body
    expect(changes.map((e: { action: string }) => e.action)).toEqual([
      'cancelled',
      'updated',
      'uploaded',
      'created',
    ])
  })

  it.each([
    [{ amountCents: 0 }, 'AMOUNT_MISSING'],
    [{ inputVatCents: 1990 }, 'VAT_TOO_HIGH'],
    [{ description: ' ' }, 'TITLE_MISSING'],
    [{ paidOn: '2999-01-01' }, 'FUTURE_DATE'],
  ])('refuses %j', async (extra, code) => {
    expect(await c.post('/api/v1/expenses', { ...boxes, ...extra })).toMatchObject({
      status: 400,
      body: { code },
    })
  })
})
