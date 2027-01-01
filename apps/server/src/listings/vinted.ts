import type { Listing } from '@vw/shared'
import { at, cents, isObject, type Json, listedSince, prices, text } from './fields.ts'

/**
 * The page brings its data along as rows of the form `id:json`, cut into pieces for several scripts.
 * Long texts have rows of their own, `id:T<length in bytes>,text`, and are mentioned as `$id`.
 */
function pageData(html: string) {
  let stream = ''
  for (const [, piece] of html.matchAll(/self\.__next_f\.push\((\[1,"(?:[^"\\]|\\.)*"\])\)/g)) {
    try {
      stream += (JSON.parse(piece as string) as [number, string])[1]
    } catch {}
  }
  const bytes = Buffer.from(stream)
  const texts = new Map<string, string>()
  const rows: unknown[] = []
  for (let pos = 0; pos < bytes.length; ) {
    const colon = bytes.indexOf(':', pos)
    if (colon < 0) break
    const id = bytes.toString('utf8', pos, colon).trim()
    const comma = bytes[colon + 1] === 0x54 ? bytes.indexOf(',', colon) : -1
    const length = comma < 0 ? '' : bytes.toString('latin1', colon + 2, comma)
    if (/^[0-9a-f]{1,7}$/.test(length)) {
      pos = comma + 1 + Number.parseInt(length, 16)
      texts.set(id, bytes.toString('utf8', comma + 1, pos))
      continue
    }
    const end = bytes.indexOf('\n', colon)
    const row = bytes.toString('utf8', colon + 1, end < 0 ? bytes.length : end)
    pos = end < 0 ? bytes.length : end + 1
    if (!/^[[{]/.test(row)) continue
    try {
      rows.push(JSON.parse(row))
    } catch {}
  }
  return { rows, texts }
}

/** Collects the named parts of the page and the block with the prices. */
function partsOf(rows: unknown[]) {
  const parts = new Map<string, Json>()
  let pricing: Json | undefined
  const open = [...rows].reverse()
  while (open.length > 0) {
    const node = open.pop()
    if (typeof node !== 'object' || node === null) continue
    if (isObject(node)) {
      if (typeof node.type === 'string' && isObject(node.data) && !parts.has(node.type))
        parts.set(node.type, node.data)
      if (isObject(node.services) && isObject(node.originalAskingAmount)) pricing ??= node
    }
    open.push(...Object.values(node).reverse())
  }
  return { parts, pricing }
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return entities[name] ?? all
    const code = hex ? Number.parseInt(hex, 16) : Number(dec)
    return code <= 0x10ffff ? String.fromCodePoint(code) : all
  })

/** Title, text and photo that every page offers for previews in messengers. */
function previewTags(html: string) {
  const tags = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/g)) {
    const name = /\sproperty="og:(\w+)"/.exec(tag)?.[1]
    const content = /\scontent="([^"]*)"/.exec(tag)?.[1]
    if (name && content && !tags.has(name)) tags.set(name, decode(content))
  }
  return tags
}

function product(html: string): Json | undefined {
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>(.*?)<\/script>/gs)) {
    try {
      const data: unknown = JSON.parse(json as string)
      if (at(data, '@type') === 'Product') return data as Json
    } catch {}
  }
}

/** Reads a public item page. Returns null if it is not one, or if Vinted has changed it completely. */
export function readVinted(html: string): { listing: Listing; photoUrl: string | null } | null {
  const { rows, texts } = pageData(html)
  const { parts, pricing } = partsOf(rows)
  const tags = previewTags(html)
  const ld = product(html)

  const title = text(ld?.name, 200) ?? text(tags.get('title')?.replace(/\s*\|\s*Vinted\s*$/, ''), 200)
  if (!title || (!pricing && !ld && parts.size === 0)) return null

  const attributes = at(parts.get('attributes'), 'attributes')
  const attribute = (code: RegExp) =>
    Array.isArray(attributes)
      ? at(
          attributes.find((a) => code.test(String(at(a, 'code')))),
          'data',
          'value',
        )
      : undefined

  const own = at(parts.get('description'), 'description')
  const long = typeof own === 'string' && /^\$[0-9a-f]+$/.test(own) ? texts.get(own.slice(1)) : undefined
  const written = long ?? (typeof own === 'string' ? own.replace(/^\$\$/, '$') : undefined)
  const material = text(attribute(/^material$/), 200)
  const description = [text(written ?? ld?.description ?? tags.get('description'), 4500)]
  if (material) description.push(`Material: ${material}`)

  const crumbs = at(parts.get('breadcrumbs'), 'breadcrumbs')
  const category = Array.isArray(crumbs)
    ? crumbs
        .filter((c) => /^\/catalog\/\d+[^/]*$/.test(String(at(c, 'url'))))
        .map((c) => at(c, 'title'))
        .slice(-3)
        .join(' / ')
    : ld?.category

  const services = at(pricing, 'services')
  const asked = at(pricing, 'originalAskingAmount')
  const seller = [...parts.values()].find((p) => 'feedback_count' in p && typeof p.name === 'string')
  const photo = ld?.image ?? tags.get('image')
  return {
    listing: {
      title,
      description: description.filter(Boolean).join('\n\n') || null,
      brand: text(attribute(/^brand$/) ?? at(ld, 'brand', 'name'), 100),
      category: text(category, 100),
      size: text(attribute(/^size/), 50),
      color: text(attribute(/^colou?r$/) ?? ld?.color, 50),
      condition: text(attribute(/^status$/), 100),
      ...prices(
        at(asked, 'currencyCode') ?? at(ld, 'offers', 'priceCurrency'),
        cents(at(asked, 'amount') ?? at(ld, 'offers', 'price')),
        at(services, 'isPickUpOnly') === true
          ? null
          : cents(at(services, 'shipping', 'finalPrice', 'amount')),
        cents(at(services, 'buyerProtection', 'finalPrice', 'amount')),
      ),
      listed: listedSince(attribute(/^upload_date$/)),
      // Professional sellers can be taxed in different ways, so that stays open.
      supplierVatType: seller?.business === false ? 'private' : 'unknown',
      supplierUsername: text(seller?.name, 100),
      supplierName: null,
      supplierAddress: null,
    },
    photoUrl: typeof photo === 'string' ? photo : null,
  }
}
