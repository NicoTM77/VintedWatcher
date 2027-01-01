import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_FILE_BYTES } from '@vw/shared'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, ORIGIN, startSignedIn, type TestApp } from './helpers.ts'

let t: TestApp
let c: Client
let owner: string
let jpeg: Buffer
beforeAll(async () => {
  ;({ t, client: c } = await startSignedIn())
  owner = `owner=item&id=${(await c.post('/api/v1/items', { title: 'Vase' })).body.id}`
  jpeg = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#a33' } })
    .jpeg()
    .toBuffer()
})
afterAll(() => t.close())
const storedFiles = async () =>
  (await readdir(t.dataDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).length

describe('files', () => {
  it('stores the original unchanged and makes a small preview', async () => {
    const up = await c.upload(`${owner}&kind=item_photo`, jpeg, '../../Müller "1".jpg')
    expect(up).toMatchObject({ status: 201, body: { mimeType: 'image/jpeg', hasThumbnail: true } })
    expect(up.body).toMatchObject({ name: '....Müller "1".jpg', duplicate: false })

    const file = await c.get(`/api/v1/attachments/${up.body.id}/file`)
    expect(file.raw.rawPayload.equals(jpeg)).toBe(true)
    expect(file.headers).toMatchObject({
      'content-type': 'image/jpeg',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
      'content-disposition': "inline; filename*=UTF-8''....M%C3%BCller%20%221%22.jpg",
    })
    const preview = await c.get(`/api/v1/attachments/${up.body.id}/thumbnail`)
    const meta = await sharp(preview.raw.rawPayload).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 480, 270])
    expect((await c.get('/api/v1/items')).body.rows[0].photoId).toBe(up.body.id)

    const again = await c.upload(`${owner}&kind=other`, jpeg)
    expect(again.body.duplicate).toBe(true)
  })

  it('accepts a PDF without a preview', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%%EOF')
    const up = await c.upload(`${owner}&kind=receipt`, pdf, 'beleg.pdf')
    expect(up.body).toMatchObject({ mimeType: 'application/pdf', hasThumbnail: false })
    expect((await c.get(`/api/v1/attachments/${up.body.id}/thumbnail`)).status).toBe(404)
  })

  it('rejects wrong files and leaves nothing behind', async () => {
    const before = await storedFiles()
    const cases: [Buffer, number, string][] = [
      [Buffer.from('<script>alert(1)</script>'), 415, 'FILE_TYPE'],
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 415, 'FILE_TYPE'],
      [Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1'), 415, 'FILE_HEIC'],
      [jpeg.subarray(0, 400), 415, 'FILE_DAMAGED'],
      [Buffer.alloc(0), 400, 'FILE_EMPTY'],
    ]
    for (const [file, status, code] of cases) {
      const res = await c.upload(`${owner}&kind=receipt`, file)
      expect([res.status, res.body?.code], code).toEqual([status, code])
    }
    // Over a real connection, because the simulated one does not stop sending.
    const url = await t.app.listen({ port: 0, host: '127.0.0.1' })
    const tooLarge = await fetch(`${url}/api/v1/attachments?${owner}&kind=receipt`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        'content-type': 'application/octet-stream',
      },
      body: Buffer.concat([jpeg, Buffer.alloc(MAX_FILE_BYTES)]),
    })
    expect([tooLarge.status, await tooLarge.json()]).toEqual([413, { code: 'FILE_TOO_LARGE' }])

    const nobody = 'owner=sale&id=00000000-0000-4000-8000-000000000000&kind=receipt'
    expect((await c.upload(nobody, jpeg)).status).toBe(404)
    expect(await storedFiles()).toBe(before)
  })

  it('marks a wrong upload as invalid but keeps the file', async () => {
    const up = await c.upload(`${owner}&kind=receipt`, jpeg)
    const url = `/api/v1/attachments/${up.body.id}`
    expect((await c.post(`${url}/void`, { reason: 'x' })).body.code).toBe('REASON_MISSING')
    expect((await c.post(`${url}/void`, { reason: 'Falscher Beleg' })).status).toBe(200)
    expect((await c.get(`${url}/file`)).status).toBe(200)
    const { rows } = await t.pool.query('select path from attachment where id = $1', [up.body.id])
    expect((await readFile(join(t.dataDir, rows[0].path))).equals(jpeg)).toBe(true)
  })

  it('shows files only after login', async () => {
    const up = await c.upload(`${owner}&kind=receipt`, jpeg)
    expect((await new Client(t).get(`/api/v1/attachments/${up.body.id}/file`)).status).toBe(401)
  })
})
