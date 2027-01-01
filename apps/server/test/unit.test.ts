import { describe, expect, it } from 'vitest'
import { accessLevel } from '../src/auth/access.ts'
import { addressKey, LoginLimiter } from '../src/auth/limiter.ts'
import { loadConfig } from '../src/config.ts'

const env = { DATABASE_URL: 'postgres://x', AUTH_SECRET: 'x'.repeat(32) }

describe('configuration', () => {
  it('refuses plain http unless it is local or explicitly allowed', () => {
    const load = (PUBLIC_URL: string, extra = {}) => loadConfig({ ...env, PUBLIC_URL, ...extra })
    expect(() => load('http://192.168.1.5:3000')).toThrow('ALLOW_HTTP')
    expect(load('http://192.168.1.5:3000', { ALLOW_HTTP: 'true' }).passkeysAvailable).toBe(false)
    expect(load('http://localhost:3000').passkeysAvailable).toBe(true)
    expect(load('https://vw.example.test/').origin).toBe('https://vw.example.test')
    expect(load('https://192.168.1.5').passkeysAvailable).toBe(false)
  })
  it('requires a second factor by default and names what is missing', () => {
    expect(loadConfig({ ...env, PUBLIC_URL: 'https://a.test', REQUIRE_2FA: '' }).require2fa).toBe(true)
    expect(() => loadConfig({ PUBLIC_URL: 'https://a.test' })).toThrow(/DATABASE_URL[\s\S]*AUTH_SECRET/)
    expect(() => loadConfig({ ...env, PUBLIC_URL: 'ftp://a.test' })).toThrow('PUBLIC_URL')
  })
})

describe('access', () => {
  it.each([
    ['password', false, 0, true, 'enroll'],
    ['password', false, 0, false, 'full'],
    ['password', true, 0, false, 'second_factor'],
    ['password', false, 1, true, 'second_factor'],
    ['totp', true, 0, true, 'full'],
    ['passkey', false, 1, true, 'full'],
    ['recovery_code', true, 0, true, 'full'],
    ['totp', false, 0, true, 'enroll'],
  ] as const)(
    '%s, totp %s, %i passkeys, required %s: %s',
    (method, totpEnabled, passkeyCount, required, expected) => {
      expect(accessLevel({ method, totpEnabled, passkeyCount }, required)).toBe(expected)
    },
  )
})

describe('limiter', () => {
  it('treats an IPv6 network as one address', () => {
    expect(addressKey('2001:db8:1:2:3:4:5:6')).toBe(addressKey('2001:db8:1:2::1'))
    expect(addressKey('2001:db8:1:2::1')).not.toBe(addressKey('2001:db8:1:3::1'))
    expect(addressKey('::ffff:192.0.2.1')).toBe('192.0.2.1')
  })
  it('blocks one address for a while but never the whole account', () => {
    let now = 0
    const limiter = new LoginLimiter(() => now)
    for (let i = 0; i < 50; i++) limiter.failure('192.0.2.1')
    expect(limiter.retryAfter('192.0.2.1')).toBe(900)
    expect(limiter.retryAfter('192.0.2.2')).toBe(0)
    expect(limiter.delayMs()).toBe(3000)
    now += 15 * 60_000
    expect(limiter.retryAfter('192.0.2.1')).toBe(0)
    limiter.success('192.0.2.2')
    expect(limiter.delayMs()).toBe(0)
  })
  it('runs two checks at once, queues some and refuses the rest', async () => {
    const limiter = new LoginLimiter()
    let running = 0
    let peak = 0
    const work = async () => {
      peak = Math.max(peak, ++running)
      await new Promise((r) => setTimeout(r, 2))
      running--
      return true
    }
    const results = await Promise.all(Array.from({ length: 30 }, () => limiter.withSlot(work)))
    expect(peak).toBe(2)
    expect(results.filter((r) => r === null)).toHaveLength(8)
    expect(await limiter.withSlot(work)).toBe(true)
  })
})
