import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema.ts'
import { Client, EMAIL, setup, startApp, type TestApp } from './helpers.ts'

let t: TestApp
beforeEach(async () => {
  t = await startApp()
})
afterEach(() => t.close())

describe('guessing', () => {
  beforeEach(() => setup(t))

  it('blocks an address after ten failures', async () => {
    const c = new Client(t)
    for (let i = 0; i < 10; i++) expect((await c.login('wrong password')).status).toBe(401)
    const blocked = await c.login()
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
  }, 40_000)

  it('ignores forwarding headers from unknown senders', async () => {
    await new Client(t).post(
      '/api/auth/sign-in/email',
      { email: EMAIL, password: 'wrong password' },
      { 'x-forwarded-for': '203.0.113.9', 'x-vw-client-ip': '203.0.113.9' },
    )
    const [event] = await t.db
      .select()
      .from(schema.authEvent)
      .where(eq(schema.authEvent.type, 'login_failure'))
    expect(event?.ip).toBe('127.0.0.1')
  })
})
