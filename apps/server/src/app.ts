import { existsSync } from 'node:fs'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import type { AppStatus } from '@vw/shared'
import { sql } from 'drizzle-orm'
import Fastify, { LogController } from 'fastify'
import { createAuth } from './auth/auth.ts'
import { LoginLimiter } from './auth/limiter.ts'
import { registerAuth } from './auth/routes.ts'
import { accountExists } from './auth/setup-code.ts'
import { createBackup } from './backup/index.ts'
import { isApi, lockWhileRestoring, registerBackup } from './backup/routes.ts'
import type { StartTool } from './backup/tools.ts'
import type { Config } from './config.ts'
import type { Db } from './db/index.ts'
import { type Http, http } from './listings/http.ts'
import { createListings } from './listings/index.ts'
import { Problem } from './problem.ts'
import { openFileStore } from './records/files.ts'
import { registerRecords } from './records/routes.ts'

export const VERSION = process.env.APP_VERSION || 'development'

export async function buildApp(config: Config, db: Db, outgoing: Http = http, tool?: StartTool) {
  const app = Fastify({
    logger: { level: config.logLevel },
    // Requests are not logged one by one. Errors and failed logins are.
    logController: new LogController({ disableRequestLogging: true }),
    // Without listed proxies, forwarding headers are ignored, because anyone could send them.
    trustProxy: config.trustedProxies.length > 0 ? config.trustedProxies : false,
    bodyLimit: 64 * 1024,
    // Long enough for a receipt over a slow mobile connection. Without it, nobody would ever be cut off.
    requestTimeout: 10 * 60_000,
  })

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    strictTransportSecurity: config.isHttps ? { maxAge: 31_536_000, includeSubDomains: false } : false,
    // Browsers ignore this header on plain http and log a warning for it.
    crossOriginOpenerPolicy: config.passkeysAvailable,
    originAgentCluster: config.passkeysAvailable,
  })

  let warned = false
  app.addHook('onRequest', async (req, reply) => {
    if (!warned && config.trustedProxies.length === 0 && req.headers['x-forwarded-for']) {
      warned = true
      req.log.warn(
        { from: req.socket.remoteAddress },
        'A request came through a proxy, but TRUSTED_PROXIES is empty. All visitors count as one address, ' +
          'so strangers can block your login. If "from" is your own proxy, set TRUSTED_PROXIES to it.',
      )
    }
    if (isApi(req)) reply.header('cache-control', 'no-store')
    // Checked for every address, not only for those that look like the API.
    const changesData = req.method !== 'GET' && req.method !== 'HEAD'
    if (changesData && req.headers.origin !== config.origin) {
      return reply.code(403).send({ code: 'WRONG_ORIGIN' })
    }
  })

  const backup = createBackup({
    config,
    db,
    version: VERSION,
    log: app.log,
    ...(tool ? { start: tool } : {}),
  })
  lockWhileRestoring(app, backup)

  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    if (error instanceof Problem) return reply.code(error.statusCode).send({ code: error.code })
    const status = error.statusCode ?? 500
    if (status < 500) return reply.code(status).send({ code: 'INVALID_REQUEST' })
    req.log.error({ err: error, method: req.method, path: req.url.split('?')[0] }, 'request failed')
    return reply.code(500).send({ code: 'INTERNAL_ERROR' })
  })

  app.get('/healthz', async (_req, reply) => {
    try {
      await db.execute(sql`select 1`)
      return { ok: true }
    } catch {
      return reply.code(503).send({ ok: false })
    }
  })

  app.get('/api/v1/status', async (): Promise<AppStatus> => {
    return {
      version: VERSION,
      setupRequired: !(await accountExists(db)),
      secondFactorRequired: config.require2fa,
      passkeysAvailable: config.passkeysAvailable,
      insecureHttp: !config.isHttps && config.hostname !== 'localhost',
    }
  })

  // Only for the places that ask for it. Guessing of secrets has its own, much lower limits.
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => new Problem(429, 'TOO_MANY_REQUESTS'),
  })
  const { requireFull, requireFresh } = registerAuth(app, {
    config,
    db,
    auth: createAuth(config, db),
    limiter: new LoginLimiter(),
  })
  await registerRecords(app, {
    db,
    files: await openFileStore(config.dataDir),
    listings: createListings(config, outgoing),
    requireFull,
  })

  await registerBackup(app, { db, backup, requireFull, requireFresh })

  const webDir = config.webDir
  if (webDir && existsSync(webDir)) {
    await app.register(fastifyStatic, {
      root: webDir,
      cacheControl: false,
      setHeaders: (reply, path) => {
        // Files in assets carry a hash in their name. Everything else must be checked for updates.
        const cache = path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
        reply.header('cache-control', cache)
      },
    })
  }
  app.setNotFoundHandler((req, reply) => {
    const isPage =
      req.method === 'GET' && !req.url.startsWith('/api/') && !/\.\w+$/.test(req.url.split('?')[0] ?? '')
    if (webDir && isPage) return reply.sendFile('index.html')
    return reply.code(404).send({ code: 'NOT_FOUND' })
  })

  return app
}
