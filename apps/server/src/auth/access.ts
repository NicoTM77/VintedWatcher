import type { AccessLevel, AuthMethod } from '@vw/shared'

export interface SessionState {
  method: AuthMethod
  totpEnabled: boolean
  passkeyCount: number
}

/** Decides what a session may do. Without the second factor only setup or signing in again is left. */
export function accessLevel(state: SessionState, require2fa: boolean): AccessLevel {
  const hasSecondFactor = state.totpEnabled || state.passkeyCount > 0
  if (!hasSecondFactor) return require2fa ? 'enroll' : 'full'
  // Once a second factor exists it always counts, even when it is not enforced for everyone.
  return state.method === 'password' ? 'second_factor' : 'full'
}

interface AuthRoute {
  method: 'GET' | 'POST'
  /** Lowest access that may call it. `public` needs no session. */
  access: 'public' | 'enroll' | 'full'
  /** Needs a recent login. */
  fresh?: boolean
}

/** The only Better Auth endpoints that are reachable. Everything else answers 404. */
export const authRoutes: Record<string, AuthRoute> = {
  '/sign-in/email': { method: 'POST', access: 'public' },
  '/sign-out': { method: 'POST', access: 'public' },
  '/two-factor/verify-totp': { method: 'POST', access: 'public' },
  '/two-factor/verify-backup-code': { method: 'POST', access: 'public' },
  '/passkey/generate-authenticate-options': { method: 'GET', access: 'public' },
  '/passkey/verify-authentication': { method: 'POST', access: 'public' },
  '/two-factor/enable': { method: 'POST', access: 'enroll', fresh: true },
  '/passkey/generate-register-options': { method: 'GET', access: 'enroll', fresh: true },
  '/passkey/verify-registration': { method: 'POST', access: 'enroll', fresh: true },
  '/two-factor/disable': { method: 'POST', access: 'full', fresh: true },
  '/two-factor/generate-backup-codes': { method: 'POST', access: 'full', fresh: true },
  '/passkey/list-user-passkeys': { method: 'GET', access: 'full' },
  '/passkey/delete-passkey': { method: 'POST', access: 'full', fresh: true },
  '/change-password': { method: 'POST', access: 'full', fresh: true },
}

/** Options that would weaken the login, such as skipping the second factor on a trusted device. */
export const forbiddenBodyFields = [
  'trustDevice',
  'disableSession',
  'createSession',
  'rememberMe',
  'callbackURL',
]
