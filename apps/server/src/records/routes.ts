import type { Readable } from 'node:stream'
import {
  attachmentKinds,
  attachmentOwners,
  expenseCancelSchema,
  expenseCreateSchema,
  expenseQuerySchema,
  expenseUpdateSchema,
  itemCreateSchema,
  itemLinkSchema,
  itemQuerySchema,
  itemUpdateSchema,
  listingRequestSchema,
  MAX_FILE_BYTES,
  noPurchaseSchema,
  type Overview,
  purchaseCreateSchema,
  purchaseQuerySchema,
  purchaseStatusSchema,
  purchaseUpdateSchema,
  type SalesAccount,
  saleBulkSchema,
  saleCreateSchema,
  saleQuerySchema,
  saleStatusSchema,
  salesAccountSchema,
  saleUpdateSchema,
  scopeChangeSchema,
  selfReceiptSchema,
  tableExportSchema,
  voidSchema,
  yearQuerySchema,
} from '@vw/shared'
import { asc, eq, sql } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Db } from '../db/index.ts'
import { purchase, sale, salesAccount } from '../db/schema.ts'
import type { Listings } from '../listings/index.ts'
import { notFound, Problem, parse } from '../problem.ts'
import { audit, history } from './audit.ts'
import { cancelExpense, createExpense, getExpense, listExpenses, updateExpense } from './expenses.ts'
import { exportTable } from './export.ts'
import { type FileStore, voidAttachment } from './files.ts'
import { changeItemScope, getItem, insertItem, listItems, setNoPurchase, updateItem } from './items.ts'
import { linkItem } from './links.ts'
import {
  createPurchase,
  gaps,
  getPurchase,
  listPurchases,
  setPurchaseStatus,
  updatePurchase,
} from './purchases.ts'
import {
  advanceSales,
  changeSaleScope,
  createSale,
  getSale,
  listSales,
  missingPurchase,
  missingVat,
  setSaleStatus,
  updateSale,
} from './sales.ts'
import { createSelfReceipt, lastBuyer } from './self-receipt.ts'
import { listTable } from './table.ts'
import { yearFigures } from './year.ts'

interface Deps {
  db: Db
  files: FileStore
  listings: Listings
  requireFull: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
}

const idSchema = z.object({ id: z.uuid() })
const uploadSchema = z.object({
  owner: z.enum(attachmentOwners),
  id: z.uuid(),
  kind: z.enum(attachmentKinds),
})

export async function registerRecords(app: FastifyInstance, { db, files, listings, requireFull }: Deps) {
  await app.register(
    async (api) => {
      // Runs before the body is read, for every route in this block. None can be forgotten.
      api.addHook('onRequest', async (req, reply) => {
        if (!(await requireFull(req, reply))) return reply
      })
      // Uploads stay a stream, so that a file is never held in memory as a whole.
      api.addContentTypeParser(
        'application/octet-stream',
        { bodyLimit: MAX_FILE_BYTES },
        (_req, body, done) => done(null, body),
      )
      const idOf = (req: FastifyRequest) => {
        const params = idSchema.safeParse(req.params)
        if (!params.success) throw notFound()
        return params.data.id
      }

      const toAccount = ({ createdAt: _, ...row }: typeof salesAccount.$inferSelect) =>
        row satisfies SalesAccount
      api.get('/sales-accounts', async () =>
        (await db.select().from(salesAccount).orderBy(asc(salesAccount.createdAt))).map(toAccount),
      )
      api.post('/sales-accounts', async (req, reply) => {
        const input = parse(salesAccountSchema, req.body)
        const id = await db.transaction(async (tx) => {
          const [row] = await tx.insert(salesAccount).values(input).returning()
          if (!row) throw new Error('account was not saved')
          await audit(tx, 'sales_account', row.id, 'created', {}, row)
          return row.id
        })
        return reply.code(201).send({ id })
      })
      api.put('/sales-accounts/:id', async (req) => {
        const id = idOf(req)
        const input = parse(salesAccountSchema, req.body)
        await db.transaction(async (tx) => {
          const [before] = await tx.select().from(salesAccount).where(eq(salesAccount.id, id)).for('update')
          if (!before) throw notFound()
          await tx.update(salesAccount).set(input).where(eq(salesAccount.id, id))
          await audit(tx, 'sales_account', id, 'updated', before, input)
        })
        return { id }
      })

      // POST, because a pasted link does not belong into addresses that end up in logs.
      api.post('/listing', (req) => listings(db, parse(listingRequestSchema, req.body).text, req.log))

      api.get('/purchases', (req) => listPurchases(db, parse(purchaseQuerySchema, req.query)))
      api.get('/purchases/:id', (req) => getPurchase(db, idOf(req)))
      api.post('/purchases', async (req, reply) => {
        const input = parse(purchaseCreateSchema, req.body)
        return reply.code(201).send(await db.transaction((tx) => createPurchase(tx, input)))
      })
      api.put('/purchases/:id', async (req) => {
        const input = parse(purchaseUpdateSchema, req.body)
        await db.transaction((tx) => updatePurchase(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/purchases/:id/status', async (req) => {
        const input = parse(purchaseStatusSchema, req.body)
        await db.transaction((tx) => setPurchaseStatus(tx, idOf(req), input))
        return { ok: true }
      })

      api.post('/purchases/:id/self-issued-receipt', async (req, reply) => {
        const input = parse(selfReceiptSchema, req.body)
        return reply
          .code(201)
          .send(await db.transaction((tx) => createSelfReceipt(tx, files, idOf(req), input)))
      })
      api.get('/buyer', () => lastBuyer(db))
      api.get('/year', (req) => yearFigures(db, parse(yearQuerySchema, req.query).year))

      api.get('/items', (req) => listItems(db, parse(itemQuerySchema, req.query)))
      api.get('/table', (req) => listTable(db, parse(itemQuerySchema, req.query)))
      api.get('/table/export', async (req, reply) => {
        const { body, type, name } = await exportTable(db, parse(tableExportSchema, req.query))
        reply.header('content-disposition', `attachment; filename="${name}"`)
        return reply.type(type).send(body)
      })
      api.get('/items/:id', (req) => getItem(db, idOf(req)))
      api.post('/items', async (req, reply) => {
        const input = parse(itemCreateSchema, req.body)
        const row = await db.transaction((tx) => insertItem(tx, input))
        return reply.code(201).send({ id: row.id })
      })
      api.put('/items/:id', async (req) => {
        const input = parse(itemUpdateSchema, req.body)
        await db.transaction((tx) => updateItem(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/items/:id/scope', async (req) => {
        const input = parse(scopeChangeSchema, req.body)
        await db.transaction((tx) => changeItemScope(tx, idOf(req), input))
        return { ok: true }
      })

      api.post('/items/:id/link', async (req) => {
        const { itemId } = parse(itemLinkSchema, req.body)
        await db.transaction((tx) => linkItem(tx, idOf(req), itemId))
        return { ok: true }
      })
      api.post('/items/:id/no-purchase', async (req) => {
        const input = parse(noPurchaseSchema, req.body)
        await db.transaction((tx) => setNoPurchase(tx, idOf(req), input))
        return { ok: true }
      })

      api.get('/sales', (req) => listSales(db, parse(saleQuerySchema, req.query)))
      api.get('/sales/:id', (req) => getSale(db, idOf(req)))
      api.post('/sales', async (req, reply) => {
        const input = parse(saleCreateSchema, req.body)
        return reply.code(201).send({ id: await db.transaction((tx) => createSale(tx, input)) })
      })
      api.put('/sales/:id', async (req) => {
        const input = parse(saleUpdateSchema, req.body)
        await db.transaction((tx) => updateSale(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/sales/:id/status', async (req) => {
        const input = parse(saleStatusSchema, req.body)
        await db.transaction((tx) => setSaleStatus(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/sales/:id/scope', async (req) => {
        const input = parse(scopeChangeSchema, req.body)
        await db.transaction((tx) => changeSaleScope(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/sales/status', async (req) => {
        const input = parse(saleBulkSchema, req.body)
        await db.transaction((tx) => advanceSales(tx, input))
        return { ok: true }
      })

      api.get('/expenses', (req) => listExpenses(db, parse(expenseQuerySchema, req.query)))
      api.get('/expenses/:id', (req) => getExpense(db, idOf(req)))
      api.post('/expenses', async (req, reply) => {
        const input = parse(expenseCreateSchema, req.body)
        return reply.code(201).send({ id: await db.transaction((tx) => createExpense(tx, input)) })
      })
      api.put('/expenses/:id', async (req) => {
        const input = parse(expenseUpdateSchema, req.body)
        await db.transaction((tx) => updateExpense(tx, idOf(req), input))
        return { ok: true }
      })
      api.post('/expenses/:id/cancel', async (req) => {
        const input = parse(expenseCancelSchema, req.body)
        await db.transaction((tx) => cancelExpense(tx, idOf(req), input))
        return { ok: true }
      })

      api.post('/attachments', async (req, reply) => {
        const { owner, id, kind } = parse(uploadSchema, req.query)
        const body = req.body as Readable | undefined
        if (typeof body?.pipe !== 'function') throw new Problem(415, 'FILE_TYPE')
        // The name travels in a header, because addresses end up in logs.
        let name = ''
        try {
          name = decodeURIComponent(String(req.headers['x-file-name'] ?? ''))
        } catch {}
        return reply.code(201).send(await files.save(db, body, { owner, ownerId: id, kind, name }))
      })
      api.post('/attachments/:id/void', async (req) => {
        const { reason } = parse(voidSchema, req.body)
        await db.transaction((tx) => voidAttachment(tx, idOf(req), reason))
        return { ok: true }
      })
      for (const part of ['file', 'thumbnail'] as const) {
        api.get(`/attachments/:id/${part}`, async (req, reply) => {
          const file = await files.read(db, idOf(req), part === 'thumbnail')
          const download = (req.query as { download?: string }).download !== undefined
          const name = encodeURIComponent(file.name).replace(
            /['()*]/g,
            (c) => `%${c.charCodeAt(0).toString(16)}`,
          )
          // Nothing in an uploaded file may run as part of the app.
          reply.header(
            'content-security-policy',
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
          )
          reply.header(
            'content-disposition',
            `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${name}`,
          )
          return reply.type(file.type).header('content-length', file.size).send(file.stream)
        })
      }

      api.get('/history/:id', (req) => history(db, idOf(req)))

      api.get('/overview', async (): Promise<Overview> => {
        const sum = (condition: ReturnType<typeof sql>) =>
          sql<number>`count(*) filter (where ${condition})::int`
        const [[sales], [purchases], items] = await Promise.all([
          db
            .select({
              toOffer: sum(sql`${sale.status} = 'draft'`),
              missingPurchase: sum(missingPurchase),
              missingVat: sum(missingVat),
              toSend: sum(sql`${sale.status} = 'send_pending'`),
              toComplete: sum(sql`${sale.status} = 'received'`),
              offered: sum(sql`${sale.status} = 'offered'`),
            })
            .from(sale),
          db
            .select({
              incoming: sum(gaps.arrival),
              missingReceipt: sum(gaps.receipt),
              missingSupplier: sum(gaps.supplier),
              missingPrice: sum(gaps.price),
            })
            .from(purchase),
          listItems(db, { q: '', limit: 1, offset: 0 }),
        ])
        if (!sales || !purchases) throw new Error('no result')
        return { ...sales, ...purchases, inStock: items.counts.stock ?? 0 }
      })
    },
    { prefix: '/api/v1' },
  )
}
