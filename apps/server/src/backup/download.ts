import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { MARKER } from './store.ts'

const BLOCK = 512
const padding = (size: number) => (BLOCK - (size % BLOCK)) % BLOCK

/** Header of one file in a tar archive (ustar). All our paths are short and plain ASCII. */
function header(path: string, size: number, time: Date) {
  const block = Buffer.alloc(BLOCK)
  if (path.length > 100) throw new Error(`path too long for the archive: ${path}`)
  const octal = (value: number, length: number) => `${value.toString(8).padStart(length - 1, '0')}\0`
  block.write(path, 0)
  block.write(octal(0o600, 8), 100)
  block.write(octal(1000, 8), 108)
  block.write(octal(1000, 8), 116)
  block.write(octal(size, 12), 124)
  block.write(octal(Math.floor(time.getTime() / 1000), 12), 136)
  block.write(' '.repeat(8), 148)
  block.write('0', 156)
  block.write('ustar\x0000', 257)
  const sum = block.reduce((total, byte) => total + byte, 0)
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return block
}

/**
 * One saved state with all files as a tar archive. Unpacked, it is a complete backup directory.
 * It is put together while it is sent, so it needs neither memory nor disk space.
 */
export async function archive(dir: string, name: string) {
  const files = (await readdir(join(dir, 'files'), { recursive: true, withFileTypes: true }).catch(() => []))
    .filter((f) => f.isFile() && !f.name.endsWith('.part'))
    .map((f) => join(f.parentPath, f.name).slice(dir.length + 1))
    .sort()
  const entries: { path: string; size: number; time: Date }[] = []
  for (const path of [MARKER, `database/${name}.json`, `database/${name}.dump`, ...files]) {
    const info = await stat(join(dir, path))
    entries.push({ path, size: info.size, time: info.mtime })
  }
  async function* content() {
    for (const { path, size, time } of entries) {
      yield header(path, size, time)
      // `end` keeps the announced size. A file that became shorter breaks the download off.
      let sent = 0
      if (size > 0)
        for await (const chunk of createReadStream(join(dir, path), { end: size - 1 })) {
          sent += chunk.length
          yield chunk
        }
      if (sent !== size) throw new Error(`${path} has changed while it was sent`)
      yield Buffer.alloc(padding(size))
    }
    yield Buffer.alloc(2 * BLOCK)
  }
  const size = entries.reduce((n, e) => n + BLOCK + e.size + padding(e.size), 2 * BLOCK)
  return { size, stream: Readable.from(content(), { objectMode: false }) }
}
