import { releasingStatuses, type SaleStatus, saleSteps } from '@vw/shared'
import type { sale } from '../db/schema.ts'
import { Problem } from '../problem.ts'

type Sale = typeof sale.$inferSelect
export type SaleState = Pick<
  Sale,
  | 'status'
  | 'offeredOn'
  | 'soldOn'
  | 'sentOn'
  | 'receivedOn'
  | 'completedOn'
  | 'endedOn'
  | 'askingCents'
  | 'priceCents'
  | 'shippingChargedCents'
  | 'creditedCents'
  | 'refundCents'
  | 'refundOn'
  | 'compensationCents'
>

const stepDates = [null, 'offeredOn', 'soldOn', 'sentOn', 'receivedOn', 'completedOn'] as const
const stepOf = (status: SaleStatus) => (saleSteps as readonly SaleStatus[]).indexOf(status)

export const isActive = (status: SaleStatus) => !releasingStatuses.includes(status)

/** The field that holds the date of a status. A draft has none. */
export const dateField = (status: SaleStatus) =>
  stepOf(status) < 0 ? 'endedOn' : (stepDates[stepOf(status)] ?? null)

/**
 * Brings a sale into a state that fits its status: clears what belongs to later steps and
 * checks that everything the status needs is there.
 */
export function settle<T extends SaleState>(input: T): T {
  const s = { ...input }
  const step = stepOf(s.status)
  if (step >= 0) {
    for (const field of stepDates.slice(step + 1)) if (field) s[field] = null
    s.endedOn = null
  } else {
    s.completedOn = null
  }
  if (s.status !== 'completed') s.creditedCents = null
  if (s.status !== 'lost') s.compensationCents = null

  const field = dateField(s.status)
  const neverSold = s.status === 'draft' || s.status === 'offered' || s.status === 'withdrawn'
  if (neverSold) {
    s.soldOn = s.sentOn = s.receivedOn = null
    s.priceCents = s.refundCents = s.refundOn = null
  } else {
    // A sale that is recorded afterwards may skip steps, but the day of the sale is always needed.
    s.soldOn ??= field && s[field]
    if (s.priceCents === null) throw new Problem(400, 'PRICE_MISSING')
    if (s.soldOn === null) throw new Problem(400, 'DATE_MISSING')
  }
  if (field && s[field] === null) throw new Problem(400, 'DATE_MISSING')
  if (s.status === 'completed' && s.creditedCents === null) throw new Problem(400, 'CREDIT_MISSING')

  if (!s.refundCents) {
    s.refundCents = s.refundOn = null
  } else {
    s.refundOn ??= s.endedOn
    if (s.refundOn === null) throw new Problem(400, 'REFUND_DATE_MISSING')
    if (s.refundCents > (s.priceCents ?? 0) + s.shippingChargedCents)
      throw new Problem(400, 'REFUND_TOO_HIGH')
  }

  const dates = [...stepDates.map((f) => f && s[f]), s.endedOn].filter((d) => d !== null)
  if (dates.some((d, i) => i > 0 && d < (dates[i - 1] as string))) throw new Problem(400, 'DATE_ORDER')
  return s
}
