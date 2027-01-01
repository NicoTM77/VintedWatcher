import { resolve } from 'node:path'
import { z } from 'zod'

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', ''])
    .optional()
    .transform((v) => (v ? v === 'true' : fallback))

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PUBLIC_URL: z.url({ protocol: /^https?$/ }),
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET needs at least 32 characters'),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default('0.0.0.0'),
  ALLOW_HTTP: bool(false),
  REQUIRE_2FA: bool(true),
  TRUSTED_PROXIES: z.string().default(''),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'silent']).default('info'),
  WEB_DIR: z.string().optional(),
  DATA_DIR: z.string().default('data'),
  BACKUP_DIR: z.string().default(''),
  BACKUP_TIME: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time such as 03:00')
    .or(z.literal('').transform(() => '03:00'))
    .default('03:00'),
  MIGRATIONS_DIR: z.string().optional(),
  EBAY_CLIENT_ID: z.string().trim().default(''),
  EBAY_CLIENT_SECRET: z.string().trim().default(''),
  LOGIN_HISTORY_DAYS: z.coerce.number().int().min(1).default(365),
})

export interface Config {
  databaseUrl: string
  origin: string
  hostname: string
  isHttps: boolean
  /** Browsers allow passkeys only over HTTPS or on localhost. */
  passkeysAvailable: boolean
  authSecret: string
  port: number
  host: string
  require2fa: boolean
  trustedProxies: string[]
  logLevel: string
  webDir: string | undefined
  dataDir: string
  migrationsDir: string | undefined
  /** Without it there are no backups, as during development. */
  backupDir: string | undefined
  /** Time of day in Germany. */
  backupTime: string
  loginHistoryDays: number
  /** Access to eBay's interface. Without it, purchases from eBay are entered by hand. */
  ebay: { id: string; secret: string } | null
}

const isIpAddress = (host: string) => /^[\d.]+$/.test(host) || host.startsWith('[')

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`)
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`)
  }
  const e = parsed.data
  const url = new URL(e.PUBLIC_URL)
  const isHttps = url.protocol === 'https:'
  const isLocalhost = url.hostname === 'localhost' || url.hostname.endsWith('.localhost')
  if (!isHttps && !isLocalhost && !e.ALLOW_HTTP) {
    throw new Error(
      'PUBLIC_URL uses plain http. Passwords and receipts would travel unencrypted. ' +
        'Use https, or set ALLOW_HTTP=true for testing in a trusted network.',
    )
  }
  if (Boolean(e.EBAY_CLIENT_ID) !== Boolean(e.EBAY_CLIENT_SECRET))
    throw new Error('EBAY_CLIENT_ID and EBAY_CLIENT_SECRET are only useful together.')
  return {
    databaseUrl: e.DATABASE_URL,
    origin: url.origin,
    hostname: url.hostname,
    isHttps,
    passkeysAvailable: (isHttps || isLocalhost) && !isIpAddress(url.hostname),
    authSecret: e.AUTH_SECRET,
    port: e.PORT,
    host: e.HOST,
    require2fa: e.REQUIRE_2FA,
    trustedProxies: e.TRUSTED_PROXIES.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    logLevel: e.LOG_LEVEL,
    webDir: e.WEB_DIR ? resolve(e.WEB_DIR) : undefined,
    dataDir: resolve(e.DATA_DIR),
    migrationsDir: e.MIGRATIONS_DIR || undefined,
    backupDir: e.BACKUP_DIR ? resolve(e.BACKUP_DIR) : undefined,
    backupTime: e.BACKUP_TIME,
    loginHistoryDays: e.LOGIN_HISTORY_DAYS,
    ebay: e.EBAY_CLIENT_ID ? { id: e.EBAY_CLIENT_ID, secret: e.EBAY_CLIENT_SECRET } : null,
  }
}
