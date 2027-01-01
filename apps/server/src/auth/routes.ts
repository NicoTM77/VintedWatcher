import { setTimeout as sleep } from 'node:timers/promises'
import { type AuthEventType, type AuthMethod, type Me, type SessionInfo, setupSchema } from '@vw/shared'
import { and, count, desc, eq, gt, ne } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Config } from '../config.ts'
import type { Db } from '../db/index.ts'
import { passkey, session as sessionTable } from '../db/schema.ts'
import { accessLevel, authRoutes, forbiddenBodyFields } from './access.ts'
import { AUTH_METHOD_HEADER, type Auth, CLIENT_IP_HEADER, FRESH_LOGIN_SECONDS } from './auth.ts'
import { acknowledgeNotices, listEvents, loginNotices, newDeviceId, recordEvent } from './events.ts'
import type { LoginLimiter } from './limiter.ts'
import { consumeSetupCode } from './setup-code.ts'

interface Deps {
  config: Config
  db: Db
  auth: Auth
  limiter: LoginLimiter
}

/** Endpoints that check a secret. A 4xx answer from them is a failed login. */
const loginPaths: Record<string, AuthMethod> = {
  '/sign-in/email': 'password',
  '/two-factor/verify-totp': 'totp',
  '/two-factor/verify-backup-code': 'recovery_code',
  '/passkey/verify-authentication': 'passkey',
}

const changeEvents: Record<string, AuthEventType> = {
  '/two-factor/disable': 'totp_disabled',
  '/two-factor/generate-backup-codes': 'recovery_codes_created',
  '/passkey/verify-registration': 'passkey_added',
  '/passkey/delete-passkey': 'passkey_removed',
  '/change-password': 'password_changed',
}

const DEVICE_COOKIE = 'vw_device'
const deviceOf = (req: FastifyRequest) =>
  new RegExp(`(?:^|; )${DEVICE_COOKIE}=([\\w-]{32})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1]

export function registerAuth(app: FastifyInstance, { config, db, auth, limiter }: Deps) {
  /** Headers for Better Auth. The client address is set here and never accepted from outside. */
  const authHeaders = (req: FastifyRequest) => {
    const headers = new Headers()
    for (const name of ['cookie', 'origin', 'user-agent'] as const) {
      const value = req.headers[name]
      if (value) headers.set(name, value)
    }
    headers.set('content-type', 'application/json')
    headers.set(CLIENT_IP_HEADER, req.ip)
    return headers
  }

  const loadSession = async (req: FastifyRequest) => {
    const current = await auth.api.getSession({ headers: authHeaders(req) })
    if (!current) return null
    const [keys] = await db.select({ n: count() }).from(passkey).where(eq(passkey.userId, current.user.id))
    const state = {
      method: current.session.authMethod as AuthMethod,
      totpEnabled: current.user.twoFactorEnabled === true,
      passkeyCount: keys?.n ?? 0,
    }
    const age = (Date.now() - current.session.createdAt.getTime()) / 1000
    return {
      ...state,
      id: current.session.id,
      userId: current.user.id,
      email: current.user.email,
      access: accessLevel(state, config.require2fa),
      fresh: age < FRESH_LOGIN_SECONDS,
    }
  }

  const requireFull = async (req: FastifyRequest, reply: FastifyReply) => {
    const current = await loadSession(req)
    if (!current) {
      await reply.code(401).send({ code: 'UNAUTHENTICATED' })
      return null
    }
    if (current.access !== 'full') {
      await reply.code(403).send({ code: 'SECOND_FACTOR_REQUIRED', access: current.access })
      return null
    }
    return current
  }

  const record = (
    req: FastifyRequest,
    type: AuthEventType,
    method: AuthMethod | null = null,
    device?: string | undefined,
  ) => {
    if (type === 'login_failure') {
      // Fixed format for tools such as fail2ban.
      req.log.warn({ event: 'login_failure', ip: req.ip, method }, 'login_failure')
    }
    return recordEvent(db, { type, method, ip: req.ip, userAgent: req.headers['user-agent'], device })
  }

  /** Whether a correct password still has to be followed by a code or passkey. */
  const needsSecondFactor = async (answer: string) => {
    if (answer.includes('"twoFactorRedirect":true')) return true
    const [key] = await db.select({ id: passkey.id }).from(passkey).limit(1)
    return key !== undefined
  }

  /** Runs a check of a secret with the limits against guessing. */
  const guarded = async <T>(req: FastifyRequest, reply: FastifyReply, work: () => Promise<T>) => {
    const retryAfter = limiter.retryAfter(req.ip)
    if (retryAfter > 0) {
      await reply.code(429).header('retry-after', retryAfter).send({ code: 'TOO_MANY_ATTEMPTS', retryAfter })
      return null
    }
    const delay = limiter.delayMs()
    if (delay > 0) await sleep(delay)
    const result = await limiter.withSlot(work)
    if (result === null) await reply.code(503).send({ code: 'BUSY' })
    return result
  }

  app.post('/api/v1/setup', async (req, reply) => {
    const input = setupSchema.safeParse(req.body)
    if (!input.success) return reply.code(400).send({ code: 'INVALID_INPUT' })
    const { code, email, password } = input.data
    const created = await guarded(req, reply, async () => {
      if (!(await consumeSetupCode(db, code))) return 'wrong_code' as const
      const ctx = await auth.$context
      const user = await ctx.internalAdapter.createUser(
        { email, name: email, emailVerified: true },
        { method: 'email-password' },
      )
      await ctx.internalAdapter.linkAccount({
        userId: user.id,
        providerId: 'credential',
        accountId: user.id,
        password: await ctx.password.hash(password),
      })
      return 'created' as const
    })
    if (created === null) return reply
    if (created === 'wrong_code') {
      limiter.failure(req.ip)
      return reply.code(403).send({ code: 'INVALID_SETUP_CODE' })
    }
    limiter.success(req.ip)
    await record(req, 'setup')
    return reply.code(201).send({ ok: true })
  })

  app.route<{ Params: { '*': string }; Body: Record<string, unknown> | undefined }>({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    handler: async (req, reply) => {
      const path = `/${req.params['*']}`
      const route = Object.hasOwn(authRoutes, path) ? authRoutes[path] : undefined
      if (!route || route.method !== req.method) return reply.code(404).send({ code: 'NOT_FOUND' })

      const before = await loadSession(req)
      if (route.access !== 'public') {
        if (!before) return reply.code(401).send({ code: 'UNAUTHENTICATED' })
        const allowed = before.access === 'full' || (before.access === 'enroll' && route.access === 'enroll')
        if (!allowed) return reply.code(403).send({ code: 'SECOND_FACTOR_REQUIRED', access: before.access })
        if (route.fresh && !before.fresh) return reply.code(403).send({ code: 'LOGIN_AGAIN' })
      }

      const body = { ...(req.body ?? {}) }
      for (const field of forbiddenBodyFields) delete body[field]
      if (path === '/change-password') body.revokeOtherSessions = true

      const headers = authHeaders(req)
      if (before) headers.set(AUTH_METHOD_HEADER, before.method)
      const call = () =>
        auth.handler(
          new Request(`${config.origin}/api/auth${path}`, {
            method: route.method,
            headers,
            ...(route.method === 'POST' ? { body: JSON.stringify(body) } : {}),
          }),
        )
      const loginMethod = loginPaths[path]
      const response = loginMethod ? await guarded(req, reply, call) : await call()
      if (response === null) return reply

      const text = await response.text()
      const ok = response.ok
      const cookies = response.headers.getSetCookie()
      if (loginMethod) {
        // With an existing session this endpoint confirms a new authenticator app instead of a login.
        const enrolling = path === '/two-factor/verify-totp' && before !== null
        // Signing in replaces the session this browser had before.
        if (ok && before && !enrolling) await db.delete(sessionTable).where(eq(sessionTable.id, before.id))
        if (!ok && response.status < 500) {
          limiter.failure(req.ip)
          if (!enrolling) await record(req, 'login_failure', loginMethod)
        } else if (ok && enrolling) {
          limiter.success(req.ip)
          if (!before.totpEnabled) await record(req, 'totp_enabled')
        } else if (ok && loginMethod === 'password' && (await needsSecondFactor(text))) {
          // Not a login yet: the device does not become known and the slowdown stays.
          await record(req, 'password_accepted', 'password')
        } else if (ok) {
          limiter.success(req.ip)
          const device = deviceOf(req) ?? newDeviceId()
          cookies.push(
            `${DEVICE_COOKIE}=${device}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${config.isHttps ? '; Secure' : ''}`,
          )
          await record(req, 'login_success', loginMethod, device)
        }
      } else if (ok && path === '/sign-out') {
        if (before) await record(req, 'logout')
      } else if (ok && changeEvents[path]) {
        await record(req, changeEvents[path])
        if (path === '/passkey/verify-registration' && before?.method === 'password') {
          // The passkey was just used on this device, so the session counts as signed in with it.
          await db.update(sessionTable).set({ authMethod: 'passkey' }).where(eq(sessionTable.id, before.id))
        }
      }

      reply.code(response.status)
      if (cookies.length > 0) reply.header('set-cookie', cookies)
      return reply.type(response.headers.get('content-type') ?? 'application/json').send(text)
    },
  })

  app.get('/api/v1/me', async (req, reply) => {
    const current = await loadSession(req)
    if (!current) return reply.code(401).send({ code: 'UNAUTHENTICATED' })
    const { email, access, method, totpEnabled, passkeyCount } = current
    return { email, access, method, totpEnabled, passkeyCount } satisfies Me
  })

  app.get('/api/v1/sessions', async (req, reply) => {
    const current = await requireFull(req, reply)
    if (!current) return reply
    const rows = await db
      .select()
      .from(sessionTable)
      .where(and(eq(sessionTable.userId, current.userId), gt(sessionTable.expiresAt, new Date())))
      .orderBy(desc(sessionTable.updatedAt))
    return rows.map(
      (row): SessionInfo => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.updatedAt.toISOString(),
        method: row.authMethod,
        ip: row.ipAddress,
        userAgent: row.userAgent,
        current: row.id === current.id,
      }),
    )
  })

  app.delete<{ Params: { id: string } }>('/api/v1/sessions/:id', async (req, reply) => {
    const current = await requireFull(req, reply)
    if (!current) return reply
    const target =
      req.params.id === 'others' ? ne(sessionTable.id, current.id) : eq(sessionTable.id, req.params.id)
    const ended = await db
      .delete(sessionTable)
      .where(and(eq(sessionTable.userId, current.userId), target))
      .returning({ id: sessionTable.id })
    if (ended.length > 0) await record(req, 'session_ended')
    return { ended: ended.length }
  })

  const pageSchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  })
  app.get('/api/v1/login-history', async (req, reply) => {
    if (!(await requireFull(req, reply))) return reply
    const page = pageSchema.safeParse(req.query)
    if (!page.success) return reply.code(400).send({ code: 'INVALID_INPUT' })
    return listEvents(db, page.data.limit, page.data.offset)
  })

  app.get('/api/v1/login-notices', async (req, reply) => {
    if (!(await requireFull(req, reply))) return reply
    return loginNotices(db)
  })

  app.post('/api/v1/login-notices/acknowledge', async (req, reply) => {
    if (!(await requireFull(req, reply))) return reply
    await acknowledgeNotices(db)
    return { ok: true }
  })

  return { requireFull }
}
