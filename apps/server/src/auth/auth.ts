import { passkey } from '@better-auth/passkey'
import { type AuthMethod, authMethods, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@vw/shared'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { twoFactor } from 'better-auth/plugins'
import type { Config } from '../config.ts'
import type { Db } from '../db/index.ts'
import * as schema from '../db/schema.ts'

// Set by our own routes on the internal request. Values sent by a browser never reach Better Auth.
export const CLIENT_IP_HEADER = 'x-vw-client-ip'
export const AUTH_METHOD_HEADER = 'x-vw-auth-method'
/** Sensitive actions need a login that is at most this old. */
export const FRESH_LOGIN_SECONDS = 10 * 60

const methodByPath: Record<string, AuthMethod> = {
  '/sign-in/email': 'password',
  '/two-factor/verify-totp': 'totp',
  '/two-factor/verify-backup-code': 'recovery_code',
  '/passkey/verify-authentication': 'passkey',
}

export function createAuth(config: Config, db: Db) {
  return betterAuth({
    appName: 'VintedWatcher',
    baseURL: config.origin,
    basePath: '/api/auth',
    secret: config.authSecret,
    trustedOrigins: [config.origin],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    telemetry: { enabled: false },
    logger: { level: 'error' },
    // LoginLimiter does this, including the account-wide slowdown.
    rateLimit: { enabled: false },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    session: {
      expiresIn: 14 * 24 * 60 * 60,
      updateAge: 60 * 60,
      freshAge: FRESH_LOGIN_SECONDS,
      additionalFields: {
        authMethod: { type: 'string', required: true, defaultValue: 'password', input: false },
      },
    },
    advanced: {
      cookiePrefix: 'vw',
      useSecureCookies: config.isHttps,
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
    },
    databaseHooks: {
      session: {
        create: {
          // The method is taken from the endpoint. When a session is merely replaced, for example
          // after a password change, it keeps its method. Anything unknown counts as the weakest.
          before: async (session, ctx) => {
            const previous = authMethods.find((m) => m === ctx?.headers?.get(AUTH_METHOD_HEADER))
            const authMethod = methodByPath[ctx?.path ?? ''] ?? previous ?? 'password'
            return { data: { ...session, authMethod } }
          },
        },
      },
    },
    plugins: [
      twoFactor({ issuer: 'VintedWatcher' }),
      passkey({
        rpID: config.hostname,
        rpName: 'VintedWatcher',
        origin: config.origin,
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      }),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>
