import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { RestoreError } from '@vw/shared'
import { isNull, sql } from 'drizzle-orm'
import type { Config } from '../config.ts'
import { connect, type Db } from '../db/index.ts'
import { attachment, backupRun, session } from '../db/schema.ts'
import { checksum, copyFile, dumpPath, listCopies, readManifest, timeOf } from './store.ts'
import { finished, type StartTool, startTool } from './tools.ts'

export class RestoreProblem extends Error {
  readonly code: RestoreError
  constructor(code: RestoreError, message: string) {
    super(message)
    this.code = code
  }
}

/** Refuses a copy that cannot be used, before anything is changed. */
export async function checkCopy(dir: string, name: string, migrationsDir: string, signal?: AbortSignal) {
  const manifest = await readManifest(dir, name)
  const journal = JSON.parse(await readFile(join(migrationsDir, 'meta/_journal.json'), 'utf8'))
  if (manifest.migrations > journal.entries.length)
    throw new RestoreProblem(
      'NEWER_VERSION',
      `This backup was made by a newer version (${manifest.version}). Update the app first.`,
    )
  if ((await checksum(dumpPath(dir, name), signal)) !== manifest.sha256)
    throw new RestoreProblem('DAMAGED', `The backup ${name} is damaged. Choose an older one.`)
}

export async function hasRecords(db: Db, tables = ['purchase', 'item', 'sale', 'expense']) {
  for (const table of tables) {
    const exists = await db.execute<{ found: boolean }>(
      sql`select to_regclass(${`public."${table}"`}) is not null as found`,
    )
    if (!exists.rows[0]?.found) continue
    const rows = await db.execute(sql`select 1 from ${sql.identifier(table)} limit 1`)
    if (rows.rows.length > 0) return true
  }
  return false
}

// Put aside in the same transaction that replaces the database.
const KEEP = `drop schema if exists vw_keep cascade; create schema vw_keep;
  create table vw_keep.auth_event as table public.auth_event;`

/** Otherwise a restore would be a way to erase the traces of a login. Needs the newest database structure. */
export async function keepLoginHistory(db: Db) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into auth_event
        (id, at, type, method, ip, user_agent, device_hash, new_device, acknowledged_at)
      select id, at, type, method, ip, user_agent, device_hash, new_device, acknowledged_at
        from vw_keep.auth_event
      on conflict (id) do update set acknowledged_at = excluded.acknowledged_at`)
    await tx.execute(sql`drop schema vw_keep cascade`)
  })
}

/** Replaces the whole database in one transaction. If anything fails, it stays as it was. */
export async function restoreDatabase(
  file: string,
  databaseUrl: string,
  start: StartTool,
  signal?: AbortSignal,
  keepHistory = false,
) {
  const reader = start('pg_restore', ['--no-owner', '--no-privileges', '--file=-'])
  const writer = start(
    'psql',
    [
      '--no-psqlrc',
      '--quiet',
      '--set=ON_ERROR_STOP=1',
      '--single-transaction',
      '--output=/dev/null',
      '--file=-',
    ],
    databaseUrl,
  )
  const read = finished('pg_restore', reader)
  const written = finished('psql', writer)
  const stop = () => {
    reader.kill()
    writer.kill()
  }
  signal?.addEventListener('abort', stop)
  try {
    if (!reader.stdin || !reader.stdout || !writer.stdin) throw new Error('the database tools have no input')
    // A tool that ends early reports why itself.
    for (const stream of [reader.stdin, writer.stdin]) stream.on('error', () => {})
    writer.stdin.write(`set lock_timeout = '30s'; set client_min_messages = warning;
      ${keepHistory ? KEEP : ''}
      drop schema public cascade; drop schema if exists drizzle cascade; create schema public;\n`)
    createReadStream(file).pipe(reader.stdin)
    reader.stdout.pipe(writer.stdin, { end: false })
    // Only a complete file may be finished, otherwise half of it would be saved.
    await Promise.race([read, written.then(() => read)])
    writer.stdin.end()
    await written
  } finally {
    signal?.removeEventListener('abort', stop)
    stop()
  }
}

/** Ends all logins, because sessions that were ended after the backup would otherwise be valid again. */
export async function tidyUp(db: Db) {
  // The copy was made while its own backup was still running.
  await db.delete(backupRun).where(isNull(backupRun.finishedAt))
  await db.delete(session)
}

export async function restoreFiles(
  db: Db,
  from: string,
  to: string,
  progress: (done: number, total: number) => void = () => {},
  signal?: AbortSignal,
) {
  const rows = await db.select().from(attachment)
  const lost: string[] = []
  for (const [done, row] of rows.entries()) {
    signal?.throwIfAborted()
    progress(done, rows.length)
    const target = join(to, row.path)
    const present = await stat(target).catch(() => null)
    if (present?.size !== row.sizeBytes || (await checksum(target, signal)) !== row.sha256) {
      const ok = await copyFile(join(from, row.path), target, row.sha256, signal).catch((error) => {
        if (error.code === 'ENOENT') return false
        throw error
      })
      if (!ok) lost.push(`${row.originalName} (${row.path})`)
    }
    if (row.thumbnailPath) {
      const preview = join(to, row.thumbnailPath)
      if (!(await stat(preview).catch(() => null)))
        await copyFile(join(from, row.thumbnailPath), preview, null).catch(() => {})
    }
  }
  return { total: rows.length, lost }
}

interface Options {
  config: Config
  migrationsDir: string
  /** Name of a copy or "latest". Without it the available copies are listed. */
  wanted: string | undefined
  /** Allows to overwrite existing records. */
  replace: boolean
  say?: (line: string) => void
  start?: StartTool
}

/** The command for the server. Returns false if nothing was done or something is missing. */
export async function restore(options: Options): Promise<boolean> {
  const { config, migrationsDir, wanted, replace, say = console.log, start = startTool } = options
  const dir = config.backupDir
  if (!dir) throw new Error('BACKUP_DIR is not set.')
  const copies = await listCopies(dir)
  if (copies.length === 0) throw new Error(`No backup found in ${dir}.`)
  if (!wanted) {
    say('Available backups, the newest first:\n')
    for (const name of copies) say(`  ${name}`)
    say('\nRestore one with: restore <name>, or: restore latest')
    return false
  }
  const name = wanted === 'latest' ? copies[0] : copies.find((c) => c === wanted)
  if (!name) throw new Error(`There is no backup called ${wanted}. Run "restore" without a name for a list.`)
  await checkCopy(dir, name, migrationsDir)

  const before = connect(config.databaseUrl)
  try {
    const others = await before.db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'`)
    if (others.rows[0]?.n)
      throw new Error('The database is in use. Stop the app first: docker compose stop app')
    if (!replace && (await hasRecords(before.db, ['user', 'purchase', 'item', 'sale', 'expense'])))
      throw new Error(
        'This installation already contains an account or records. Add --replace to overwrite all of them.',
      )
  } finally {
    await before.pool.end()
  }
  say(`Restoring the database of ${timeOf(name)} ...`)
  await restoreDatabase(dumpPath(dir, name), config.databaseUrl, start)

  const { pool, db } = connect(config.databaseUrl)
  try {
    await tidyUp(db)
    say('Restoring the files ...')
    const { total, lost } = await restoreFiles(db, dir, config.dataDir)
    say(`Done. ${total - lost.length} of ${total} files are present and correct.`)
    for (const entry of lost) say(`  missing or damaged: ${entry}`)
    say('\nStart the app again: docker compose up -d')
    return lost.length === 0
  } finally {
    await pool.end()
  }
}
