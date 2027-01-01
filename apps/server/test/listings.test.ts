import type { ListingResult } from '@vw/shared'
import { afterEach, describe, expect, test } from 'vitest'
import { listedSince } from '../src/listings/fields.ts'
import type { Http, HttpRequest, HttpResponse } from '../src/listings/http.ts'
import { http, isPublicAddress, ListingError } from '../src/listings/http.ts'
import { findLink } from '../src/listings/link.ts'
import { readVinted } from '../src/listings/vinted.ts'
import { type Client, startSignedIn, type TestApp } from './helpers.ts'

// Invented listings in the form that Vinted and eBay use.
const ITEM = 'https://www.vinted.de/items/1234567-blaue-kanne'
const PHOTO = 'https://images1.vinted.net/t/kanne.png?s=1'
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const LONG = `Große Kanne für „Tee“.\n${'Sehr schön. '.repeat(120)}`.trim()

const part = (type: string, data: object) => ['$', '$L1', null, { data: { type, name: type, data } }]
const money = (amount: string, currencyCode = 'EUR') => ({ amount, currencyCode })

function page({ business = false, currency = 'EUR', pickup = false, ld = true } = {}) {
  const rows = [
    'a:I["module",["chunk"]]\n',
    `5f:T${Buffer.byteLength(LONG).toString(16)},${LONG}`,
    `b:${JSON.stringify([
      part('attributes', {
        attributes: [
          { code: 'brand', data: { title: 'Marke', value: 'Muster & Co' } },
          { code: 'size_familiar', data: { title: 'Größe', value: 'EU 36' } },
          { code: 'status', data: { title: 'Zustand', value: 'Gut' } },
          { code: 'material', data: { title: 'Material', value: 'Ton' } },
          { code: 'color', data: { title: 'Farbe', value: 'Blau' } },
          { code: 'upload_date', data: { title: 'Hochgeladen', value: '3 Wochen' } },
        ],
      }),
      part('breadcrumbs', {
        breadcrumbs: [
          { title: 'Home', url: '/catalog/1-home' },
          { title: 'Kannen', url: '/catalog/2-pots' },
          { title: 'Muster Kannen', url: '/catalog/2-pots/brand/3-muster' },
        ],
      }),
      part('description', { description: '$5f' }),
      part('seller', { business, feedback_count: 3, name: 'erika_test' }),
    ])}\n`,
    `c:${JSON.stringify([
      '$',
      '$L2',
      null,
      {
        pricingServices: {
          services: {
            isPickUpOnly: pickup,
            buyerProtection: { finalPrice: money('1.5', currency) },
            shipping: { originalPrice: money('5.45', currency), finalPrice: money('2.99', currency) },
          },
          originalAskingAmount: money('16', currency),
        },
      },
    ])}\n`,
  ].join('')
  // The pieces end anywhere, also in the middle of a row.
  const cut = Math.floor(rows.length / 2)
  const scripts = [rows.slice(0, cut), rows.slice(cut)]
    .map((s) => `<script>self.__next_f.push(${JSON.stringify([1, s])})</script>`)
    .join('')
  const product = { '@type': 'Product', name: 'Blaue Kanne', image: PHOTO, color: 'Rot' }
  return `<html><head><meta property="og:title" content="Blaue Kanne &amp; Deckel | Vinted"/>
    <meta property="og:image" content="${PHOTO.replaceAll('&', '&amp;')}"/>
    ${ld ? `<script type="application/ld+json">${JSON.stringify(product)}</script>` : ''}</head>
    <body>${scripts}</body></html>`
}

const answer = (body: string | Buffer, status = 200): HttpResponse => ({
  status,
  url: new URL(ITEM),
  type: '',
  body: Buffer.from(body),
})

describe('finding the link', () => {
  test.each([
    [ITEM, ITEM],
    [`Schau mal: ${ITEM}?referrer=app&utm_source=x!`, ITEM],
    ['vinted.fr/items/42', 'https://www.vinted.fr/items/42'],
    ['www.vinted.de/items/42-a.', 'https://www.vinted.de/items/42-a'],
    ['https://www.ebay.de/itm/123456789012?hash=abc&_trksid=1', 'https://www.ebay.de/itm/123456789012'],
    ['https://m.ebay.de/itm/Tolle-Kanne/123456789012', 'https://www.ebay.de/itm/123456789012'],
    ['https://ebay.de/itm/123456789012?var=55', 'https://www.ebay.de/itm/123456789012?var=55'],
  ])('%s', (text, url) => expect(findLink(text)?.url.href).toBe(url))

  test.each([
    'Kanne',
    'https://www.vinted.de/member/1-erika',
    'https://www.vinted.de.example.test/items/42',
    'https://evil.test/www.vinted.de/items/42',
    'https://vinted.example.test/items/42',
    'https://user@evil.test/items/42?x=vinted.de',
    'https://ebay.constructor/itm/123456789012',
    'https://ebay.us/m/AbCdEf',
  ])('not %s', (text) => expect(findLink(text)).toBeNull())
})

describe('reading a Vinted page', () => {
  test('takes everything the page offers', () => {
    expect(readVinted(page())).toEqual({
      listing: {
        title: 'Blaue Kanne',
        description: `${LONG}\n\nMaterial: Ton`,
        brand: 'Muster & Co',
        category: 'Home / Kannen',
        size: 'EU 36',
        color: 'Blau',
        condition: 'Gut',
        goodsCents: 1600,
        shippingCents: 299,
        feeCents: 150,
        listed: { from: expect.any(String), to: expect.any(String) },
        original: null,
        supplierVatType: 'private',
        supplierUsername: 'erika_test',
        supplierName: null,
        supplierAddress: null,
      },
      photoUrl: PHOTO,
    })
  })
  test('sold items lack the product block', () => {
    const result = readVinted(page({ ld: false }))
    expect(result).toMatchObject({ listing: { title: 'Blaue Kanne & Deckel' }, photoUrl: PHOTO })
  })
  test('leaves open what is not certain', () => {
    expect(readVinted(page({ business: true }))?.listing.supplierVatType).toBe('unknown')
    expect(readVinted(page({ pickup: true }))?.listing.shippingCents).toBeNull()
    expect(readVinted(page({ currency: 'PLN' }))?.listing).toMatchObject({
      goodsCents: null,
      shippingCents: null,
      feeCents: null,
      original: { currency: 'PLN', cents: 1600 },
    })
  })
  test('reads how long it has been online', () => {
    const now = Date.parse('2026-05-20T10:00:00Z')
    const since = (age: unknown) => listedSince(age, now)
    expect(since('5 Min.')).toEqual({ from: '2026-05-20', to: '2026-05-20' })
    expect(since('20 h')).toEqual({ from: '2026-05-19', to: '2026-05-19' })
    expect(since('1 Tag')).toEqual({ from: '2026-05-18', to: '2026-05-19' })
    expect(since('vor 3 Tagen')).toEqual({ from: '2026-05-16', to: '2026-05-17' })
    expect(since('2 Wochen')).toEqual({ from: '2026-04-29', to: '2026-05-06' })
    expect(since('einem Monat')).toEqual({ from: '2026-03-20', to: '2026-04-20' })
    for (const other of ['il y a 2 jours', '', undefined, 'bald', '9999 Tage'])
      expect(since(other)).toBeNull()
  })
  test('other pages are not listings', () => {
    expect(readVinted('<title>Just a moment...</title>')).toBeNull()
    expect(readVinted('<meta property="og:title" content="Vinted"/>')).toBeNull()
    expect(readVinted('')).toBeNull()
  })
})

describe('outgoing requests', () => {
  test('only public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1'])
      expect(isPublicAddress(ip), ip).toBe(false)
    for (const ip of [
      '::1',
      '::ffff:127.0.0.1',
      'fe80::1',
      'fd00::1',
      '64:ff9b::a00:1',
      '2002:a00:1::',
      '0.0.0.0',
      'x',
    ])
      expect(isPublicAddress(ip), ip).toBe(false)
    for (const ip of ['93.184.215.14', '172.15.0.1', '2606:4700::1'])
      expect(isPublicAddress(ip), ip).toBe(true)
  })
  test('refuses other protocols, ports, hosts and local names', async () => {
    const get = (url: string, allowed = true) =>
      http({ url: new URL(url), allowed: () => allowed, maxBytes: 10 })
    await expect(get('http://example.test')).rejects.toThrow(ListingError)
    await expect(get('https://example.test:8443')).rejects.toThrow('not allowed')
    await expect(get('https://example.test', false)).rejects.toThrow('not allowed')
    await expect(get('https://localhost')).rejects.toThrow('not a public address')
  })
})

describe('looking up a link', () => {
  let t: TestApp
  let client: Client
  let requests: HttpRequest[]
  const start = async (respond: (req: HttpRequest) => HttpResponse, env = {}) => {
    requests = []
    const fake: Http = async (req) => {
      requests.push(req)
      return respond(req)
    }
    ;({ t, client } = await startSignedIn(env, fake))
  }
  const look = async (text: string) => (await client.post('/api/v1/listing', { text })).body as ListingResult
  afterEach(() => t.close())

  test('Vinted, with photo, and saving the details', async () => {
    await start(({ url }) => answer(url.href === PHOTO ? PNG : page()))
    const found = await look(`Kanne ${ITEM}?ref=1`)
    expect(found).toMatchObject({
      source: 'vinted',
      sourceUrl: ITEM,
      externalId: '1234567',
      existing: null,
      problem: null,
      listing: { goodsCents: 1600 },
      photo: `data:image/png;base64,${PNG.toString('base64')}`,
    })
    const photoRequest = requests[1] as HttpRequest
    expect(photoRequest.allowed(new URL('https://images2.vinted.net/a'))).toBe(true)
    expect(photoRequest.allowed(new URL('https://images1.vinted.net.evil.test/a'))).toBe(false)
    expect((requests[0] as HttpRequest).allowed(new URL('https://www.vinted.de/member/1'))).toBe(false)

    const created = await client.post('/api/v1/purchases', {
      source: 'vinted',
      status: 'ordered',
      orderedOn: '2026-03-01',
      sourceUrl: found.sourceUrl,
      externalId: found.externalId,
      goodsCents: 1600,
      items: [{ title: 'Blaue Kanne', size: 'EU 36', brand: 'Muster & Co', description: 'Schön' }],
    })
    expect(created.status).toBe(201)
    const { id } = created.body as { id: string }
    const purchase = (await client.get(`/api/v1/purchases/${id}`)).body
    const item = (await client.get(`/api/v1/items/${purchase.items[0].id}`)).body
    expect(item).toMatchObject({ size: 'EU 36', brand: 'Muster & Co', description: 'Schön', color: null })

    // The same link again shows what was already recorded.
    expect((await look(ITEM)).existing).toEqual({ id, title: 'Blaue Kanne', orderedOn: '2026-03-01' })
  })

  test('tells apart why it did not work', async () => {
    let next: () => HttpResponse = () => answer('')
    await start(() => next())
    const problem = async (respond: () => HttpResponse) => {
      next = respond
      const result = await look(ITEM)
      expect(result).toMatchObject({ sourceUrl: ITEM, externalId: '1234567', listing: null, photo: null })
      return result.problem
    }
    expect(await problem(() => answer('', 404))).toBe('gone')
    expect(await problem(() => answer('', 403))).toBe('refused')
    expect(await problem(() => answer('', 429))).toBe('refused')
    expect(await problem(() => answer('', 503))).toBe('unreachable')
    expect(await problem(() => answer('<html></html>'))).toBe('unreadable')
    const timeout = () => {
      throw new ListingError('unreachable', 'timeout')
    }
    expect(await problem(timeout)).toBe('unreachable')

    const unknown = await client.post('/api/v1/listing', { text: 'https://example.test/items/1' })
    expect([unknown.status, unknown.body]).toEqual([400, { code: 'LINK_UNKNOWN' }])
  })

  test('a photo that fails does not matter', async () => {
    await start(({ url }) => (url.href === PHOTO ? answer('<html>', 200) : answer(page())))
    expect(await look(ITEM)).toMatchObject({ problem: null, photo: null, listing: { title: 'Blaue Kanne' } })
  })

  const EBAY = 'https://www.ebay.de/itm/123456789012'
  test('eBay needs keys and is never read without them', async () => {
    await start(() => answer(''))
    expect(await look(EBAY)).toMatchObject({ source: 'ebay', problem: 'ebay_not_set_up' })
    expect(requests).toHaveLength(0)
  })

  test('eBay through its interface', async () => {
    const item = {
      title: 'Alte Kanne',
      price: { value: '24.90', currency: 'EUR' },
      shippingOptions: [
        { shippingCost: { value: '6.99', currency: 'EUR' } },
        { shippingCost: { value: '4.50', currency: 'EUR' } },
      ],
      itemCreationDate: '2026-04-30T23:30:00.000Z',
      condition: 'Gebraucht',
      categoryPath: 'Haus|Küche|Kannen',
      seller: {
        username: 'muster_shop',
        sellerAccountType: 'BUSINESS',
        sellerLegalInfo: {
          name: 'Muster GmbH',
          sellerProvidedLegalAddress: {
            addressLine1: 'Musterweg 1',
            postalCode: '12345',
            city: 'Musterstadt',
          },
        },
      },
    }
    let response = answer(JSON.stringify(item))
    await start(
      ({ url }) =>
        url.pathname.includes('token')
          ? answer(JSON.stringify({ access_token: 'token-1', expires_in: 7200 }))
          : response,
      { EBAY_CLIENT_ID: 'test-id', EBAY_CLIENT_SECRET: 'test-secret' },
    )
    expect(await look(EBAY)).toMatchObject({
      problem: null,
      listing: {
        title: 'Alte Kanne',
        goodsCents: 2490,
        shippingCents: 450,
        listed: { from: '2026-05-01', to: '2026-05-01' },
        category: 'Haus / Küche / Kannen',
        supplierVatType: 'unknown',
        supplierUsername: 'muster_shop',
        supplierName: 'Muster GmbH',
        supplierAddress: 'Musterweg 1\n12345 Musterstadt',
      },
    })
    expect(requests.map((r) => r.url.host)).toEqual(['api.ebay.com', 'api.ebay.com'])
    expect(requests[1]?.headers).toMatchObject({
      authorization: 'Bearer token-1',
      'x-ebay-c-marketplace-id': 'EBAY_DE',
    })

    response = answer('{"errors":[{"errorId":11006}]}', 400)
    expect((await look(EBAY)).problem).toBe('variants')
    response = answer('{"errors":[{"errorId":11001}]}', 404)
    expect((await look(EBAY)).problem).toBe('gone')
    // The token was used again all along.
    expect(requests.filter((r) => r.url.pathname.includes('token'))).toHaveLength(1)
    response = answer('{}', 401)
    expect((await look(EBAY)).problem).toBe('ebay_login')
  })
})
