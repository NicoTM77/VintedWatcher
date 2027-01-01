import { type Listing, today } from '@vw/shared'
import { at, cents, isObject, type Json, prices, text } from './fields.ts'
import { type Http, type HttpResponse, ListingError } from './http.ts'
import type { Link } from './link.ts'

const API = 'https://api.ebay.com'
const MAX_BYTES = 2 * 1024 * 1024
const allowed = (url: URL) => url.hostname === 'api.ebay.com'

const jsonOf = (res: HttpResponse): unknown => {
  try {
    return JSON.parse(res.body.toString())
  } catch {
    return undefined
  }
}

/** Reads items with eBay's official interface, because eBay does not allow programs to read its pages. */
export function createEbay(http: Http, login: { id: string; secret: string }) {
  let token: { value: string; expires: number } | undefined

  async function accessToken() {
    if (token && token.expires > Date.now()) return token.value
    const res = await http({
      url: new URL('/identity/v1/oauth2/token', API),
      allowed,
      maxBytes: MAX_BYTES,
      headers: {
        authorization: `Basic ${Buffer.from(`${login.id}:${login.secret}`).toString('base64')}`,
      },
      form: { grant_type: 'client_credentials', scope: `${API}/oauth/api_scope` },
    })
    const data = jsonOf(res)
    const value = at(data, 'access_token')
    if (res.status !== 200 || typeof value !== 'string')
      throw new ListingError(res.status >= 500 ? 'unreachable' : 'ebay_login', `token: ${res.status}`)
    // Renewed a minute early, so that it does not run out on the way.
    token = { value, expires: Date.now() + (Number(at(data, 'expires_in')) || 0) * 1000 - 60_000 }
    return value
  }

  return async (link: Extract<Link, { source: 'ebay' }>) => {
    const url = new URL('/buy/browse/v1/item/get_item_by_legacy_id', API)
    url.searchParams.set('legacy_item_id', link.id)
    if (link.variation) url.searchParams.set('legacy_variation_id', link.variation)
    const res = await http({
      url,
      allowed,
      maxBytes: MAX_BYTES,
      headers: {
        authorization: `Bearer ${await accessToken()}`,
        'x-ebay-c-marketplace-id': link.marketplace,
        // Without a destination eBay leaves out the shipping costs.
        'x-ebay-c-enduserctx': 'contextualLocation=country%3DDE',
      },
    })
    const data = jsonOf(res)
    if (res.status === 200 && isObject(data)) return readEbay(data)
    if (res.status === 401) token = undefined
    const error = at(data, 'errors', 0, 'errorId')
    const detail = `eBay: ${res.status}, error ${String(error)}`
    if (error === 11006) throw new ListingError('variants', detail)
    if (res.status === 404) throw new ListingError('gone', detail)
    if (res.status === 401 || res.status === 403) throw new ListingError('ebay_login', detail)
    if (res.status === 429) throw new ListingError('refused', detail)
    throw new ListingError(res.status >= 500 ? 'unreachable' : 'unreadable', detail)
  }
}

export function readEbay(item: Json): { listing: Listing; photoUrl: string | null } | null {
  const title = text(item.title, 200)
  if (!title) return null
  const currency = at(item, 'price', 'currency')
  const options = Array.isArray(item.shippingOptions) ? item.shippingOptions : []
  const shipping = options
    .filter((o) => at(o, 'shippingCost', 'currency') === currency)
    .map((o) => cents(at(o, 'shippingCost', 'value')))
    .filter((c) => c !== null)
  const seller = isObject(item.seller) ? item.seller : {}
  const legal = seller.sellerLegalInfo
  const address = at(legal, 'sellerProvidedLegalAddress')
  const line = (...keys: string[]) =>
    keys
      .map((k) => text(at(address, k), 100))
      .filter(Boolean)
      .join(' ')
  const material = text(item.material, 200)
  const photo = at(item, 'image', 'imageUrl')
  const created = new Date(String(item.itemCreationDate))
  const listedOn = Number.isNaN(created.getTime()) ? null : today(created)
  return {
    listing: {
      title,
      description:
        [text(item.shortDescription, 4500), material && `Material: ${material}`]
          .filter(Boolean)
          .join('\n\n') || null,
      brand: text(item.brand, 100),
      category: text(
        typeof item.categoryPath === 'string' ? item.categoryPath.split('|').slice(-3).join(' / ') : null,
        100,
      ),
      size: text(item.size, 50),
      color: text(item.color, 50),
      condition: text(item.condition, 100),
      ...prices(
        currency,
        cents(at(item, 'price', 'value')),
        shipping.length > 0 ? Math.min(...shipping) : null,
        null,
      ),
      listed: listedOn ? { from: listedOn, to: listedOn } : null,
      supplierVatType: seller.sellerAccountType === 'INDIVIDUAL' ? 'private' : 'unknown',
      supplierUsername: text(seller.username, 100),
      supplierName: text(at(legal, 'name'), 200),
      supplierAddress: text(
        [line('addressLine1'), line('addressLine2'), line('postalCode', 'city'), line('countryName')]
          .filter(Boolean)
          .join('\n'),
        500,
      ),
    },
    photoUrl: typeof photo === 'string' ? photo : null,
  }
}
