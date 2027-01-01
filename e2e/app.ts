import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, type CDPSession, expect, type Page } from '@playwright/test'
import * as OTPAuth from 'otpauth'
import pg from 'pg'

/** Image to test. Without it the local build is used. */
export const IMAGE = process.env.E2E_IMAGE
const NETWORK = process.env.E2E_NETWORK ?? 'vintedwatcher-dev_default'
const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://vintedwatcher:development@127.0.0.1:54329/vintedwatcher'

export const EMAIL = 'owner@example.test'
export const PASSWORD = 'correct horse battery'

interface Server {
  url: string
  setupCode: string
}

async function startServer(
  settings: Record<string, string>,
): Promise<Server & { stop: () => Promise<void> }> {
  const id = randomBytes(5).toString('hex')
  const database = `vw_e2e_${id}`
  const admin = new pg.Client({ connectionString: ADMIN_URL })
  await admin.connect()
  await admin.query(`create database ${database}`)
  const dbUrl = new URL(ADMIN_URL)
  dbUrl.pathname = database
  if (IMAGE) dbUrl.host = 'db:5432'

  const port = randomInt(20_000, 40_000)
  const env: Record<string, string> = {
    DATABASE_URL: dbUrl.href,
    PUBLIC_URL: `http://localhost:${port}`,
    AUTH_SECRET: randomBytes(32).toString('base64'),
    PORT: IMAGE ? '3000' : String(port),
    ...settings,
  }
  const dataDir = IMAGE ? null : await mkdtemp(join(tmpdir(), 'vw-e2e-'))
  let child: ChildProcess
  if (IMAGE) {
    const vars = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`])
    const args = ['run', '--rm', '--name', database, '--network', NETWORK, '-p', `127.0.0.1:${port}:3000`]
    child = spawn('docker', [
      ...args,
      '--read-only',
      '--tmpfs',
      '/tmp',
      '-v',
      '/data',
      '-v',
      '/backup',
      '--memory',
      '256m',
      ...vars,
      IMAGE,
    ])
  } else {
    child = spawn(process.execPath, ['apps/server/dist/src/main.js'], {
      env: { ...process.env, ...env, WEB_DIR: 'apps/web/dist', DATA_DIR: dataDir ?? '' },
    })
  }

  let output = ''
  const setupCode = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 25_000)
    const read = (chunk: Buffer) => {
      output += chunk.toString()
      const code = /\b(?:[A-Z2-9]{4}-){3}[A-Z2-9]{4}\b/.exec(output)?.[0]
      if (!code || !output.includes('"msg":"ready"')) return
      clearTimeout(timer)
      resolve(code)
    }
    child.stdout?.on('data', read)
    child.stderr?.on('data', read)
    child.once('exit', (code) => reject(new Error(`server stopped with ${code}:\n${output}`)))
  })

  expect((await fetch(`http://localhost:${port}/healthz`)).status).toBe(200)
  return {
    url: `http://localhost:${port}`,
    setupCode,
    stop: async () => {
      const ended = new Promise((resolve) => child.once('exit', resolve))
      if (IMAGE) spawnSync('docker', ['stop', '-t', '5', database])
      else child.kill('SIGTERM')
      await ended
      await admin.query(`drop database ${database} with (force)`)
      await admin.end()
      if (dataDir) await rm(dataDir, { recursive: true })
    },
  }
}

export const test = base.extend<{ problems: string[] }, { server: Server; settings: Record<string, string> }>(
  {
    settings: [{}, { scope: 'worker', option: true }],
    server: [
      async ({ settings }, use) => {
        const server = await startServer(settings)
        await use(server)
        await server.stop()
      },
      { scope: 'worker' },
    ],
    /** Fails a test on script errors and on anything the content security policy blocked. */
    problems: [
      async ({ page }, use) => {
        const problems: string[] = []
        page.on('pageerror', (err) => problems.push(err.message))
        page.on('console', (msg) => {
          if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource'))
            problems.push(msg.text())
        })
        await use(problems)
        expect(problems).toEqual([])
      },
      { auto: true },
    ],
  },
)
export { expect }

export const totp = (secret: string) => new OTPAuth.TOTP({ secret }).generate()

export async function createAccount(page: Page, server: Server) {
  await page.goto(server.url)
  await page.getByLabel('Einrichtungscode').fill(server.setupCode)
  await page.getByLabel('E-Mail').fill(EMAIL)
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Konto anlegen' }).click()
  await expect(page.getByRole('heading', { name: 'Schütze dein Konto' })).toBeVisible()
}

/** Creates the account without a browser form. Needs REQUIRE_2FA=false. */
export async function signInQuickly(page: Page, server: Server) {
  const headers = { origin: server.url }
  const data = { email: EMAIL, password: PASSWORD }
  await page.request.post(`${server.url}/api/v1/setup`, {
    headers,
    data: { ...data, code: server.setupCode },
  })
  const res = await page.request.post(`${server.url}/api/auth/sign-in/email`, { headers, data })
  expect(res.status()).toBe(200)
  await page.goto(server.url)
}

export async function enterPassword(page: Page) {
  await page.getByLabel('E-Mail').fill(EMAIL)
  await page.getByLabel('Passwort').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
}

/** Adds a simulated Touch ID to the browser. */
export async function addAuthenticator(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  return cdp
}

export async function expectNoSidewaysScrolling(page: Page) {
  // Fonts differ between devices, so it must also fit with slightly wider letters.
  const overflow = await page.evaluate(() => {
    const root = document.documentElement
    const measure = () => root.scrollWidth - window.innerWidth
    const normal = measure()
    root.style.letterSpacing = '0.04em'
    const wide = measure()
    root.style.letterSpacing = ''
    return { normal, wide }
  })
  expect(overflow).toEqual({ normal: 0, wide: 0 })
}
