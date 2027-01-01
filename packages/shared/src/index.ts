import { z } from './zod.ts'

export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

export const setupSchema = z.object({
  code: z.string().trim().min(1),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
})
export type SetupInput = z.infer<typeof setupSchema>

/** How a session was created. Only `password` is a single factor. */
export const authMethods = ['password', 'totp', 'recovery_code', 'passkey'] as const
export type AuthMethod = (typeof authMethods)[number]

/**
 * What the current session may do.
 * - `enroll`: no second factor exists yet, only setting one up is allowed
 * - `second_factor`: a second factor exists but was not used for this login
 */
export type AccessLevel = 'full' | 'enroll' | 'second_factor'

export interface AppStatus {
  version: string
  setupRequired: boolean
  secondFactorRequired: boolean
  passkeysAvailable: boolean
  insecureHttp: boolean
}

export interface Me {
  email: string
  access: AccessLevel
  method: AuthMethod
  totpEnabled: boolean
  passkeyCount: number
}

export const authEventTypes = [
  'setup',
  'login_success',
  'login_failure',
  'password_accepted',
  'logout',
  'totp_enabled',
  'totp_disabled',
  'recovery_codes_created',
  'passkey_added',
  'passkey_removed',
  'password_changed',
  'session_ended',
  'backup_downloaded',
  'backup_restored',
] as const
export type AuthEventType = (typeof authEventTypes)[number]

export interface AuthEvent {
  id: string
  at: string
  type: AuthEventType
  method: AuthMethod | null
  ip: string | null
  userAgent: string | null
  newDevice: boolean
}

export interface SessionInfo {
  id: string
  createdAt: string
  lastSeenAt: string
  method: AuthMethod
  ip: string | null
  userAgent: string | null
  current: boolean
}

export interface LoginNotices {
  newDevices: AuthEvent[]
  failedAttempts: number
}

export * from './backup.ts'
export * from './german.ts'
export * from './listings.ts'
export * from './money.ts'
export * from './records.ts'
