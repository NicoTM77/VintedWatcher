import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { recordEvent } from '../auth/events.ts'
import type { Db } from '../db/index.ts'
import { parse } from '../problem.ts'
import type { Backup } from './index.ts'

const copySchema = z.object({ copy: z.iso.datetime() })
const CHECK = 5 * 60 * 1000
const STATUS = '/api/v1/restore'

/**
 * Decided by the route that answers, not by the text of the address: `/%61pi/` leads to the same route
 * as `/api/`. Unknown addresses have no route.
 */
export const isApi = (req: FastifyRequest) => (req.routeOptions.url ?? req.url).startsWith('/api/')

/** While a backup is restored, nothing else may read or write. Must be called before all other routes. */
export function lockWhileRestoring(app: FastifyInstance, backup: Backup) {
  app.addHook('onRequest', async (req, reply) => {
    if (!isApi(req) || (req.routeOptions.url === STATUS && req.method === 'GET')) return
    if (backup.restoring()?.active) return reply.code(503).send({ code: 'RESTORING' })
    backup.requests.add(req.raw)
  })
  app.addHook('onResponse', async (req) => {
    backup.requests.delete(req.raw)
  })
}

type Check = (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
interface Deps {
  db: Db
  backup: Backup
  requireFull: Check
  requireFresh: Check
}

export async function registerBackup(app: FastifyInstance, { db, backup, requireFull, requireFresh }: Deps) {
  // Open to everyone, because the logins are replaced as well. It tells only how far the work is.
  app.get(STATUS, async () => ({ restore: backup.restoring() }))

  await app.register(async (api) => {
    api.addHook('onRequest', async (req, reply) => {
      if (!(await requireFull(req, reply))) return reply
    })
    api.get('/api/v1/backup', () => backup.status())
    api.post('/api/v1/backup/setup', async (_req, reply) => {
      await backup.setUp()
      return reply.code(202).send({ ok: true })
    })
    api.post('/api/v1/backup/run', async (_req, reply) => {
      await backup.run(true)
      return reply.code(202).send({ ok: true })
    })
    // A backup contains everything, and restoring one brings old logins back. A session that was left open
    // somewhere is not enough for either.
    const fresh = {
      preHandler: async (req: FastifyRequest, reply: FastifyReply) => {
        if (!(await requireFresh(req, reply))) return reply
      },
    }
    const from = (req: FastifyRequest) => ({ ip: req.ip, userAgent: req.headers['user-agent'] })
    /** Asked before the download, because a browser cannot show the reason if a download is refused. */
    api.get('/api/v1/backup/download/check', fresh, async (req) => {
      await backup.find(parse(copySchema, req.query).copy)
      return { ok: true }
    })
    api.get('/api/v1/backup/download', { ...fresh, exposeHeadRoute: false }, async (req, reply) => {
      const { name, size, stream } = await backup.download(parse(copySchema, req.query).copy)
      await recordEvent(db, { type: 'backup_downloaded', ...from(req) })
      return reply
        .header('content-type', 'application/x-tar')
        .header('content-length', size)
        .header('content-disposition', `attachment; filename="vintedwatcher-${name}.tar"`)
        .send(stream)
    })
    api.post(STATUS, fresh, async (req, reply) => {
      await backup.restore(parse(copySchema, req.body).copy, from(req))
      return reply.code(202).send({ restore: backup.restoring() })
    })
  })

  let timer: NodeJS.Timeout | undefined
  app.addHook('onReady', async () => {
    await backup.forgetInterrupted()
    const tick = () => backup.tick().catch((err) => app.log.error({ err }, 'backup could not start'))
    timer = setInterval(tick, CHECK)
  })
  app.addHook('onClose', async () => {
    clearInterval(timer)
    await backup.stop()
  })
}
