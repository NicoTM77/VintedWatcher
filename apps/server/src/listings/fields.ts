import { type Listing, MAX_CENTS, today } from '@vw/shared'

/** Text from a listing. It is not trusted: only text is accepted, and only as much as fits. */
export function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  // biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the purpose.
  const clean = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  return clean.slice(0, max).toWellFormed().trim() || null
}

/** Reads amounts such as 16, "17.5" or "17.50". */
export function cents(value: unknown): number | null {
  const s = typeof value === 'number' ? String(value) : value
  if (typeof s !== 'string' || !/^\d{1,9}(\.\d+)?$/.test(s)) return null
  const result = Math.round(Number(s) * 100)
  return result <= MAX_CENTS ? result : null
}

/** Purchases are recorded in euros. Other currencies are only noted, because the rate is not known here. */
export function prices(
  currency: unknown,
  goods: number | null,
  shipping: number | null,
  fee: number | null,
): Pick<Listing, 'goodsCents' | 'shippingCents' | 'feeCents' | 'original'> {
  if (currency === 'EUR') return { goodsCents: goods, shippingCents: shipping, feeCents: fee, original: null }
  const known = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) && goods !== null
  const original = known ? { currency, cents: goods } : null
  return { goodsCents: null, shippingCents: null, feeCents: null, original }
}

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const units: [RegExp, number][] = [
  [/^min/, MINUTE],
  [/^(h$|std|stunde)/, 60 * MINUTE],
  [/^tag/, DAY],
  [/^woche/, 7 * DAY],
  [/^monat/, 30.44 * DAY],
  [/^jahr/, 365.25 * DAY],
]
/** Reads a German age such as "20 h" or "2 Wochen". The exact day is often unknown. */
export function listedSince(age: unknown, now = Date.now()): Listing['listed'] {
  const [, n, word] = /^(?:vor )?(\d{1,3}|eine[mnr]?) ([a-z]+)\.?$/i.exec(String(age).trim()) ?? []
  const unit = units.find(([name]) => name.test(word?.toLowerCase() ?? ''))?.[1]
  if (!n || !unit) return null
  const count = /^\d/.test(n) ? Number(n) : 1
  const dayBefore = (ms: number) => today(new Date(now - ms))
  return { from: dayBefore((count + 1) * unit), to: dayBefore(count * unit) }
}

export type Json = Record<string, unknown>
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
export const at = (v: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (o, key) => (typeof o === 'object' && o !== null ? (o as Json)[String(key)] : undefined),
    v,
  )
