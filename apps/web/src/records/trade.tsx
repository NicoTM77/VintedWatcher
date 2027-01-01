import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ItemRow, NoPurchase } from '@vw/shared'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, Dialog, ErrorText, SelectField } from '../ui.tsx'
import { Badge, DialogButtons, muted, SearchField, submit, useSave } from './common.tsx'
import { ItemLine } from './items.tsx'

interface Amounts {
  bought: number | null
  sold: number | null
}

/** Buying price, selling price and the difference in one line, for lists. */
export function Trade({ bought, sold }: Amounts) {
  const { t, money } = useI18n()
  if (sold === null) return null
  return (
    <span className="flex flex-wrap gap-x-3 text-sm tabular-nums">
      <span>
        {t.bought} {bought === null ? '–' : money(bought)}
      </span>
      <span>
        {t.soldFor} {money(sold)}
      </span>
      {bought !== null && (
        <span className="font-semibold">
          {t.difference} {money(sold - bought)}
        </span>
      )}
    </span>
  )
}

/** The same for a single record, with the result after shipping and fees. */
export function TradeCard({
  bought,
  sold,
  cost,
  note,
}: Amounts & { cost: number | null; note?: string | null | false }) {
  const { t, money } = useI18n()
  const amount = (cents: number | null) => (cents === null ? '–' : money(cents))
  const both = bought !== null && sold !== null
  return (
    <Card title={t.trade}>
      <dl className="grid grid-cols-3 gap-3">
        {(
          [
            [t.boughtPrice, amount(bought)],
            [t.soldPrice, amount(sold)],
            [t.difference, both ? money(sold - bought) : '–'],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col justify-between">
            <dt className={muted}>{label}</dt>
            <dd className="text-lg font-semibold tabular-nums sm:text-2xl">{value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className={`mt-3 ${muted}`}>{note}</p>}
      {both && cost !== null && cost !== bought && (
        <p className={`mt-3 ${muted}`}>{t.afterFees(money(cost), money(sold - cost))}</p>
      )}
    </Card>
  )
}

/** Marks items that wait for something: an offer, or the purchase they belong to. */
export function OriginBadges({ item }: { item: ItemRow }) {
  const { t } = useI18n()
  return (
    <>
      {item.saleStatus === 'draft' && <Badge status="draft">{t.saleStatuses.draft}</Badge>}
      {item.noPurchase && <Badge status="private">{t.noPurchaseBadge}</Badge>}
      {isUnlinked(item) && <Badge status="missing">{t.missing.purchase}</Badge>}
    </>
  )
}
const isUnlinked = (item: ItemRow) => item.scope === 'business' && !item.purchaseId && !item.noPurchase

/** Shows where an item without a purchase comes from, and lets that be changed. */
export function Origin({ item, onLinked }: { item: ItemRow; onLinked?: (id: string) => Promise<unknown> }) {
  const { t } = useI18n()
  const [dialog, setDialog] = useState<'link' | 'none' | null>(null)
  if (item.purchaseId) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.noPurchase && (
        <p className="w-full text-sm">
          {t.noPurchase}: {t.noPurchaseReasons[item.noPurchase]}
        </p>
      )}
      <Button look="secondary" onClick={() => setDialog('link')}>
        {t.linkPurchase}
      </Button>
      {(item.scope === 'business' || item.noPurchase) && (
        <Button look="secondary" onClick={() => setDialog('none')}>
          {item.noPurchase ? t.changeScope : t.noPurchase}
        </Button>
      )}
      {dialog === 'link' && (
        <LinkDialog item={item} onClose={() => setDialog(null)} {...(onLinked ? { onLinked } : {})} />
      )}
      {dialog === 'none' && <NoPurchaseDialog item={item} onClose={() => setDialog(null)} />}
    </div>
  )
}

/** Connects a bought item with one that was only named in a sale, starting from either of them. */
export function LinkDialog({
  item,
  onClose,
  onLinked,
}: {
  item: ItemRow
  onClose: () => void
  onLinked?: (id: string) => Promise<unknown>
}) {
  const { t } = useI18n()
  const fromPurchase = item.purchaseId !== null
  const [q, setQ] = useState('')
  const list = useQuery(queries.linkable(q, item.scope, fromPurchase))
  const [other, setOther] = useState<ItemRow | null>(null)
  const saving = useSave(async () => {
    if (!other) return
    const [named, bought] = fromPurchase ? [other, item] : [item, other]
    await api.linkItem(named.id, bought.id)
    await onLinked?.(bought.id)
  }, onClose)
  const replaced = (fromPurchase ? item : other)?.saleStatus === 'draft'
  return (
    <Dialog title={fromPurchase ? t.linkSale : t.linkPurchase} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        {other ? (
          <>
            <ItemLine item={other} />
            <p>{t.linkText}</p>
            {replaced && <p className={muted}>{t.linkDraft}</p>}
          </>
        ) : (
          <>
            <SearchField value={q} onSearch={setQ} />
            {list.data?.rows.length === 0 && (
              <p className={muted}>{fromPurchase ? t.noUnlinked : t.noLinkable}</p>
            )}
            <ul className="max-h-80 divide-y divide-stone-200 overflow-y-auto dark:divide-stone-700">
              {list.data?.rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="w-full rounded-lg p-2 text-left hover:bg-stone-100 dark:hover:bg-stone-700"
                    onClick={() => setOther(row)}
                  >
                    <ItemLine item={row} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <ErrorText error={saving.error ?? list.error} />
        {other ? (
          <DialogButtons label={t.linkNow} pending={saving.isPending} onClose={onClose} />
        ) : (
          <div className="flex justify-end">
            <Button look="secondary" onClick={onClose}>
              {t.cancel}
            </Button>
          </div>
        )}
      </form>
    </Dialog>
  )
}

function NoPurchaseDialog({ item, onClose }: { item: ItemRow; onClose: () => void }) {
  const { t } = useI18n()
  const [reason, setReason] = useState<string>(item.noPurchase ?? 'own')
  const saving = useSave(
    () =>
      api.setNoPurchase(item.id, {
        noPurchase: (reason || null) as NoPurchase | null,
        version: item.version,
      }),
    onClose,
  )
  return (
    <Dialog title={t.noPurchase} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        <p>{t.noPurchaseText}</p>
        <SelectField
          label={t.origin}
          options={{ ...t.noPurchaseReasons, ...(item.noPurchase ? { '': t.linkLater } : {}) }}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <ErrorText error={saving.error} />
        <DialogButtons label={t.save} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}

/** Link to the sale that an item is part of. */
export function SaleLink({ id }: { id: string }) {
  const { t } = useI18n()
  return (
    <Link to="/sales/$id" params={{ id }} className="underline underline-offset-4">
      {t.open}
    </Link>
  )
}
