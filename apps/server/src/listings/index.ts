import type { ListingResult } from '@vw/shared'
import { and, desc, eq } from 'drizzle-orm'
import type { FastifyBaseLogger } from 'fastify'
import type { Config } from '../config.ts'
import type { Db } from '../db/index.ts'
import { item, purchase } from '../db/schema.ts'
import { Problem } from '../problem.ts'
import { detectType } from '../records/files.ts'
import { createEbay } from './ebay.ts'
import { type Http, ListingError } from './http.ts'
import { findLink, isVintedItem, type Link } from './link.ts'
import { readVinted } from './vinted.ts'

const MAX_PAGE = 5 * 1024 * 1024
const MAX_PHOTO = 5 * 1024 * 1024

const isPhotoHost = (url: URL) =>
  /^images\d*\.vinted\.net$/.test(url.hostname) || url.hostname === 'i.ebayimg.com'

/** Looks up one listing when the user asks for it. Nothing is saved here. */
export function createListings(config: Pick<Config, 'ebay'>, http: Http) {
  const ebay = config.ebay && createEbay(http, config.ebay)

  async function vinted(link: Link) {
    const res = await http({
      url: link.url,
      allowed: (url) => isVintedItem(url),
      maxBytes: MAX_PAGE,
      headers: { accept: 'text/html', 'accept-language': 'de-DE,de;q=0.9' },
    })
    if (res.status === 404 || res.status === 410) throw new ListingError('gone', `Vinted: ${res.status}`)
    if (res.status >= 500) throw new ListingError('unreachable', `Vinted: ${res.status}`)
    if (res.status !== 200) throw new ListingError('refused', `Vinted: ${res.status}`)
    return readVinted(res.body.toString())
  }

  /** A missing photo is no reason to fail. */
  async function photoOf(address: string | null, log: FastifyBaseLogger) {
    const url = address ? URL.parse(address) : null
    if (!url) return null
    try {
      const res = await http({
        url,
        allowed: isPhotoHost,
        maxBytes: MAX_PHOTO,
        headers: { accept: 'image/webp,image/jpeg,image/png' },
      })
      const type = detectType(res.body)
      if (res.status !== 200 || !type || !/^image\/(jpeg|png|webp)$/.test(type)) return null
      return `data:${type};base64,${res.body.toString('base64')}`
    } catch (error) {
      log.warn({ reason: (error as Error).message }, 'photo of a listing not loaded')
      return null
    }
  }

  return async (db: Db, input: string, log: FastifyBaseLogger): Promise<ListingResult> => {
    const link = findLink(input)
    if (!link) throw new Problem(400, 'LINK_UNKNOWN')
    const [existing] = await db
      .select({ id: purchase.id, title: item.title, orderedOn: purchase.orderedOn })
      .from(purchase)
      .innerJoin(item, eq(item.purchaseId, purchase.id))
      .where(and(eq(purchase.source, link.source), eq(purchase.externalId, link.id)))
      .orderBy(desc(purchase.createdAt), item.position)
      .limit(1)
    const known = {
      source: link.source,
      sourceUrl: link.url.href,
      externalId: link.id,
      existing: existing ?? null,
    }
    try {
      if (link.source === 'ebay' && !ebay) throw new ListingError('ebay_not_set_up', 'no access to eBay')
      const found = link.source === 'ebay' ? await ebay?.(link) : await vinted(link)
      if (!found) throw new ListingError('unreadable', 'no details found')
      return { ...known, problem: null, listing: found.listing, photo: await photoOf(found.photoUrl, log) }
    } catch (error) {
      if (!(error instanceof ListingError)) throw error
      log.warn(
        { source: link.source, problem: error.problem, reason: error.message },
        'listing could not be read',
      )
      return { ...known, problem: error.problem, listing: null, photo: null }
    }
  }
}
export type Listings = ReturnType<typeof createListings>
