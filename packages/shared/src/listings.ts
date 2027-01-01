import type { PurchaseSource, SupplierVatType } from './records.ts'
import { z } from './zod.ts'

export const listingRequestSchema = z.object({ text: z.string().trim().min(1, 'LINK_UNKNOWN').max(5000) })

/** Why a listing could not be read. The purchase can then still be entered by hand. */
export const listingProblems = [
  'gone',
  'refused',
  'unreachable',
  'unreadable',
  'variants',
  'ebay_not_set_up',
  'ebay_login',
] as const
export type ListingProblem = (typeof listingProblems)[number]

/** What a listing says. Everything can be missing, and the price is the one asked for, not the one paid. */
export interface Listing {
  title: string
  description: string | null
  brand: string | null
  category: string | null
  size: string | null
  color: string | null
  condition: string | null
  goodsCents: number | null
  /** The cheapest shipping option. */
  shippingCents: number | null
  feeCents: number | null
  /** First and last possible day on which it was put online. Vinted only says "2 weeks ago". */
  listed: { from: string; to: string } | null
  /** Set instead of `goodsCents` if the price is not in euros. */
  original: { currency: string; cents: number } | null
  supplierVatType: SupplierVatType
  supplierUsername: string | null
  supplierName: string | null
  supplierAddress: string | null
}

export interface ListingResult {
  source: Extract<PurchaseSource, 'vinted' | 'ebay'>
  sourceUrl: string
  externalId: string
  /** A purchase with the same item number. */
  existing: { id: string; title: string; orderedOn: string } | null
  /** Exactly one of these two is set. */
  problem: ListingProblem | null
  listing: Listing | null
  /** The main photo as a data URL. */
  photo: string | null
}
