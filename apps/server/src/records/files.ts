import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  type Attachment,
  type AttachmentKind,
  type AttachmentOwner,
  MAX_FILE_BYTES,
  today,
  type UploadResult,
} from '@vw/shared'
import { and, eq, ne } from 'drizzle-orm'
import sharp from 'sharp'
import type { Db } from '../db/index.ts'
import { attachment, expense, item, purchase, sale } from '../db/schema.ts'
import { notFound, Problem } from '../problem.ts'
import { audit, type Tx } from './audit.ts'

// Previews are made one at a time and without a cache, to stay within the memory limit.
sharp.cache(false)
sharp.concurrency(1)

const THUMBNAIL_SIZE = 480
/** Progressive JPEG, PNG and WebP are decoded completely, others in reduced size. */
const MAX_PIXELS = { stepwise: 60_000_000, complete: 20_000_000 }

type Row = typeof attachment.$inferSelect

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
}

/** The type follows from the content. Name and type sent by the browser are not trusted. */
export function detectType(head: Buffer): string | null {
  const ascii = (from: number, to: number) => head.toString('latin1', from, to)
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(0, 5) === '%PDF-') return 'application/pdf'
  if (ascii(4, 8) === 'ftyp' && /^(hei|hev|mif|msf)/.test(ascii(8, 12))) return 'image/heic'
  return null
}

const ownerColumn = {
  purchase: attachment.purchaseId,
  sale: attachment.saleId,
  item: attachment.itemId,
  expense: attachment.expenseId,
} as const

export const toAttachment = (row: Row): Attachment => ({
  id: row.id,
  kind: row.kind,
  name: row.originalName,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
  hasThumbnail: row.thumbnailPath !== null,
  createdAt: row.createdAt.toISOString(),
  voidReason: row.voidReason,
})

export async function attachmentsOf(db: Db, owner: AttachmentOwner, id: string): Promise<Attachment[]> {
  const rows = await db
    .select()
    .from(attachment)
    .where(eq(ownerColumn[owner], id))
    .orderBy(attachment.createdAt)
  return rows.map(toAttachment)
}

export async function voidAttachment(tx: Tx, id: string, reason: string) {
  const [before] = await tx.select().from(attachment).where(eq(attachment.id, id)).for('update')
  if (!before) throw notFound()
  if (before.voidedAt) return
  const values = { voidedAt: new Date(), voidReason: reason }
  await tx.update(attachment).set(values).where(eq(attachment.id, id))
  await audit(
    tx,
    'attachment',
    id,
    'voided',
    { name: before.originalName, valid: true },
    { valid: false },
    reason,
  )
}

/** Keeps the readable part of a file name. It is only shown, never used as a path. */
function cleanName(name: string) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the purpose.
  const clean = name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069/\\]/g, '').trim()
  return clean.slice(-200) || 'file'
}

export type FileStore = Awaited<ReturnType<typeof openFileStore>>

export async function openFileStore(root: string) {
  const tmp = join(root, 'tmp')
  try {
    await mkdir(tmp, { recursive: true })
    await mkdir(join(root, 'files'), { recursive: true })
    const probe = join(tmp, randomUUID())
    await (await open(probe, 'w')).close()
    // Whatever is left here belongs to an upload that was interrupted.
    for (const name of await readdir(tmp)) await rm(join(tmp, name), { force: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw new Error(
      `The data directory ${root} is not writable (${code}). Mount a volume there that belongs to user 1000.`,
    )
  }

  let queue: Promise<unknown> = Promise.resolve()
  const oneAtATime = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }

  /** Writes the upload to a temporary file and returns what is known about it. */
  async function receive(source: Readable, path: string) {
    const hash = createHash('sha256')
    let size = 0
    let head = Buffer.alloc(0)
    const inspect = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length
        if (size > MAX_FILE_BYTES) return done(new Problem(413, 'FILE_TOO_LARGE'))
        if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16)])
        hash.update(chunk)
        done(null, chunk)
      },
    })
    await pipeline(source, inspect, createWriteStream(path, { flush: true }))
    if (size === 0) throw new Problem(400, 'FILE_EMPTY')
    const type = detectType(head)
    if (type === 'image/heic') throw new Problem(415, 'FILE_HEIC')
    if (!type) throw new Problem(415, 'FILE_TYPE')
    return { size, type, sha256: hash.digest('hex') }
  }

  /** Returns false if the image is fine but too large for a preview. */
  async function makeThumbnail(input: string, output: string) {
    try {
      const meta = await sharp(input).metadata()
      const pixels = meta.width * meta.height
      const stepwise = meta.format === 'jpeg' && !meta.isProgressive
      if (pixels > (stepwise ? MAX_PIXELS.stepwise : MAX_PIXELS.complete)) return false
      await sharp(input, { sequentialRead: true, failOn: 'error' })
        .rotate()
        .resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75 })
        .toFile(output)
      return true
    } catch {
      throw new Problem(415, 'FILE_DAMAGED')
    }
  }

  return {
    async save(
      db: Db | Tx,
      source: Readable,
      target: { owner: AttachmentOwner; ownerId: string; kind: AttachmentKind; name: string },
    ): Promise<UploadResult> {
      const id = randomUUID()
      const table = { purchase, sale, item, expense }[target.owner]
      const [exists] = await db.select({ id: table.id }).from(table).where(eq(table.id, target.ownerId))
      if (!exists) throw notFound()

      const temporary = join(tmp, id)
      const temporaryThumbnail = `${temporary}.webp`
      const created: string[] = [temporary, temporaryThumbnail]
      try {
        const { size, type, sha256 } = await receive(source, temporary)
        const folder = today().slice(0, 7).replace('-', '/')
        const path = `files/originals/${folder}/${id}.${extensions[type]}`
        const hasThumbnail =
          type !== 'application/pdf' && (await oneAtATime(() => makeThumbnail(temporary, temporaryThumbnail)))
        const thumbnailPath = hasThumbnail ? `files/thumbnails/${folder}/${id}.webp` : null

        for (const [from, to] of [
          [temporary, path],
          [temporaryThumbnail, thumbnailPath],
        ] as const) {
          if (!to) continue
          await mkdir(dirname(join(root, to)), { recursive: true })
          await rename(from, join(root, to))
          created.push(join(root, to))
        }

        return await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(attachment)
            .values({
              id,
              kind: target.kind,
              [`${target.owner}Id`]: target.ownerId,
              path,
              thumbnailPath,
              originalName: cleanName(target.name),
              mimeType: type,
              sizeBytes: size,
              sha256,
            })
            .returning()
          if (!row) throw new Error('attachment was not saved')
          const { kind, originalName } = row
          await audit(
            tx,
            'attachment',
            id,
            'uploaded',
            {},
            { name: originalName, kind, sizeBytes: size, sha256 },
          )
          const [same] = await tx
            .select({ id: attachment.id })
            .from(attachment)
            .where(and(eq(attachment.sha256, sha256), ne(attachment.id, id)))
            .limit(1)
          return { ...toAttachment(row), duplicate: same !== undefined }
        })
      } catch (error) {
        for (const path of created) await rm(path, { force: true })
        if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw new Problem(507, 'STORAGE_FULL')
        throw error
      }
    },

    async read(db: Db, id: string, thumbnail: boolean) {
      const [row] = await db.select().from(attachment).where(eq(attachment.id, id))
      const path = thumbnail ? row?.thumbnailPath : row?.path
      if (!row || !path) throw notFound()
      const full = join(root, path)
      const info = await stat(full).catch(() => null)
      if (!info) throw new Problem(404, 'FILE_MISSING')
      return {
        stream: createReadStream(full),
        size: info.size,
        type: thumbnail ? 'image/webp' : row.mimeType,
        name: row.originalName,
      }
    },
  }
}
