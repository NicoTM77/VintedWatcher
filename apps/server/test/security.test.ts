import { afterEach, describe, expect, it } from 'vitest'
import { deleteOldEvents } from '../src/auth/events.ts'
import { LoginLimiter } from '../src/auth/limiter.ts'
import {
  Client,
  enrollTotp,
  PASSWORD,
  setup,
  startApp,
  startSignedIn,
  type TestApp,
  totpCode,
} from './helpers.ts'

let running: TestApp | undefined
afterEach(async () => {
  await running?.close()
  running = undefined
})

const count = (values: number[]) => {
  const n: Record<number, number> = {}
  for (const v of values) n[v] = (n[v] ?? 0) + 1
  return n
}

describe('attacks from outside', () => {
  it('refuses changes from other sites, however the address is written', async () => {
    const { t, client: c } = await startSignedIn()
    running = t
    const cookie = [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    for (const url of [
      '/api/v1/login-notices/acknowledge',
      '/%61pi/v1/login-notices/acknowledge',
      '/%61%70%69/auth/sign-out',
      '/nothing',
    ])
      for (const origin of ['https://evil.example', undefined]) {
        const headers = { cookie, ...(origin ? { origin } : {}) }
        const res = await t.app.inject({ method: 'POST', url, headers, payload: {} })
        expect(res.json(), `${url} from ${origin}`).toEqual({ code: 'WRONG_ORIGIN' })
      }
    const read = await t.app.inject({ url: '/%61pi/v1/overview', headers: { cookie } })
    expect(read.headers['cache-control']).toBe('no-store')
  })

  it('limits many guesses at once like many in a row', async () => {
    const t = await startApp()
    running = t
    await setup(t)
    const c = new Client(t)
    const all: number[] = []
    for (let i = 0; i < 6; i++) {
      const burst = Array.from({ length: 20 }, () => c.login('wrong password 123'))
      all.push(...(await Promise.all(burst)).map((r) => r.status))
    }
    expect(count(all)[401]).toBeLessThanOrEqual(11)
    const refused = await c.login()
    expect([refused.status, refused.body.code]).toEqual([429, 'TOO_MANY_ATTEMPTS'])
  }, 60_000)

  it('limits requests to the login per address, without blocking others', async () => {
    const { t, client: c } = await startSignedIn({ TRUSTED_PROXIES: '127.0.0.1' })
    running = t
    const from = (ip: string, url: string, method: 'GET' | 'POST' = 'GET') =>
      t.app.inject({
        method,
        url,
        headers: { origin: t.config.origin, 'x-forwarded-for': ip },
        ...(method === 'POST' ? { payload: {} } : {}),
      })
    const acknowledge = '/api/v1/login-notices/acknowledge'
    for (const [url, method, usual] of [
      ['/api/auth/passkey/list-user-passkeys', 'GET', 401],
      ['/api/auth/sign-out', 'POST', 200],
      [acknowledge, 'POST', 401],
    ] as const) {
      const all: number[] = []
      // One IPv6 user has a whole network of addresses, which count as one.
      for (let i = 0; i < 310; i++) all.push((await from(`2001:db8::${i + 1}`, url, method)).statusCode)
      expect(count(all), url).toEqual({ [usual]: 300, 429: 10 })
      const refused = await from('2001:db8::1', url, method)
      expect(refused.json()).toEqual({ code: 'TOO_MANY_REQUESTS' })
      expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0)
      expect((await from('192.0.2.9', url, method)).statusCode).toBe(usual)
    }
    expect((await c.post(acknowledge, {})).status).toBe(200)
  }, 60_000)

  it('leaves room for others while one address tries a lot', async () => {
    const limiter = new LoginLimiter()
    let finish = () => {}
    const blocker = new Promise<void>((resolve) => {
      finish = resolve
    })
    const open = Array.from({ length: 50 }, () =>
      limiter.attempt('192.0.2.1', () => limiter.withSlot(() => blocker.then(() => 'done'))),
    )
    const other = limiter.attempt('192.0.2.2', () => limiter.withSlot(async () => 'owner'))
    finish()
    expect((await Promise.all(open)).filter((r) => r === 'done')).toHaveLength(4)
    expect(await other).toBe('owner')
    expect(await limiter.attempt('192.0.2.1', async () => 'again')).toBe('again')
  })

  it('accepts a code of the authenticator app only once', async () => {
    const t = await startApp()
    running = t
    await setup(t)
    const { totpURI } = await enrollTotp(t)
    const code = totpCode(totpURI)
    const signIn = async () => {
      const c = new Client(t)
      await c.login()
      return c.post('/api/auth/two-factor/verify-totp', { code })
    }
    const both = await Promise.all([signIn(), signIn()])
    expect(both.map((r) => r.status).sort()).toEqual([200, 401])
    expect((await signIn()).body.code).toBe('INVALID_CODE')
  }, 30_000)
})

describe('a stolen session', () => {
  it('cannot be used to guess the password', async () => {
    const { t, client: c } = await startSignedIn()
    running = t
    const change = (currentPassword: string) =>
      c.post('/api/auth/change-password', { currentPassword, newPassword: 'another good password' })
    for (let i = 0; i < 10; i++)
      expect((await change(`wrong password ${i}`)).body.code).toBe('INVALID_PASSWORD')
    expect((await change(PASSWORD)).status).toBe(429)
    expect((await c.post('/api/auth/two-factor/enable', { password: PASSWORD })).status).toBe(429)
    expect((await c.get('/api/v1/login-notices')).body.failedAttempts).toBe(10)
  }, 60_000)
})

describe('filling up the server', () => {
  it('keeps a limited number of failed logins and all others', async () => {
    const t = await startApp()
    running = t
    await t.pool.query(`insert into auth_event(type, at) select 'login_failure', now() - n * interval '1 second'
      from generate_series(1, 50) n`)
    await t.pool.query(`insert into auth_event(type, at) values ('login_success', now() - interval '1 hour')`)
    await deleteOldEvents(t.db, 365, 20)
    const { rows } = await t.pool.query(
      'select type, count(*)::int as n from auth_event group by 1 order by 1',
    )
    expect(rows).toEqual([
      { type: 'login_failure', n: 20 },
      { type: 'login_success', n: 1 },
    ])
    await deleteOldEvents(t.db, 365, 20)
    expect((await t.pool.query('select 1 from auth_event')).rowCount).toBe(21)
  })

  it('refuses a search that the database cannot compare', async () => {
    const { t, client: c } = await startSignedIn()
    running = t
    for (const list of ['items', 'table', 'purchases', 'sales', 'expenses'])
      expect((await c.get(`/api/v1/${list}?q=a%00b`)).status).toBe(400)
  })
})
