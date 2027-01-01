import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BackupStatus, RestoreStatus } from '@vw/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createBackup, isDue } from '../src/backup/index.ts'
import { checkCopy, restore } from '../src/backup/restore.ts'
import { listCopies, outdated } from '../src/backup/store.ts'
import { connectionEnv, type StartTool } from '../src/backup/tools.ts'
import { attachment, backupRun } from '../src/db/schema.ts'
import { Client, startApp, startSignedIn, type TestApp } from './helpers.ts'

const migrationsDir = fileURLToPath(new URL('../migrations', import.meta.url))

/** The tools of PostgreSQL from the database container, so that nothing has to be installed. */
const inContainer: StartTool = (tool, args, databaseUrl) => {
  const env = databaseUrl ? { ...connectionEnv(databaseUrl), PGHOST: '127.0.0.1', PGPORT: '5432' } : {}
  const flags = Object.entries(env).map(([key, value]) => `--env=${key}=${value}`)
  return spawn('docker', ['exec', '-i', ...flags, 'vintedwatcher-dev-db-1', tool, ...args])
}

let root: string
let t: TestApp
let c: Client
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'vw-backup-'))
  ;({ t, client: c } = await startSignedIn({ BACKUP_DIR: root }, undefined, inContainer))
})
afterAll(async () => {
  await t.close()
  await rm(root, { recursive: true })
})

const status = async (client = c): Promise<BackupStatus> => (await client.get('/api/v1/backup')).body
async function finishedRun(client = c) {
  await expect.poll(async () => (await status(client)).running, { timeout: 15_000 }).toBeNull()
  return status(client)
}
const marker = () => join(root, 'vintedwatcher-backup.json')
const pdf = (text: string) => Buffer.from(`%PDF-1.4 ${text}`)

describe('plan', () => {
  it.each([
    ['2026-07-02T00:59:00Z', '2026-07-01T01:01:00Z', false],
    ['2026-07-02T01:00:00Z', '2026-07-01T01:01:00Z', true],
    // In winter 3 o'clock in Germany is an hour later in UTC.
    ['2026-12-02T01:30:00Z', '2026-12-01T02:01:00Z', false],
    ['2026-12-02T02:00:00Z', '2026-12-01T02:01:00Z', true],
    // A computer that was off for days catches up at any time of day.
    ['2026-12-05T16:00:00Z', '2026-12-01T02:01:00Z', true],
    ['2026-12-05T16:00:00Z', '2026-12-05T02:01:00Z', false],
  ])('at %s after a backup at %s: %s', (now, last, due) => {
    expect(isDue(new Date(now), '03:00', new Date(last))).toBe(due)
  })

  it('keeps 7 days, 4 weeks and 12 months', () => {
    const names = Array.from({ length: 800 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 31, 2) - i * 86_400_000).toISOString().slice(0, 19).replaceAll(':', '-'),
    ).map((n) => `${n}Z`)
    const removed = new Set(outdated(names))
    const kept = names.filter((n) => !removed.has(n)).map((n) => n.slice(0, 10))
    expect(kept.slice(0, 7)).toEqual(names.slice(0, 7).map((n) => n.slice(0, 10)))
    // The Sundays of the two earlier weeks, then the last day of each month.
    expect(kept.slice(7)).toEqual([
      '2026-12-20',
      '2026-12-13',
      '2026-11-30',
      '2026-10-31',
      '2026-09-30',
      '2026-08-31',
      '2026-07-31',
      '2026-06-30',
      '2026-05-31',
      '2026-04-30',
      '2026-03-31',
      '2026-02-28',
      '2026-01-31',
    ])
    // Several on one day stay for two days.
    const day = ['2026-12-30T10-00-00Z', '2026-12-30T11-00-00Z']
    expect(outdated([...day, '2026-12-31T02-00-00Z'])).toEqual([])
    expect(outdated([...day, '2027-01-02T02-00-00Z'])).toEqual(['2026-12-30T10-00-00Z'])
    expect(outdated([])).toEqual([])
    expect(outdated(names.slice(0, 1))).toEqual([])
  })
})

describe('backup and restore', () => {
  let purchase: string
  const upload = async (text: string) =>
    (await c.upload(`owner=purchase&id=${purchase}&kind=receipt`, pdf(text), `${text}.pdf`)).body.id as string
  const rowOf = async (id: string) => {
    const [row] = await t.db.select().from(attachment).where(eq(attachment.id, id))
    if (!row) throw new Error('no such file')
    return row
  }

  it('needs a login and does nothing before it is set up', async () => {
    const stranger = new Client(t)
    expect((await stranger.get('/api/v1/backup')).status).toBe(401)
    expect((await stranger.post('/api/v1/backup/setup')).status).toBe(401)
    expect((await stranger.post('/api/v1/backup/run')).status).toBe(401)
    expect(await status()).toMatchObject({ store: 'new', warning: 'setup', runs: [], copies: [] })
  })

  it('saves the database and every file once', async () => {
    const created = await c.post('/api/v1/purchases', {
      source: 'vinted',
      status: 'received',
      orderedOn: '2026-03-01',
      receivedOn: '2026-03-02',
      goodsCents: 1000,
      items: [{ title: 'Kanne "blau"; größer' }],
    })
    expect(created.status).toBe(201)
    purchase = created.body.id
    const first = await rowOf(await upload('eins'))
    expect((await c.post('/api/v1/backup/setup')).status).toBe(202)
    const done = await finishedRun()
    expect(done).toMatchObject({ store: 'ready', warning: null })
    expect(done.runs[0]).toMatchObject({ error: null, manual: true, filesTotal: 1, filesCopied: 1 })
    expect(done.copies).toHaveLength(1)
    expect(await readFile(join(root, first.path))).toEqual(pdf('eins'))

    await upload('zwei')
    await c.post('/api/v1/backup/run')
    expect((await finishedRun()).runs[0]).toMatchObject({ error: null, filesTotal: 2, filesCopied: 1 })
    expect((await readdir(join(root, 'database'))).filter((f) => f.endsWith('.part'))).toEqual([])
    expect((await c.post('/api/v1/backup/setup')).body.code).toBe('BACKUP_STORE')
  })

  it('reports damaged receipts and keeps the good copy', async () => {
    const good = await rowOf(await upload('drei'))
    await c.post('/api/v1/backup/run')
    await finishedRun()
    await rm(join(t.dataDir, good.path))
    const bad = await rowOf(await upload('vier'))
    await writeFile(join(t.dataDir, bad.path), pdf('VIER'))
    await c.post('/api/v1/backup/run')
    const after = await finishedRun()
    expect(after.warning).toBe('failed')
    expect(after.runs[0]).toMatchObject({ error: 'FILES_DAMAGED', filesDamaged: 2, filesCopied: 0 })
    expect(await readFile(join(root, good.path))).toEqual(pdf('drei'))
    await expect(readFile(join(root, bad.path))).rejects.toThrow('ENOENT')
    // Repaired from the backup, the next one is fine again.
    await writeFile(join(t.dataDir, good.path), pdf('drei'))
    await writeFile(join(t.dataDir, bad.path), pdf('vier'))
    await c.post('/api/v1/backup/run')
    expect(await finishedRun()).toMatchObject({ warning: null, runs: [{ error: null }, {}, {}, {}, {}] })
  })

  it('fails visibly if the storage is not connected, and never takes another one', async () => {
    const content = await readFile(marker())
    await rm(marker())
    await c.post('/api/v1/backup/run')
    const missing = await finishedRun()
    expect(missing).toMatchObject({ store: 'missing', warning: 'store' })
    expect(missing.runs[0]?.error).toBe('STORE_UNAVAILABLE')
    await writeFile(marker(), JSON.stringify({ id: 'another installation' }))
    expect(await status()).toMatchObject({ store: 'foreign', warning: 'store' })
    expect((await c.post('/api/v1/backup/setup')).body.code).toBe('BACKUP_STORE')
    await writeFile(marker(), content)
  })

  it('does not finish a copy if the storage gets lost on the way', async () => {
    const content = await readFile(marker())
    const before = await listCopies(root)
    const backup = createBackup({
      config: t.config,
      db: t.db,
      version: 'test',
      log: { info: () => {}, error: () => {} },
      start: (tool, args, url) => {
        if (tool === 'pg_dump') rmSync(marker(), { force: true })
        return inContainer(tool, args, url)
      },
    })
    await backup.run(true)
    await backup.idle()
    expect((await status()).runs[0]?.error).toBe('STORE_UNAVAILABLE')
    expect(await listCopies(root)).toEqual(before)
    await writeFile(marker(), content)
  })

  it('reports a failing database tool', async () => {
    const backup = createBackup({
      config: t.config,
      db: t.db,
      version: 'test',
      log: { info: () => {}, error: () => {} },
      start: () => spawn('sh', ['-c', 'echo half; exit 3']),
    })
    const before = await listCopies(root)
    await backup.run(true)
    await backup.idle()
    expect((await status()).runs[0]?.error).toBe('DATABASE_FAILED')
    expect(await listCopies(root)).toEqual(before)
  })

  it('tries again an hour after a failure, and otherwise once a day', async () => {
    const backup = createBackup({
      config: t.config,
      db: t.db,
      version: 'test',
      log: { info: () => {}, error: () => {} },
      start: inContainer,
    })
    const count = async () => (await t.db.select().from(backupRun)).length
    const n = await count()
    const [last] = (await status()).runs
    const at = (minutes: number) => new Date(Date.parse(last?.startedAt ?? '') + minutes * 60_000)
    await backup.tick(at(61))
    await backup.idle()
    expect(await count()).toBe(n + 1)
    await backup.tick(new Date())
    await backup.idle()
    expect(await count()).toBe(n + 1)
    expect((await status()).runs[0]).toMatchObject({ manual: false, error: null })
  })

  it('brings everything back into an empty installation', async () => {
    const empty = await startApp({ BACKUP_DIR: root, REQUIRE_2FA: 'false' })
    const lines: string[] = []
    const options = {
      config: empty.config,
      migrationsDir,
      say: (l: string) => lines.push(l),
      start: inContainer,
    }
    try {
      // A new installation does not touch the old backups.
      const [copy = ''] = await listCopies(root)
      expect(await restore({ ...options, wanted: undefined, replace: false })).toBe(false)
      expect(lines.join('\n')).toContain(copy)
      await expect(restore({ ...options, wanted: 'x', replace: false })).rejects.toThrow('no backup called x')
      await empty.db.select().from(backupRun)
      await expect(restore({ ...options, wanted: 'latest', replace: false })).rejects.toThrow('Stop the app')
    } finally {
      await empty.app.close()
      await empty.pool.end()
    }
    await expect(restore({ ...options, config: t.config, wanted: 'latest', replace: false })).rejects.toThrow(
      'Stop the app',
    )

    expect(await restore({ ...options, wanted: 'latest', replace: false })).toBe(true)
    expect(lines.join('\n')).toContain('4 of 4 files are present and correct')
    await expect(restore({ ...options, wanted: 'latest', replace: false })).rejects.toThrow('--replace')
    expect(await restore({ ...options, wanted: 'latest', replace: true })).toBe(true)

    // The app works with it, knows the login and goes on with the same backups.
    const again = await empty.reopen()
    try {
      const client = new Client(again)
      await client.login()
      const p = (await client.get(`/api/v1/purchases/${purchase}`)).body
      expect(p.items[0].title).toBe('Kanne "blau"; größer')
      expect(p.attachments).toHaveLength(4)
      for (const file of p.attachments) {
        const res = await client.get(`/api/v1/attachments/${file.id}/file`)
        expect(res.raw.rawPayload).toEqual(pdf(file.name.replace('.pdf', '')))
      }
      expect(await status(client)).toMatchObject({ store: 'ready' })
      expect((await status(client)).runs.map((r) => r.error)).not.toContain('INTERRUPTED')
      const changes = (await client.get(`/api/v1/history/${purchase}`)).body
      expect(changes.length).toBeGreaterThan(4)
      // The change log is still protected.
      await expect(again.pool.query('delete from audit_log')).rejects.toThrow()
    } finally {
      await empty.close(again)
    }
  })

  const restored = async (app = t) => {
    const ask = async () => (await app.app.inject('/api/v1/restore')).json().restore as RestoreStatus | null
    await expect.poll(async () => (await ask())?.active, { timeout: 15_000 }).toBe(false)
    return ask()
  }

  it('offers a saved state as one file that is a complete backup', async () => {
    const { copies } = await status()
    const url = `/api/v1/backup/download?copy=${copies[0]}`
    expect((await new Client(t).get(url)).status).toBe(401)
    expect((await c.get('/api/v1/backup/download?copy=../../etc')).status).toBe(400)
    expect((await c.get('/api/v1/backup/download?copy=2020-01-01T00:00:00Z')).status).toBe(404)
    const res = await c.get(url)
    expect(res.raw.headers['content-type']).toBe('application/x-tar')
    expect(Number(res.raw.headers['content-length'])).toBe(res.raw.rawPayload.length)

    const unpacked = await mkdtemp(join(tmpdir(), 'vw-backup-'))
    try {
      await writeFile(join(unpacked, 'x.tar'), res.raw.rawPayload)
      execFileSync('tar', ['-xf', 'x.tar'], { cwd: unpacked })
      const [name = ''] = await listCopies(unpacked)
      await checkCopy(unpacked, name, migrationsDir)
      const list = async (dir: string) => (await readdir(join(dir, 'files'), { recursive: true })).sort()
      expect(await list(unpacked)).toEqual(await list(root))
      for (const row of await t.db.select().from(attachment))
        expect(await readFile(join(unpacked, row.path))).toEqual(await readFile(join(root, row.path)))
      expect(await readFile(join(unpacked, 'vintedwatcher-backup.json'))).toEqual(await readFile(marker()))
    } finally {
      await rm(unpacked, { recursive: true })
    }
  })

  it('needs a recent login to download or restore', async () => {
    const [copy] = (await status()).copies
    await t.pool.query(`update session set created_at = now() - interval '11 minutes'`)
    for (const path of ['download', 'download/check'])
      expect(await c.get(`/api/v1/backup/${path}?copy=${copy}`)).toMatchObject({
        status: 403,
        body: { code: 'LOGIN_AGAIN' },
      })
    expect((await c.post('/api/v1/restore', { copy })).body.code).toBe('LOGIN_AGAIN')
    expect((await c.get('/api/v1/backup')).status).toBe(200)
    await c.login()
    expect((await c.get(`/api/v1/backup/download/check?copy=${copy}`)).status).toBe(200)
  })

  it('goes back to an earlier state in the app, and forward again', async () => {
    await c.post('/api/v1/backup/run')
    const [copy] = (await finishedRun()).copies
    const added = await c.post('/api/v1/purchases', {
      source: 'vinted',
      status: 'ordered',
      orderedOn: '2026-04-01',
      goodsCents: 500,
      items: [{ title: 'Nach der Sicherung' }],
    })
    expect(added.status).toBe(201)
    const late = `/api/v1/purchases/${added.body.id}`
    const lostFile = (await c.get(`/api/v1/purchases/${purchase}`)).body.attachments[0]
    await rm(join(t.dataDir, (await rowOf(lostFile.id)).path))

    expect((await new Client(t).post('/api/v1/restore', { copy })).status).toBe(401)
    const started = await c.post('/api/v1/restore', { copy })
    expect(started.status).toBe(202)
    expect(started.body.restore).toMatchObject({ active: true, copy })
    // Meanwhile nobody can enter something that would be lost.
    expect(await c.get(late)).toMatchObject({ status: 503, body: { code: 'RESTORING' } })
    expect((await c.get(late.replace('/api/', '/%61pi/'))).status).toBe(503)
    expect((await t.app.inject('/healthz')).statusCode).toBe(200)
    expect(await restored()).toMatchObject({ error: null, step: 'files', filesLost: 0 })

    // What happened around the login stays known, also what is newer than the backup.
    const types = (await t.pool.query('select type from auth_event order by at')).rows.map((r) => r.type)
    expect(types).toContain('backup_downloaded')
    expect(types.at(-1)).toBe('backup_restored')
    expect((await t.pool.query(`select to_regnamespace('vw_keep') as n`)).rows[0].n).toBeNull()

    // All logins have ended, and the password is the one of that time.
    expect((await c.get(late)).status).toBe(401)
    await c.login()
    expect((await c.get(late)).status).toBe(404)
    expect((await c.get(`/api/v1/attachments/${lostFile.id}/file`)).status).toBe(200)
    const after = await status()
    expect(after).toMatchObject({ store: 'ready' })
    expect(after.copies.length).toBeGreaterThan(1)
    expect(after.runs.every((r) => r.finishedAt)).toBe(true)

    // The state from just before is the newest copy.
    await c.post('/api/v1/restore', { copy: after.copies[0] })
    expect(await restored()).toMatchObject({ error: null })
    await c.login()
    expect((await c.get(late)).status).toBe(200)
  })

  it('changes nothing if the copy is damaged or the current state cannot be saved', async () => {
    const [copy = '', older = ''] = (await status()).copies
    const file = join(root, 'database', `${(await listCopies(root))[1]}.dump`)
    const content = await readFile(file)
    await writeFile(file, 'x')
    await c.post('/api/v1/restore', { copy: older })
    expect(await restored()).toMatchObject({ error: 'DAMAGED', active: false })
    await writeFile(file, content)
    expect((await c.get(`/api/v1/purchases/${purchase}`)).status).toBe(200)

    const log = { info: () => {}, error: () => {} }
    const start: StartTool = (tool, args, url) =>
      tool === 'pg_dump' ? spawn('sh', ['-c', 'exit 1']) : inContainer(tool, args, url)
    const backup = createBackup({ config: t.config, db: t.db, version: 'test', log, start })
    await backup.restore(copy, { ip: '', userAgent: undefined })
    await expect(backup.restore(copy, { ip: '', userAgent: undefined })).rejects.toThrow('BACKUP_RUNNING')
    await backup.idle()
    expect(backup.restoring()).toMatchObject({ error: 'SAFETY_FAILED', active: false })
    expect((await c.get(`/api/v1/purchases/${purchase}`)).status).toBe(200)
  })

  it('moves to a new installation in the app, but only while that is empty', async () => {
    const next = await startSignedIn({ BACKUP_DIR: root }, undefined, inContainer)
    try {
      const found = await status(next.client)
      expect(found.store).toBe('foreign')
      const body = { source: 'vinted', status: 'ordered', orderedOn: '2026-04-01', items: [{ title: 'x' }] }
      const [copy] = found.copies
      await next.client.post('/api/v1/restore', { copy })
      expect(await restored(next.t)).toMatchObject({ error: null, filesLost: 0 })
      await next.client.login()
      expect((await next.client.get(`/api/v1/purchases/${purchase}`)).status).toBe(200)
      expect((await status(next.client)).store).toBe('ready')
      await next.t.pool.query('delete from backup_store')
      expect((await next.client.post('/api/v1/purchases', body)).status).toBe(201)
      expect((await next.client.post('/api/v1/restore', { copy })).body.code).toBe('BACKUP_NOT_EMPTY')
    } finally {
      await next.t.close()
    }
  })

  it('refuses a damaged copy and one from a newer version', async () => {
    const other = await mkdtemp(join(tmpdir(), 'vw-backup-'))
    try {
      const [name = ''] = await listCopies(root)
      await mkdir(join(other, 'database'))
      const dump = await readFile(join(root, 'database', `${name}.dump`))
      const manifest = JSON.parse(await readFile(join(root, 'database', `${name}.json`), 'utf8'))
      const put = (d: Buffer, m: object) =>
        Promise.all([
          writeFile(join(other, 'database', `${name}.dump`), d),
          writeFile(join(other, 'database', `${name}.json`), JSON.stringify(m)),
        ])
      const options = {
        config: { ...t.config, backupDir: other },
        migrationsDir,
        wanted: 'latest',
        replace: true,
        say: () => {},
      }
      await put(dump.subarray(0, dump.length - 10), manifest)
      await expect(restore(options)).rejects.toThrow('damaged')
      await put(dump, { ...manifest, migrations: 999 })
      await expect(restore(options)).rejects.toThrow('newer version')
    } finally {
      await rm(other, { recursive: true })
    }
  })

  it('leaves the database as it was if the restore breaks off', async () => {
    const target = await startApp({ BACKUP_DIR: root })
    await target.app.close()
    await target.pool.query(`insert into "user"(id, name, email, email_verified, created_at, updated_at)
      values ('${randomBytes(4).toString('hex')}', 'x', 'x@example.test', true, now(), now())`)
    await target.pool.end()
    const broken: StartTool = (tool, args, url) =>
      tool === 'pg_restore'
        ? spawn('sh', ['-c', 'echo "create table half(a int);"; exit 1'])
        : inContainer(tool, args, url)
    const options = { config: target.config, migrationsDir, wanted: 'latest', replace: true, say: () => {} }
    await expect(restore({ ...options, start: broken })).rejects.toThrow('pg_restore ended with 1')
    const again = await target.reopen()
    try {
      expect((await again.pool.query('select * from "user"')).rows).toHaveLength(1)
      expect((await again.pool.query(`select to_regclass('public.half') as t`)).rows[0].t).toBeNull()
    } finally {
      await target.close(again)
    }
  })
})
