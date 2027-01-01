import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { BackupStore } from '@vw/shared'
import { z } from 'zod'

export const MARKER = 'vintedwatcher-backup.json'
const NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/
/** A network share that does not answer must not block the app. */
const PATIENCE = 5000

const manifestSchema = z.object({
  format: z.literal(1),
  version: z.string(),
  /** Number of database changes. An older app cannot use a newer database. */
  migrations: z.number().int(),
  sha256: z.string(),
  sizeBytes: z.number().int(),
})
export type Manifest = z.infer<typeof manifestSchema>

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code
export const databaseDir = (dir: string) => join(dir, 'database')
export const dumpPath = (dir: string, name: string) => join(databaseDir(dir), `${name}.dump`)
const manifestPath = (dir: string, name: string) => join(databaseDir(dir), `${name}.json`)

export const nameOf = (time: Date) => `${time.toISOString().slice(0, 19).replaceAll(':', '-')}Z`
export const timeOf = (name: string) => `${name.slice(0, 10)}T${name.slice(11, 19).replaceAll('-', ':')}Z`

async function readMarker(dir: string): Promise<string | null> {
  try {
    return z.object({ id: z.string() }).parse(JSON.parse(await readFile(join(dir, MARKER), 'utf8'))).id
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return null
    throw error
  }
}

async function inspect(dir: string, known: string | null): Promise<BackupStore> {
  try {
    // The image has this directory itself. Without a mount it belongs to the container.
    if (dir === '/backup' && (await stat(dir)).dev === (await stat('/')).dev) return 'unmounted'
    const id = await readMarker(dir)
    if (id !== null && id !== known) return 'foreign'
    const probe = join(dir, `.${randomUUID()}`)
    await writeFile(probe, '')
    await rm(probe)
    if (id === null) return known === null ? 'new' : 'missing'
    return 'ready'
  } catch (error) {
    return codeOf(error) === 'ENOENT' ? 'unmounted' : 'unwritable'
  }
}

/** Compares the directory with the installation that is known from the database. */
export function checkStore(dir: string | undefined, known: string | null): Promise<BackupStore> {
  if (!dir) return Promise.resolve('off')
  let timer: NodeJS.Timeout | undefined
  const tooSlow = new Promise<BackupStore>((resolve) => {
    timer = setTimeout(() => resolve(known === null ? 'unwritable' : 'missing'), PATIENCE)
  })
  return Promise.race([inspect(dir, known), tooSlow]).finally(() => clearTimeout(timer))
}

export const createMarker = (dir: string, id: string) =>
  writeFile(join(dir, MARKER), `${JSON.stringify({ app: 'VintedWatcher', id }, null, 2)}\n`, { flag: 'wx' })

/** Names of the complete copies, the newest first. */
export async function listCopies(dir: string): Promise<string[]> {
  const files = await readdir(databaseDir(dir)).catch((error: unknown) => {
    if (codeOf(error) === 'ENOENT') return []
    throw error
  })
  const all = new Set(files)
  return files
    .filter((f) => f.endsWith('.dump'))
    .map((f) => f.slice(0, -'.dump'.length))
    .filter((name) => NAME.test(name) && all.has(`${name}.json`))
    .sort()
    .reverse()
}

/** A name that is not taken, also if two backups start in the same second. */
export async function freeName(dir: string, time: Date) {
  const taken = new Set(await readdir(databaseDir(dir)).catch(() => []))
  let seconds = 0
  const name = () => nameOf(new Date(time.getTime() + seconds * 1000))
  while (taken.has(`${name()}.dump`) || taken.has(`${name()}.json`)) seconds += 1
  return name()
}

export async function readManifest(dir: string, name: string): Promise<Manifest> {
  return manifestSchema.parse(JSON.parse(await readFile(manifestPath(dir, name), 'utf8')))
}

/** Makes a finished copy visible. Until then it has another name, so nobody takes half a copy for a whole one. */
export async function publish(dir: string, name: string, temporary: string, manifest: Manifest) {
  await writeFile(manifestPath(dir, name), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, dumpPath(dir, name))
}

/** Writes a stream to a file and returns what arrived. */
export async function store(source: Readable, path: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  let sizeBytes = 0
  const count = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk)
      sizeBytes += chunk.length
      done(null, chunk)
    },
  })
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await pipeline(source, count, createWriteStream(path, { flush: true, mode: 0o600 }), { signal })
  return { sha256: hash.digest('hex'), sizeBytes }
}

export async function checksum(path: string, signal?: AbortSignal) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash, { signal })
  return hash.digest('hex')
}

/** Copies a file and reads the copy again. A damaged original never replaces anything. */
export async function copyFile(from: string, to: string, sha256: string | null, signal?: AbortSignal) {
  const temporary = `${to}.part`
  try {
    const written = await store(createReadStream(from), temporary, signal)
    if (sha256 !== null && written.sha256 !== sha256) return false
    if ((await checksum(temporary, signal)) !== written.sha256)
      throw new Error(`the copy of ${from} is damaged`)
    await rename(temporary, to)
    return true
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

/** Monday of the week, as the name of that week. */
function weekOf(name: string) {
  const day = new Date(`${name.slice(0, 10)}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

/**
 * Keeps the newest copy of each of the last 7 days, 4 weeks and 12 months that have one, and everything
 * from the last two days, so that the copy made before a restore is not replaced the same evening.
 */
export function outdated(names: string[]): string[] {
  const sorted = [...names].sort().reverse()
  const age = (name: string) => Date.parse(timeOf(sorted[0] ?? name)) - Date.parse(timeOf(name))
  const keep = new Set(sorted.filter((name) => age(name) < 48 * 60 * 60 * 1000))
  const rules: [number, (name: string) => string][] = [
    [7, (n) => n.slice(0, 10)],
    [4, weekOf],
    [12, (n) => n.slice(0, 7)],
  ]
  for (const [limit, periodOf] of rules) {
    const seen = new Set<string>()
    for (const name of sorted) {
      const period = periodOf(name)
      if (seen.has(period) || seen.size === limit) continue
      seen.add(period)
      keep.add(name)
    }
  }
  return sorted.filter((name) => !keep.has(name))
}

export async function removeOutdated(dir: string) {
  for (const name of outdated(await listCopies(dir))) {
    await rm(dumpPath(dir, name))
    await rm(manifestPath(dir, name), { force: true })
  }
}

/** Removes what an interrupted backup of the database left behind. */
export async function removeLeftovers(dir: string) {
  for (const file of await readdir(databaseDir(dir)).catch(() => []))
    if (file.endsWith('.part')) await rm(join(databaseDir(dir), file), { force: true })
}
