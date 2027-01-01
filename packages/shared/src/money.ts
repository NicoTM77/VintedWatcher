export const MAX_CENTS = 99_999_999

/**
 * Splits an amount in proportion to weights. Each share is the difference of two rounded running
 * totals, so the shares add up exactly. The database view `item_trade` uses the same rule.
 */
export function splitByWeight(amount: number, weights: number[]): number[] {
  const all = weights.reduce((sum, w) => sum + w, 0)
  if (all === 0) return weights.map((_, i) => (i === 0 ? amount : 0))
  let running = 0
  let given = 0
  return weights.map((weight) => {
    running += weight
    const until = Math.round((amount * running) / all)
    const share = until - given
    given = until
    return share
  })
}

/** Reads amounts as people type them: "12", "12,5", "1.234,50" or "12.50". Returns null if unclear. */
export function parseCents(text: string): number | null {
  const value = text.replace(/[\s€]/g, '')
  const match =
    /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value) ??
    /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(value) ??
    /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(value)
  if (!match?.[1]) return null
  const cents = Number(match[1].replace(/[.,]/g, '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return cents <= MAX_CENTS ? cents : null
}

/** Splits an amount equally. Remaining cents go to the first part. */
export function splitEqually(total: number, parts: number): number[] {
  const share = Math.floor(total / parts)
  return Array.from({ length: parts }, (_, i) => (i === 0 ? total - share * (parts - 1) : share))
}

/**
 * Shares of a total. Without any given shares the total is split equally.
 * Returns null if given shares do not add up to the total.
 */
export function allocate(total: number | null, shares: (number | null)[]): (number | null)[] | null {
  if (shares.every((s) => s === null)) return total === null ? shares : splitEqually(total, shares.length)
  const sum = shares.reduce<number>((a, b) => a + (b ?? 0), 0)
  return shares.includes(null) || sum !== total ? null : shares
}
