import { passkey } from '@better-auth/passkey'
import type { Me } from '@vw/shared'
import { getAuthTables } from 'better-auth/db'
import { twoFactor } from 'better-auth/plugins'
import { getTableColumns } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema.ts'
import { Client, EMAIL, enrollTotp, PASSWORD, setup, startApp, type TestApp, totpCode } from './helpers.ts'

let t: TestApp
beforeEach(async () => {
  t = await startApp()
})
afterEach(() => t.close())

const addPasskey = async () => {
  const [owner] = await t.db.select().from(schema.user)
  if (!owner) throw new Error('no user')
  await t.db.insert(schema.passkey).values({
    id: 'pk1',
    userId: owner.id,
    publicKey: 'x',
    credentialID: 'x',
    counter: 0,
    deviceType: 'singleDevice',
    backedUp: false,
  })
}

it('has every table and field the login library expects', () => {
  const tables = getAuthTables({ plugins: [twoFactor(), passkey()] })
  const ourTables: Record<string, unknown> = { ...schema }
  for (const [key, table] of Object.entries(tables)) {
    const ours = ourTables[key]
    expect(ours, key).toBeDefined()
    expect(Object.keys(getTableColumns(ours as typeof schema.user))).toEqual(
      expect.arrayContaining(Object.keys(table.fields)),
    )
  }
})

describe('setup', () => {
  it('needs the code and works once', async () => {
    const c = new Client(t)
    const input = { code: 'AAAA-AAAA-AAAA-AAAA', email: EMAIL, password: PASSWORD }
    expect((await c.get('/api/v1/status')).body.setupRequired).toBe(true)
    expect((await c.post('/api/v1/setup', input)).status).toBe(403)

    const attempts = await Promise.all(
      [1, 2, 3].map(() => c.post('/api/v1/setup', { ...input, code: t.setupCode.toLowerCase() })),
    )
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 403, 403])
    expect(await t.db.select().from(schema.user)).toHaveLength(1)
    expect((await c.get('/api/v1/status')).body.setupRequired).toBe(false)
  })

  it('refuses short passwords and keeps the code valid', async () => {
    const c = new Client(t)
    const short = await c.post('/api/v1/setup', { code: t.setupCode, email: EMAIL, password: 'short' })
    expect(short.status).toBe(400)
    await setup(t)
  })
})

describe('login with second factor', () => {
  beforeEach(() => setup(t))

  it('allows nothing but enrolling until a second factor exists', async () => {
    const c = new Client(t)
    expect((await c.login()).status).toBe(200)
    expect((await c.get('/api/v1/me')).body).toMatchObject({ access: 'enroll', method: 'password' })
    for (const url of ['/api/v1/sessions', '/api/v1/login-history', '/api/v1/login-notices']) {
      expect((await c.get(url)).status, url).toBe(403)
    }
    expect((await c.post('/api/auth/change-password', {})).status).toBe(403)
  })

  it('gives full access after enrolling and asks for the code at the next login', async () => {
    const { client, totpURI } = await enrollTotp(t)
    expect((await client.get('/api/v1/me')).body).toMatchObject({
      access: 'full',
      method: 'totp',
      totpEnabled: true,
    })

    const next = new Client(t)
    expect((await next.login()).body).toMatchObject({ twoFactorRedirect: true })
    expect((await next.get('/api/v1/me')).status).toBe(401)
    expect((await next.post('/api/auth/two-factor/verify-totp', { code: '000000' })).status).toBe(401)
    expect((await next.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })).status).toBe(
      200,
    )
    expect(((await next.get('/api/v1/me')).body as Me).access).toBe('full')
  })

  it('accepts a recovery code only once', async () => {
    const { backupCodes } = await enrollTotp(t)
    const code = backupCodes[0]
    for (const status of [200, 401]) {
      const c = new Client(t)
      await c.login()
      expect((await c.post('/api/auth/two-factor/verify-backup-code', { code })).status).toBe(status)
    }
  })

  it('never remembers a device as trusted', async () => {
    const { totpURI } = await enrollTotp(t)
    const c = new Client(t)
    await c.login()
    await c.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI), trustDevice: true })
    await c.post('/api/auth/sign-out')
    expect((await c.login()).body).toMatchObject({ twoFactorRedirect: true })
  })

  it('does not accept a password alone when a passkey exists', async () => {
    await addPasskey()
    const c = new Client(t)
    await c.login()
    expect(((await c.get('/api/v1/me')).body as Me).access).toBe('second_factor')
    expect((await c.get('/api/v1/sessions')).status).toBe(403)
    // Setting up another factor would be a way around the passkey.
    expect((await c.post('/api/auth/two-factor/enable', { password: PASSWORD })).status).toBe(403)
    expect((await c.get('/api/auth/passkey/generate-register-options')).status).toBe(403)
    expect((await c.post('/api/auth/passkey/delete-passkey', { id: 'pk1' })).status).toBe(403)
  })

  it('keeps the session valid after a password change and ends the others', async () => {
    const { client, totpURI } = await enrollTotp(t)
    const other = new Client(t)
    await other.login()
    await other.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })

    const newPassword = 'a completely new one'
    const res = await client.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword })
    expect(res.status).toBe(200)
    expect((await client.get('/api/v1/me')).body).toMatchObject({ access: 'full', method: 'totp' })
    expect((await other.get('/api/v1/me')).status).toBe(401)
    expect((await new Client(t).login()).status).toBe(401)
    expect((await new Client(t).login(newPassword)).status).toBe(200)
  })

  it('asks for a new login before sensitive changes', async () => {
    const { client } = await enrollTotp(t)
    await t.db.update(schema.session).set({ createdAt: new Date(Date.now() - 11 * 60_000) })
    expect((await client.get('/api/v1/sessions')).status).toBe(200)
    const res = await client.post('/api/auth/two-factor/disable', { password: PASSWORD })
    expect(res).toMatchObject({ status: 403, body: { code: 'LOGIN_AGAIN' } })
  })

  it('goes back to enrolling when the last second factor is removed', async () => {
    const { client } = await enrollTotp(t)
    expect((await client.post('/api/auth/two-factor/disable', { password: PASSWORD })).status).toBe(200)
    expect(((await client.get('/api/v1/me')).body as Me).access).toBe('enroll')
  })
})

describe('reachable endpoints', () => {
  it('hides everything that is not needed', async () => {
    await setup(t)
    const { client } = await enrollTotp(t)
    const unwanted = [
      '/sign-up/email',
      '/update-user',
      '/update-session',
      '/request-password-reset',
      '/delete-user',
      '/two-factor/get-totp-uri',
      '/passkey/update-passkey',
      '/SIGN-UP/email',
      '/sign-in/email/../../sign-up/email',
      '/constructor',
    ]
    for (const path of unwanted) expect((await client.post(`/api/auth${path}`, {})).status, path).toBe(404)
    expect((await client.get('/api/auth/list-sessions')).status).toBe(404)
  })

  it('refuses changes from other websites', async () => {
    const c = new Client(t)
    const input = { code: t.setupCode, email: EMAIL, password: PASSWORD }
    for (const origin of ['https://evil.example', 'null', '']) {
      const res = await c.post('/api/v1/setup', input, { origin })
      expect(res.body.code, origin).toBe('WRONG_ORIGIN')
    }
  })

  it('marks cookies as secure and sends security headers', async () => {
    await setup(t)
    const res = await new Client(t).login()
    expect(res.raw.cookies.length).toBeGreaterThan(0)
    for (const cookie of res.raw.cookies)
      expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })
    expect(res.headers['content-security-policy']).toContain("default-src 'self'")
    expect(res.headers['strict-transport-security']).toBeDefined()
    expect(res.headers['cache-control']).toBe('no-store')
  })
})
