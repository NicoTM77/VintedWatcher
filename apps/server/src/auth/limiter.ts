import { isIPv6 } from 'node:net'

const WINDOW_MS = 15 * 60_000
const MAX_FAILURES_PER_ADDRESS = 10
const MAX_TRACKED_ADDRESSES = 5_000
const FREE_FAILURES = 5
const MAX_DELAY_MS = 3_000
const MAX_PARALLEL = 2
const MAX_WAITING = 20
/** More than a person ever needs, and too few for one address to fill the queue. */
const MAX_OPEN_PER_ADDRESS = 4

/** One IPv6 user controls a whole /64 network, so that network counts as one address. */
export function addressKey(ip: string) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped?.[1]) return mapped[1]
  if (!isIPv6(ip)) return ip
  const [head = '', tail] = ip.split('%')[0]?.split('::') ?? []
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length
  return [...left, ...Array<string>(Math.max(0, zeros)).fill('0'), ...right]
    .slice(0, 4)
    .map((part) => Number.parseInt(part || '0', 16).toString(16))
    .join(':')
}

/**
 * Slows down guessing. An address is refused after too many failures. The account as a whole
 * only gets slower and is never refused, so an attacker cannot lock the owner out.
 */
export class LoginLimiter {
  private failures = new Map<string, { count: number; until: number }>()
  private open = new Map<string, number>()
  private accountFailures = 0
  private running = 0
  private waiting: (() => void)[] = []
  private readonly now: () => number

  constructor(now: () => number = Date.now) {
    this.now = now
  }

  /** Seconds until this address may try again, or 0. */
  retryAfter(ip: string) {
    const entry = this.failures.get(addressKey(ip))
    if (!entry || entry.until <= this.now() || entry.count < MAX_FAILURES_PER_ADDRESS) return 0
    return Math.ceil((entry.until - this.now()) / 1000)
  }

  delayMs() {
    const extra = this.accountFailures - FREE_FAILURES
    return extra < 0 ? 0 : Math.min(MAX_DELAY_MS, 250 * 2 ** extra)
  }

  failure(ip: string) {
    const key = addressKey(ip)
    const now = this.now()
    const entry = this.failures.get(key)
    const count = entry && entry.until > now ? entry.count + 1 : 1
    this.failures.delete(key)
    this.failures.set(key, { count, until: now + WINDOW_MS })
    if (this.failures.size > MAX_TRACKED_ADDRESSES) {
      const oldest = this.failures.keys().next().value
      if (oldest !== undefined) this.failures.delete(oldest)
    }
    this.accountFailures++
  }

  success(ip: string) {
    this.failures.delete(addressKey(ip))
    this.accountFailures = 0
  }

  /** Runs one attempt. Returns null if this address already has too many unfinished ones. */
  async attempt<T>(ip: string, work: () => Promise<T>): Promise<T | null> {
    const key = addressKey(ip)
    const open = this.open.get(key) ?? 0
    if (open >= MAX_OPEN_PER_ADDRESS) return null
    this.open.set(key, open + 1)
    try {
      return await work()
    } finally {
      const left = (this.open.get(key) ?? 1) - 1
      if (left > 0) this.open.set(key, left)
      else this.open.delete(key)
    }
  }

  /** Hashing a password needs about 32 MB, so only a few run at once. Returns null when overloaded. */
  async withSlot<T>(work: () => Promise<T>): Promise<T | null> {
    if (this.running >= MAX_PARALLEL) {
      if (this.waiting.length >= MAX_WAITING) return null
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    } else {
      this.running++
    }
    try {
      return await work()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }
}
