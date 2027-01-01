import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { parse } from '../problem.ts'
import type { Backup } from './index.ts'

const copySchema = z.object({ copy: z.iso.datetime() })
const CHECK = 5 * 60 * 1000
const STATUS = '/api/v1/restore'

/** While a backup is restored, nothing else may read or write. Must be called before all other routes. */
export function lockWhileRestoring(app: FastifyInstance, backup: Backup) {
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/') || (req.url === STATUS && req.method === 'GET')) return
    if (backup.restoring()?.active) return reply.code(503).send({ code: 'RESTORING' })
    backup.requests.add(req.raw)
  })
  app.addHook('onResponse', async (req) => {
    backup.requests.delete(req.raw)
  })
}

interface Deps {
  backup: Backup
  requireFull: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>
}

export async function registerBackup(app: FastifyInstance, { backup, requireFull }: Deps) {
  // Open to everyone, because the logins are replaced as well. It tells only how far the work is.
  app.get(STATUS, async () => ({ restore: backup.restoring() }))

  await app.register(async (api) => {
    api.addHook('preHandler', async (req, reply) => {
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
    api.get('/api/v1/backup/download', async (req, reply) => {
      const { name, size, stream } = await backup.download(parse(copySchema, req.query).copy)
      return reply
        .header('content-type', 'application/x-tar')
        .header('content-length', size)
        .header('content-disposition', `attachment; filename="vintedwatcher-${name}.tar"`)
        .send(stream)
    })
    api.post(STATUS, async (req, reply) => {
      await backup.restore(parse(copySchema, req.body).copy)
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
