import type { Me } from '@vw/shared'
import { describe, expect, it } from 'vitest'
import * as schema from '../src/db/schema.ts'
import { Client, setup, startApp } from './helpers.ts'

describe('configuration', () => {
  it('uses the address from a trusted proxy', async () => {
    const proxied = await startApp({ TRUSTED_PROXIES: '127.0.0.1' })
    try {
      await setup(proxied)
      await new Client(proxied, { 'x-forwarded-for': '203.0.113.9' }).login('wrong password')
      const events = await proxied.db.select().from(schema.authEvent)
      expect(events.find((e) => e.type === 'login_failure')?.ip).toBe('203.0.113.9')
    } finally {
      await proxied.close()
    }
  })

  it('allows a password alone when the second factor is switched off for testing', async () => {
    const relaxed = await startApp({ REQUIRE_2FA: 'false' })
    try {
      await setup(relaxed)
      const c = new Client(relaxed)
      await c.login()
      expect(((await c.get('/api/v1/me')).body as Me).access).toBe('full')
    } finally {
      await relaxed.close()
    }
  })
})
