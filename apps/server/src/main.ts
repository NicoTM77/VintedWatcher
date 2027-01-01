import { fileURLToPath } from 'node:url'
import { buildApp, VERSION } from './app.ts'
import { deleteOldEvents } from './auth/events.ts'
import { accountExists, createSetupCode } from './auth/setup-code.ts'
import { restore } from './backup/restore.ts'
import { loadConfig } from './config.ts'
import { connect, runMigrations } from './db/index.ts'
import { account, passkey, session, twoFactor, user, verification } from './db/schema.ts'

const defaultMigrations = fileURLToPath(new URL('../migrations', import.meta.url))

function showSetupCode(code: string) {
  console.log(`\n  No account exists yet. Open the app and enter this setup code:\n\n      ${code}\n`)
}

/** Removes the account and every login method. Business records do not depend on it and stay. */
async function resetLogin() {
  const { pool, db } = connect(loadConfig(process.env).databaseUrl)
  await db.transaction(async (tx) => {
    for (const table of [passkey, twoFactor, session, account, verification, user]) await tx.delete(table)
  })
  showSetupCode(await createSetupCode(db))
  await pool.end()
}

async function serve() {
  const loaded = loadConfig(process.env)
  const migrationsDir = loaded.migrationsDir ?? defaultMigrations
  const config = { ...loaded, migrationsDir }
  const { pool, db } = connect(config.databaseUrl)
  await runMigrations(pool, migrationsDir)

  const app = await buildApp(config, db)
  pool.on('error', (err) => app.log.error({ err }, 'database connection lost'))
  if (!config.require2fa) app.log.warn('REQUIRE_2FA is off. Use this for testing only.')
  if (!(await accountExists(db))) showSetupCode(await createSetupCode(db))

  const cleanup = () =>
    deleteOldEvents(db, config.loginHistoryDays).catch((err) => app.log.error({ err }, 'cleanup failed'))
  await cleanup()
  const timer = setInterval(cleanup, 24 * 60 * 60 * 1000)

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, async () => {
      clearInterval(timer)
      await app.close()
      await pool.end()
    })
  }
  await app.listen({ host: config.host, port: config.port })
  app.log.info({ version: VERSION, origin: config.origin }, 'ready')
}

/** Brings back a backup: restore [name | latest] [--replace] */
async function restoreBackup() {
  const args = process.argv.slice(3)
  const config = loadConfig(process.env)
  const complete = await restore({
    config,
    migrationsDir: config.migrationsDir ?? defaultMigrations,
    wanted: args.find((a) => !a.startsWith('--')),
    replace: args.includes('--replace'),
  })
  if (!complete && args.length > 0) process.exitCode = 1
}

const command = process.argv[2] ?? 'serve'
const commands: Record<string, () => Promise<void>> = {
  serve,
  'reset-login': resetLogin,
  restore: restoreBackup,
}
const run = commands[command]
if (!run) {
  console.error(`Unknown command "${command}". Available: ${Object.keys(commands).join(', ')}`)
  process.exit(2)
}
run().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
