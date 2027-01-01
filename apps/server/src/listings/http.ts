import { lookup as resolve } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { createGunzip } from 'node:zlib'
import type { ListingProblem } from '@vw/shared'

/** The listing cannot be read for a known reason. */
export class ListingError extends Error {
  readonly problem: ListingProblem
  constructor(problem: ListingProblem, detail: string) {
    super(detail)
    this.problem = problem
  }
}

export interface HttpRequest {
  url: URL
  /** Checked for the address itself and for every redirect. */
  allowed: (url: URL) => boolean
  maxBytes: number
  headers?: Record<string, string>
  /** Sent as a form. */
  form?: Record<string, string>
}
export interface HttpResponse {
  status: number
  url: URL
  type: string
  body: Buffer
}
export type Http = (req: HttpRequest) => Promise<HttpResponse>

const TIMEOUT = 10_000
const MAX_REDIRECTS = 3

// Two lists, because an IPv4 address would also be looked up among the IPv6 ones.
const notPublic = { 4: new BlockList(), 6: new BlockList() }
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  notPublic[4].addSubnet(net, bits, 'ipv4')
// Only 2000::/3 is public. The addresses in it that wrap an IPv4 address are refused as well.
notPublic[6].addSubnet('::', 3, 'ipv6')
notPublic[6].addSubnet('4000::', 2, 'ipv6')
notPublic[6].addSubnet('8000::', 1, 'ipv6')
notPublic[6].addSubnet('2001::', 32, 'ipv6')
notPublic[6].addSubnet('2002::', 16, 'ipv6')

export function isPublicAddress(ip: string) {
  const version = isIP(ip)
  if (version === 4) return !notPublic[4].check(ip, 'ipv4')
  return version === 6 && !notPublic[6].check(ip, 'ipv6')
}

/** Connects only to public addresses. The check is part of the connection, so the answer cannot change after it. */
const publicLookup: LookupFunction = (host, options, done) => {
  resolve(host, { ...options, all: true }, (error, addresses) => {
    if (error) return done(error, '', 0)
    const first = addresses[0]
    if (!first || !addresses.every((a) => isPublicAddress(a.address)))
      return done(new Error(`${host} is not a public address`), '', 0)
    if (options.all) return done(null, addresses)
    done(null, first.address, first.family)
  })
}

export const isPlainHttps = (url: URL) =>
  url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === ''

function once(req: HttpRequest, url: URL, signal: AbortSignal) {
  const payload = req.form && new URLSearchParams(req.form).toString()
  return new Promise<HttpResponse & { location: string | undefined }>((done, fail) => {
    const out = request(
      url,
      {
        method: payload === undefined ? 'GET' : 'POST',
        lookup: publicLookup,
        signal,
        headers: {
          'user-agent': 'Mozilla/5.0 (compatible; VintedWatcher)',
          'accept-encoding': 'gzip',
          ...(payload === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
          ...req.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        const body = res.headers['content-encoding'] === 'gzip' ? res.pipe(createGunzip()) : res
        // Counted after unpacking, so that a small answer cannot grow without limit.
        body.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > req.maxBytes) out.destroy(new Error('the answer is too large'))
          else chunks.push(chunk)
        })
        body.on('error', fail)
        res.on('error', fail)
        body.on('end', () =>
          done({
            status: res.statusCode ?? 0,
            url,
            type: res.headers['content-type'] ?? '',
            body: Buffer.concat(chunks),
            location: res.headers.location,
          }),
        )
      },
    )
    out.on('error', fail)
    out.end(payload)
  })
}

export const http: Http = async (req) => {
  const signal = AbortSignal.timeout(TIMEOUT)
  let url = req.url
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isPlainHttps(url) || !req.allowed(url)) throw new Error(`${url.host} is not allowed`)
      const { location, ...res } = await once(req, url, signal)
      if (res.status < 300 || res.status > 399 || !location) return res
      // Login data must never follow a redirect.
      if (req.form || req.headers?.authorization) throw new Error('unexpected redirect')
      url = new URL(location, url)
    }
    throw new Error('too many redirects')
  } catch (error) {
    throw new ListingError('unreachable', error instanceof Error ? error.message : String(error))
  }
}
