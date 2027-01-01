import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { BackupError, BackupRun, BackupStatus, RestoreStatus } from '@vw/shared'
import { desc, eq, isNull, sql } from 'drizzle-orm'
import type { FastifyBaseLogger } from 'fastify'
import { type EventInput, recordEvent } from '../auth/events.ts'
import type { Config } from '../config.ts'
import { type Db, runMigrations } from '../db/index.ts'
import { attachment, backupRun, backupStore } from '../db/schema.ts'
import { Problem } from '../problem.ts'
import { archive } from './download.ts'
import {
  checkCopy,
  hasRecords,
  keepLoginHistory,
  RestoreProblem,
  restoreDatabase,
  restoreFiles,
  tidyUp,
} from './restore.ts'
import {
  checkStore,
  checksum,
  copyFile,
  createMarker,
  dumpPath,
  freeName,
  listCopies,
  nameOf,
  publish,
  removeLeftovers,
  removeOutdated,
  store,
  timeOf,
} from './store.ts'
import { finished, type StartTool, startTool, ToolError } from './tools.ts'

const HOUR = 60 * 60 * 1000
const LATE = 48 * HOUR
const RESULT_SHOWN = 10 * 60 * 1000

class BackupProblem extends Error {
  readonly code: BackupError
  constructor(code: BackupError) {
    super(code)
    this.code = code
  }
}

const berlin = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Berlin',
  dateStyle: 'short',
  timeStyle: 'short',
})
/**
 * True if no backup has started since the last planned time. It looks back instead of waiting for the
 * exact minute, so a computer that was off at night catches up.
 */
export function isDue(now: Date, time: string, last: Date | null) {
  if (!last) return true
  // Both are local times such as "2027-01-01 03:00" and can be compared as text.
  const [day = '', clock = ''] = berlin.format(now).split(' ')
  const yesterday = new Date(Date.parse(`${day}T00:00:00Z`) - 24 * HOUR).toISOString().slice(0, 10)
  return berlin.format(last) < `${clock >= time ? day : yesterday} ${time}`
}

interface Deps {
  config: Config
  db: Db
  version: string
  log: Pick<FastifyBaseLogger, 'info' | 'error'>
  start?: StartTool
}
export type Backup = ReturnType<typeof createBackup>

export function createBackup({ config, db, version, log, start = startTool }: Deps) {
  const dir = config.backupDir
  let running: BackupStatus['running'] = null
  let restoring: RestoreStatus | null = null
  let finishedAt = 0
  const requests = new Set<object>()
  let current: Promise<void> = Promise.resolve()
  const stopping = new AbortController()
  const { signal } = stopping

  const knownStore = async () => (await db.select().from(backupStore))[0]?.storeId ?? null

  async function saveDatabase(target: string, temporary: string) {
    const child = start('pg_dump', ['--format=custom', '--no-owner', '--no-privileges'], config.databaseUrl)
    const end = finished('pg_dump', child)
    if (!child.stdout) throw new Error('pg_dump has no output')
    const stop = () => child.kill()
    signal.addEventListener('abort', stop)
    try {
      const [written] = await Promise.all([store(child.stdout, temporary, signal), end])
      if ((await checksum(temporary, signal)) !== written.sha256)
        throw new Error(`the copy of the database in ${target} is damaged`)
      // Reads the table of contents, which fails if the file is not a complete dump.
      const check = start('pg_restore', ['--list'])
      check.stdout?.resume()
      check.stdin?.on('error', () => {})
      if (check.stdin) createReadStream(temporary).pipe(check.stdin)
      await finished('pg_restore', check)
      return written
    } finally {
      signal.removeEventListener('abort', stop)
      child.kill()
    }
  }

  /** Originals never change, so each one is copied once. */
  async function saveFiles(target: string) {
    const rows = await db
      .select({
        path: attachment.path,
        thumbnail: attachment.thumbnailPath,
        sizeBytes: attachment.sizeBytes,
        sha256: attachment.sha256,
      })
      .from(attachment)
      .orderBy(attachment.createdAt)
    const sizeOf = async (path: string) => {
      try {
        return (await stat(path)).size
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    }
    let copied = 0
    let damaged = 0
    for (const [done, row] of rows.entries()) {
      signal.throwIfAborted()
      running = { step: 'files', done, total: rows.length }
      const [from, to] = [join(config.dataDir, row.path), join(target, row.path)]
      if ((await sizeOf(from)) !== row.sizeBytes) {
        damaged += 1
        log.error({ path: row.path }, 'backup: a file is missing or has the wrong size')
      } else if ((await sizeOf(to)) !== row.sizeBytes) {
        if (await copyFile(from, to, row.sha256, signal)) copied += 1
        else {
          damaged += 1
          log.error({ path: row.path }, 'backup: a file does not match its checksum')
        }
      }
      // Previews are only a convenience, so a missing one is no error.
      if (row.thumbnail && (await sizeOf(join(target, row.thumbnail))) === null) {
        const preview = join(config.dataDir, row.thumbnail)
        if ((await sizeOf(preview)) !== null)
          await copyFile(preview, join(target, row.thumbnail), null, signal)
      }
    }
    return { filesTotal: rows.length, filesCopied: copied, filesDamaged: damaged }
  }

  function codeFor(error: unknown): BackupError {
    if (signal.aborted) return 'INTERRUPTED'
    if (error instanceof BackupProblem) return error.code
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') return 'STORAGE_FULL'
    return error instanceof ToolError ? 'DATABASE_FAILED' : 'FAILED'
  }

  /** Returns what went wrong. */
  async function work(id: string, prune = true): Promise<BackupError | null> {
    const startedAt = new Date()
    const result: Partial<typeof backupRun.$inferInsert> = {}
    try {
      if (!dir) throw new BackupProblem('STORE_UNAVAILABLE')
      const needStore = async () => {
        if ((await checkStore(dir, await knownStore())) !== 'ready')
          throw new BackupProblem('STORE_UNAVAILABLE')
      }
      await needStore()
      const name = await freeName(dir, startedAt)
      const temporary = `${dumpPath(dir, name)}.part`
      await removeLeftovers(dir)
      try {
        // The database comes first. Files that are added meanwhile are then only surplus.
        const written = await saveDatabase(dir, temporary)
        result.sizeBytes = written.sizeBytes
        const files = await saveFiles(dir)
        Object.assign(result, files)
        const counted = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from drizzle.__drizzle_migrations`,
        )
        const migrations = counted.rows[0]?.n ?? 0
        // A network share can also get lost on the way.
        await needStore()
        await publish(dir, name, temporary, { format: 1, version, migrations, ...written })
      } finally {
        await rm(temporary, { force: true }).catch(() => {})
      }
      if (prune) await removeOutdated(dir)
      if (result.filesDamaged) throw new BackupProblem('FILES_DAMAGED')
      log.info({ files: result.filesTotal, copied: result.filesCopied }, 'backup finished')
    } catch (error) {
      result.error = codeFor(error)
      log.error({ err: error, code: result.error }, 'backup failed')
    }
    await db
      .update(backupRun)
      .set({ ...result, finishedAt: new Date() })
      .where(eq(backupRun.id, id))
    return result.error ?? null
  }

  /** Starts a backup in the background, unless one is running already. */
  async function run(manual: boolean) {
    if (running || restoring?.active || signal.aborted) return
    running = { step: 'database', done: 0, total: 0 }
    try {
      const id = randomUUID()
      await db.insert(backupRun).values({ id, manual, startedAt: new Date() })
      current = work(id)
        .then(() => {})
        .catch((error) => log.error({ err: error }, 'the result of the backup could not be saved'))
        .finally(() => {
          running = null
        })
    } catch (error) {
      running = null
      throw error
    }
  }

  const toRun = (row: typeof backupRun.$inferSelect): BackupRun => ({
    ...row,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  })

  async function status(): Promise<BackupStatus> {
    const known = await knownStore()
    const [found, runs, [success]] = await Promise.all([
      checkStore(dir, known),
      db.select().from(backupRun).orderBy(desc(backupRun.startedAt)).limit(10),
      db
        .select({ at: backupRun.startedAt })
        .from(backupRun)
        .where(sql`${backupRun.finishedAt} is not null and ${backupRun.error} is null`)
        .orderBy(desc(backupRun.startedAt))
        .limit(1),
    ])
    const last = runs.find((r) => r.finishedAt)
    const warning = (): BackupStatus['warning'] => {
      if (found === 'off') return null
      if (found !== 'ready') return known === null ? 'setup' : 'store'
      if (last?.error) return 'failed'
      if (success && Date.now() - success.at.getTime() > LATE) return 'late'
      return null
    }
    return {
      store: found,
      time: config.backupTime,
      running,
      lastSuccess: success?.at.toISOString() ?? null,
      runs: runs.map(toRun),
      copies: dir && (found === 'ready' || found === 'foreign') ? (await listCopies(dir)).map(timeOf) : [],
      warning: warning(),
    }
  }

  /** Marks the directory as the right one and makes the first backup. */
  async function setUp() {
    const known = await knownStore()
    const found = await checkStore(dir, known)
    if (!dir || (found !== 'new' && found !== 'missing')) throw new Problem(409, 'BACKUP_STORE')
    const storeId = known ?? randomUUID()
    await createMarker(dir, storeId)
    await db.insert(backupStore).values({ storeId }).onConflictDoNothing()
    await run(true)
  }

  /** Finds a saved state by its time. */
  async function findCopy(copy: string) {
    const found = await checkStore(dir, await knownStore())
    if (!dir || (found !== 'ready' && found !== 'foreign')) throw new Problem(409, 'BACKUP_STORE')
    const name = nameOf(new Date(copy))
    if (!(await listCopies(dir)).includes(name)) throw new Problem(404, 'BACKUP_GONE')
    return { dir, name, found }
  }

  async function download(copy: string) {
    const { dir, name } = await findCopy(copy)
    return { name, ...(await archive(dir, name)) }
  }

  /** Saves the current state and then replaces everything with an earlier one. */
  async function bringBack(
    state: RestoreStatus,
    dir: string,
    name: string,
    safety: boolean,
    by: Omit<EventInput, 'type'>,
  ) {
    let replaced = false
    try {
      // Whatever is still being saved gets the chance to finish.
      for (let i = 0; requests.size > 0 && i < 100; i++) await sleep(100, undefined, { signal })
      if (!config.migrationsDir) throw new Error('the directory with the migrations is not known')
      await checkCopy(dir, name, config.migrationsDir, signal)
      if (safety) {
        running = { step: 'database', done: 0, total: 0 }
        const id = randomUUID()
        await db.insert(backupRun).values({ id, manual: true, startedAt: new Date() })
        const error = await work(id, false).finally(() => {
          running = null
        })
        // Damaged receipts are no reason to stop. They may be why someone restores.
        if (error && error !== 'FILES_DAMAGED')
          throw new RestoreProblem('SAFETY_FAILED', `the current state could not be saved: ${error}`)
      }
      state.step = 'database'
      // Backups that were made meanwhile still exist, so the list of them stays complete.
      const runs = await db.select().from(backupRun)
      await restoreDatabase(dumpPath(dir, name), config.databaseUrl, start, signal, true)
      replaced = true
      await runMigrations(db.$client, config.migrationsDir)
      await tidyUp(db)
      await keepLoginHistory(db)
      await recordEvent(db, { type: 'backup_restored', ...by })
      for (const run of runs) await db.insert(backupRun).values(run).onConflictDoNothing()
      state.step = 'files'
      const { lost } = await restoreFiles(
        db,
        dir,
        config.dataDir,
        (done, total) => Object.assign(state, { done, total }),
        signal,
      )
      state.filesLost = lost.length
      for (const file of lost) log.error({ file }, 'restore: a file is missing or damaged in the backup')
      log.info({ copy: state.copy }, 'backup restored')
    } catch (error) {
      if (replaced) state.error = 'INCOMPLETE'
      else if (signal.aborted) state.error = 'INTERRUPTED'
      else state.error = error instanceof RestoreProblem ? error.code : 'FAILED'
      log.error({ err: error, code: state.error }, 'restore failed')
    } finally {
      state.active = false
      finishedAt = Date.now()
    }
  }

  async function restore(copy: string, by: Omit<EventInput, 'type'>) {
    const { dir, name, found } = await findCopy(copy)
    // Without an own backup there is no way back, so there must be nothing to lose.
    if (found === 'foreign' && (await hasRecords(db))) throw new Problem(409, 'BACKUP_NOT_EMPTY')
    if (running || restoring?.active || signal.aborted) throw new Problem(409, 'BACKUP_RUNNING')
    restoring = { copy, active: true, step: 'safety', done: 0, total: 0, error: null, filesLost: 0 }
    current = bringBack(restoring, dir, name, found === 'ready', by)
  }

  /** Called every few minutes. */
  async function tick(now = new Date()) {
    if (!dir || running || restoring?.active || (await knownStore()) === null) return
    const [last] = await db.select().from(backupRun).orderBy(desc(backupRun.startedAt)).limit(1)
    // After a failure it tries again every hour. Damaged files do not heal by trying again.
    const again =
      last?.error && last.error !== 'FILES_DAMAGED' && now.getTime() - last.startedAt.getTime() >= HOUR
    if (again || isDue(now, config.backupTime, last?.startedAt ?? null)) await run(false)
  }

  return {
    status,
    download,
    restore,
    find: findCopy,
    restoring: (): RestoreStatus | null => {
      // Everyone can read it, so the result disappears once it has been seen.
      if (!restoring || (!restoring.active && Date.now() - finishedAt > RESULT_SHOWN)) return null
      return restoring.step === 'safety' && running
        ? { ...restoring, done: running.done, total: running.total }
        : restoring
    },
    /** Requests that are being answered. A restore waits for them. */
    requests,
    setUp,
    run,
    tick,
    /** Whatever is unfinished at the start was cut off by a crash or belongs to a restored state. */
    forgetInterrupted: () =>
      db
        .update(backupRun)
        .set({ error: 'INTERRUPTED', finishedAt: new Date() })
        .where(isNull(backupRun.finishedAt)),
    /** Waits for the running backup. */
    idle: () => current,
    async stop() {
      stopping.abort()
      await current
    },
  }
}
