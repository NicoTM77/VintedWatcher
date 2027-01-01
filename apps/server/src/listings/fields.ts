import { type Listing, MAX_CENTS } from '@vw/shared'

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

export type Json = Record<string, unknown>
export const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
export const at = (v: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (o, key) => (typeof o === 'object' && o !== null ? (o as Json)[String(key)] : undefined),
    v,
  )
