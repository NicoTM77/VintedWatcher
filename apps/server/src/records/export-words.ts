import { german, type TableRow } from '@vw/shared'

const c = german.columns
export const germanDay = (value: string) => value.split('-').reverse().join('.')

/** The notes of the last column, in the same words as on the screen. */
export function notesOf({ item, purchase: p, sale: s }: TableRow) {
  const notes: string[] = []
  if (p) notes.push(`${c.purchase}: ${german.purchaseStatuses[p.status]}`)
  if (s) notes.push(`${c.sale}: ${german.saleStatuses[s.status]}`)
  if (item.scope === 'private') notes.push(german.scopes.private)
  if (item.noPurchase) notes.push(german.noPurchaseBadge)
  for (const gap of p?.missing ?? []) notes.push(german.missing[gap])
  if (item.scope === 'business' && !p && !item.noPurchase) notes.push(german.missing.purchase)
  if (s?.hasLabel && s.status === 'send_pending') notes.push(german.kinds.shipping_label)
  return notes
}
export const sourceOf = ({ item, purchase: p }: TableRow) =>
  p ? german.sources[p.source] : item.noPurchase && german.noPurchaseReasons[item.noPurchase]
