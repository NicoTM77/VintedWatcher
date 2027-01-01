import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OTPAuth from 'otpauth'
import pg from 'pg'
import { buildApp } from '../src/app.ts'
import { createSetupCode } from '../src/auth/setup-code.ts'
import type { StartTool } from '../src/backup/tools.ts'
import { loadConfig } from '../src/config.ts'
import { connect, runMigrations } from '../src/db/index.ts'
import type { Http } from '../src/listings/http.ts'

const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://vintedwatcher:development@127.0.0.1:54329/vintedwatcher'

export const ORIGIN = 'https://vw.example.test'
export const EMAIL = 'owner@example.test'
export const PASSWORD = 'correct horse battery'

export const baseEnv = {
  PUBLIC_URL: ORIGIN,
  AUTH_SECRET: randomBytes(32).toString('base64'),
  LOG_LEVEL: 'silent',
}

/** Tests never contact other servers. */
const offline: Http = async ({ url }) => {
  throw new Error(`a test tried to contact ${url.host}`)
}

const migrationsDir = fileURLToPath(new URL('../migrations', import.meta.url))

/** Starts the app on its own empty database. */
export async function startApp(env: NodeJS.ProcessEnv = {}, outgoing?: Http, tool?: StartTool) {
  const name = `vw_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect()
  await admin.query(`create database ${name}`)
  const url = new URL(ADMIN_URL)
  url.pathname = name

  const dataDir = await mkdtemp(join(tmpdir(), 'vw-test-'))
  const config = loadConfig({
    ...baseEnv,
    DATABASE_URL: url.href,
    DATA_DIR: dataDir,
    MIGRATIONS_DIR: migrationsDir,
    ...env,
  })
  const open = async () => {
    const { pool, db } = connect(config.databaseUrl)
    await runMigrations(pool, migrationsDir)
    return { app: await buildApp(config, db, outgoing ?? offline, tool), db, pool }
  }
  const first = await open()
  return {
    ...first,
    config,
    dataDir,
    setupCode: await createSetupCode(first.db),
    /** Starts again with the same database and files, after the first one was stopped. */
    reopen: open,
    close: async ({ app, pool }: Pick<typeof first, 'app' | 'pool'> = first) => {
      await app.close()
      await pool.end()
      await admin.query(`drop database ${name}`)
      await admin.end()
      await rm(dataDir, { recursive: true })
    },
  }
}
export type TestApp = Awaited<ReturnType<typeof startApp>>

/** A small browser: keeps cookies and sends the right origin. */
export class Client {
  cookies = new Map<string, string>()
  private readonly t: Pick<TestApp, 'app'>
  private readonly headers: Record<string, string>

  constructor(t: Pick<TestApp, 'app'>, headers: Record<string, string> = {}) {
    this.t = t
    this.headers = headers
  }

  async request(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, body?: object, headers = {}) {
    const res = await this.t.app.inject({
      method,
      url,
      headers: {
        ...(method === 'GET' ? {} : { origin: ORIGIN }),
        'user-agent': 'Test Browser',
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...this.headers,
        ...headers,
      },
      ...(body ? { payload: body } : {}),
    })
    for (const c of res.cookies) {
      if (c.maxAge === 0 || c.value === '') this.cookies.delete(c.name)
      else this.cookies.set(c.name, encodeURIComponent(c.value))
    }
    const isJson = String(res.headers['content-type']).startsWith('application/json')
    return { status: res.statusCode, body: isJson ? res.json() : undefined, headers: res.headers, raw: res }
  }
  get(url: string, headers = {}) {
    return this.request('GET', url, undefined, headers)
  }
  post(url: string, body: object = {}, headers = {}) {
    return this.request('POST', url, body, headers)
  }
  put(url: string, body: object) {
    return this.request('PUT', url, body)
  }
  upload(query: string, file: Buffer, name = 'beleg.jpg') {
    return this.request('POST', `/api/v1/attachments?${query}`, file, {
      'content-type': 'application/octet-stream',
      'x-file-name': encodeURIComponent(name),
    })
  }
  login(password = PASSWORD, email = EMAIL) {
    return this.post('/api/auth/sign-in/email', { email, password })
  }
}

export async function setup(t: TestApp) {
  const client = new Client(t)
  const res = await client.post('/api/v1/setup', { code: t.setupCode, email: EMAIL, password: PASSWORD })
  if (res.status !== 201) throw new Error(`setup failed: ${res.status} ${JSON.stringify(res.body)}`)
}

export const totpCode = (uri: string) => (OTPAuth.URI.parse(uri) as OTPAuth.TOTP).generate()

/** Signs in and sets up an authenticator app. */
export async function enrollTotp(t: TestApp, client = new Client(t)) {
  await client.login()
  const enabled = await client.post('/api/auth/two-factor/enable', { password: PASSWORD })
  const { totpURI, backupCodes } = enabled.body as { totpURI: string; backupCodes: string[] }
  const verified = await client.post('/api/auth/two-factor/verify-totp', { code: totpCode(totpURI) })
  if (verified.status !== 200) throw new Error(`totp failed: ${JSON.stringify(verified.body)}`)
  return { client, totpURI, backupCodes }
}

/** Starts the app and signs in. The second factor has its own tests. */
export async function startSignedIn(env: NodeJS.ProcessEnv = {}, outgoing?: Http, tool?: StartTool) {
  const t = await startApp({ REQUIRE_2FA: 'false', ...env }, outgoing, tool)
  await setup(t)
  const client = new Client(t)
  await client.login()
  return { t, client }
}
