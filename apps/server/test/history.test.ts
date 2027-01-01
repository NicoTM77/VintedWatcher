import type { AuthEvent, SessionInfo } from '@vw/shared'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema.ts'
import { Client, enrollTotp, setup, startApp, type TestApp, totpCode } from './helpers.ts'

let t: TestApp
beforeEach(async () => {
  t = await startApp()
})
afterEach(() => t.close())

const history = async (c: Client) => (await c.get('/api/v1/login-history')).body as AuthEvent[]

describe('login history', () => {
  beforeEach(() => setup(t))

  it('records logins, failures and changes', async () => {
    await new Client(t).login('wrong password 1')
    const { client } = await enrollTotp(t)
    const types = (await history(client)).map((e) => e.type)
    expect(types).toEqual(['totp_enabled', 'login_success', 'login_failure', 'setup'])
    expect((await history(client))[2]).toMatchObject({
      method: 'password',
      ip: '127.0.0.1',
      userAgent: 'Test Browser',
    })
  })

  it('reports a login from a new device until it is acknowledged', async () => {
    const { client, totpURI } = await enrollTotp(t)
    const notices = async () => (await client.get('/api/v1/login-notices')).body
    expect(await notices()).toEqual({ newDevices: [], failedAttempts: 0 })

    const phone = new Client(t, { 'user-agent': 'Phone' })
    const signIn = async () => {
      await phone.login()
      await phone.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })
    }
    await signIn()
    expect((await notices()).newDevices).toMatchObject([{ userAgent: 'Phone', method: 'totp' }])

    await client.post('/api/v1/login-notices/acknowledge')
    await phone.post('/api/auth/sign-out')
    await signIn()
    expect((await notices()).newDevices).toEqual([])
  })

  it('does not call a password without the existing passkey a login', async () => {
    const [owner] = await t.db.select().from(schema.user)
    if (!owner) throw new Error('no user')
    const common = { userId: owner.id, publicKey: 'x', counter: 0, deviceType: 'x', backedUp: false }
    await t.db.insert(schema.passkey).values({ ...common, id: 'pk1', credentialID: 'x' })
    const c = new Client(t)
    await c.login()
    const events = await t.db.select().from(schema.authEvent)
    expect(events.map((e) => e.type)).toEqual(['setup', 'password_accepted'])
    expect(c.cookies.has('vw_device')).toBe(false)
  })

  it('replaces the session of the same browser at a new login', async () => {
    const { client, totpURI } = await enrollTotp(t)
    await client.login()
    await client.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })
    expect((await client.get('/api/v1/sessions')).body).toHaveLength(1)
  })

  it('reports repeated failures', async () => {
    const { client } = await enrollTotp(t)
    for (let i = 0; i < 3; i++) await new Client(t).login(`wrong password ${i}`)
    expect((await client.get('/api/v1/login-notices')).body.failedAttempts).toBe(3)
  })

  it('lists sessions and ends one', async () => {
    const { client, totpURI } = await enrollTotp(t)
    const other = new Client(t)
    await other.login()
    await other.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })
    const sessions = (await client.get('/api/v1/sessions')).body as SessionInfo[]
    expect(JSON.stringify(sessions)).not.toContain('token')
    const target = sessions.find((s) => !s.current)
    expect((await client.request('DELETE', `/api/v1/sessions/${target?.id}`)).body).toEqual({ ended: 1 })
    expect((await other.get('/api/v1/me')).status).toBe(401)
    expect((await client.get('/api/v1/me')).status).toBe(200)
  })
})
