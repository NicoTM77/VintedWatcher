import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import {
  type Listing,
  type ListingResult,
  MAX_ITEMS,
  NOT_STATED,
  type PaymentMethod,
  type PurchaseDetail,
  type PurchaseRow,
  type PurchaseSource,
  type PurchaseStatus,
  parseCents,
  type Scope,
  type SupplierVatType,
  splitEqually,
  today,
} from '@vw/shared'
import { Link2, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import {
  Button,
  Card,
  Checkbox,
  Choice,
  Dialog,
  ErrorText,
  Field,
  MoneyField,
  SelectField,
  TextArea,
} from '../ui.tsx'
import {
  Badge,
  Changes,
  DialogButtons,
  ExternalLink,
  Facts,
  Files,
  muted,
  PageTitle,
  PrivateBadge,
  ScopeChoice,
  SearchField,
  StatusFilter,
  submit,
  Thumbnail,
  useForm,
  useSave,
} from './common.tsx'
import { ItemLine } from './items.tsx'
import { LinkButton } from './links.tsx'
import { countsOf, Rows } from './list.tsx'
import { LinkDialog, ListingSummary, photoFile } from './listing.tsx'
import { SelfReceiptDialog } from './self-receipt.tsx'
import { SupplierFields, supplierInput, supplierOf } from './supplier.tsx'
import { Trade, TradeCard } from './trade.tsx'

const listRoute = getRouteApi('/purchases')

export function PurchasesPage() {
  const { t } = useI18n()
  const filters = listRoute.useSearch()
  const navigate = useNavigate({ from: '/purchases' })
  const list = useInfiniteQuery(queries.purchases(filters))
  const filter = (changes: object) => navigate({ search: (old) => ({ ...old, ...changes }), replace: true })
  return (
    <div className="space-y-4">
      <PageTitle title={t.purchases}>
        <span className="flex flex-wrap gap-2">
          <LinkButton look="secondary" to="/purchases/new" search={{ link: true }}>
            <Link2 size={18} aria-hidden />
            {t.byLink}
          </LinkButton>
          <LinkButton to="/purchases/new">
            <Plus size={18} aria-hidden />
            {t.newPurchase}
          </LinkButton>
        </span>
      </PageTitle>
      <SearchField value={filters.q ?? ''} onSearch={(q) => filter({ q: q || undefined })} />
      {filters.missing && (
        <button
          type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-amber-200 px-3 text-sm font-medium text-amber-950"
          onClick={() => filter({ missing: undefined })}
        >
          {t.missing[filters.missing]}
          <X size={16} aria-label={t.remove} />
        </button>
      )}
      <StatusFilter
        options={t.purchaseStatuses}
        counts={countsOf(list.data)}
        value={filters.status}
        onChange={(status) => filter({ status })}
      />
      <Rows list={list} filtered={Object.values(filters).some(Boolean)} empty={t.noPurchases}>
        {(row) => <PurchaseLine row={row} />}
      </Rows>
    </div>
  )
}

function PurchaseLine({ row }: { row: PurchaseRow }) {
  const { t, money, day } = useI18n()
  return (
    <Link
      to="/purchases/$id"
      params={{ id: row.id }}
      className="flex items-center gap-3 p-3 hover:bg-stone-50 dark:hover:bg-stone-700"
    >
      <Thumbnail id={row.photoId} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium">{row.title}</span>
          <span className="shrink-0 tabular-nums">
            {row.totalCents === null ? '–' : money(row.totalCents)}
          </span>
        </span>
        <span className={`block truncate ${muted}`}>
          {row.itemCount > 1 && `${t.andMore(row.itemCount - 1)} · `}
          {t.sources[row.source]} · {day(row.orderedOn)}
        </span>
        <span className="flex flex-wrap gap-1">
          <Badge status={row.status === 'received' ? 'completed' : row.status}>
            {t.purchaseStatuses[row.status]}
          </Badge>
          {!row.hasBusiness && <PrivateBadge scope="private" />}
          {row.missing.map((m) => (
            <Badge key={m} status="missing">
              {t.missing[m]}
            </Badge>
          ))}
        </span>
        <Trade bought={row.soldBoughtCents} sold={row.soldCents} />
      </span>
    </Link>
  )
}

/** What the sold items cost, including shipping and fees. */
const soldCost = (p: PurchaseDetail) => {
  const costs = p.items.filter((i) => i.soldCents !== null).map((i) => i.costCents)
  return costs.includes(null) ? null : costs.reduce<number>((sum, cents) => sum + (cents ?? 0), 0)
}

const detailRoute = getRouteApi('/purchases/$id')

export function PurchasePage() {
  const { t, money, day } = useI18n()
  const { id } = detailRoute.useParams()
  const { photo } = detailRoute.useSearch()
  const { data: p } = useSuspenseQuery(queries.purchase(id))
  const [dialog, setDialog] = useState<'received' | 'other' | 'receipt' | null>(null)
  const onItsWay = p.status === 'ordered' || p.status === 'shipped'
  const hasFees = p.totalCents !== p.goodsCents
  return (
    <div className="space-y-4">
      <PageTitle title={p.itemCount > 1 ? `${p.title} ${t.andMore(p.itemCount - 1)}` : p.title}>
        <LinkButton look="secondary" to="/purchases/$id/edit" params={{ id }}>
          {t.edit}
        </LinkButton>
      </PageTitle>
      {photo === 'missing' && <ErrorText error="PHOTO_NOT_SAVED" />}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex flex-wrap gap-1">
            <Badge status={p.status === 'received' ? 'completed' : p.status}>
              {t.purchaseStatuses[p.status]}
            </Badge>
            {p.missing.map((m) => (
              <Badge key={m} status="missing">
                {t.missing[m]}
              </Badge>
            ))}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button look="secondary" onClick={() => setDialog('other')}>
              {t.otherStatus}
            </Button>
            {onItsWay && <Button onClick={() => setDialog('received')}>{t.purchaseStatuses.received}</Button>}
          </span>
        </div>
      </Card>

      {p.soldCount > 0 && (
        <TradeCard
          bought={p.soldBoughtCents}
          sold={p.soldCents}
          cost={soldCost(p)}
          note={p.itemCount > 1 && t.someSold(p.soldCount, p.itemCount)}
        />
      )}
      <Card title={t.items}>
        <ul className="divide-y divide-stone-200 dark:divide-stone-700">
          {p.items.map((item) => (
            <li key={item.id}>
              <Link to="/items/$id" params={{ id: item.id }} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <ItemLine item={item} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      <Card title={t.details}>
        <Facts
          entries={[
            [t.total, p.totalCents === null ? t.unknown : money(p.totalCents)],
            [t.goods, hasFees && p.goodsCents !== null ? money(p.goodsCents) : null],
            [t.shipping, p.shippingCents > 0 ? money(p.shippingCents) : null],
            [t.fee, p.feeCents > 0 ? money(p.feeCents) : null],
            [t.sellerShipping, p.sellerShippingCents > 0 ? money(p.sellerShippingCents) : null],
            [t.otherCosts, p.otherCents > 0 ? money(p.otherCents) : null],
            [t.inputVat, p.inputVatCents === null ? null : money(p.inputVatCents)],
            [
              t.foreignAmount,
              p.originalAmountCents === null
                ? null
                : `${(p.originalAmountCents / 100).toFixed(2)} ${p.originalCurrency ?? ''}`,
            ],
            [t.refund, p.refundCents === null ? null : `${money(p.refundCents)}, ${day(p.refundOn ?? '')}`],
            [t.paymentMethod, p.paymentMethod && t.paymentMethods[p.paymentMethod]],
            [t.source, t.sources[p.source]],
            [t.place, p.place],
            [t.orderedOn, day(p.orderedOn)],
            [t.receivedOn, p.receivedOn && day(p.receivedOn)],
            [t.endedOn, p.endedOn && day(p.endedOn)],
            [t.supplier, [p.supplierName, p.supplierAddress].filter(Boolean).join('\n')],
            [t.username, p.supplierUsername],
            [t.supplierVatType, t.vatTypes[p.supplierVatType]],
            [t.link, p.sourceUrl && <ExternalLink key="link" url={p.sourceUrl} />],
            [t.externalId, p.externalId],
            [t.notes, p.notes],
          ]}
        />
      </Card>
      <Files
        owner="purchase"
        id={id}
        files={p.attachments}
        kinds={['receipt', 'invoice', 'self_issued_receipt', 'listing_photo', 'other']}
        onSelfReceipt={() => setDialog('receipt')}
      />
      <Changes id={id} />
      {dialog === 'receipt' && <SelfReceiptDialog purchase={p} onClose={() => setDialog(null)} />}
      {(dialog === 'received' || dialog === 'other') && (
        <StatusDialog
          purchase={p}
          {...(dialog === 'received' ? { target: dialog } : {})}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

/** Without a target the status can be chosen. When the goods arrive, it asks for the seller. */
function StatusDialog({
  purchase: p,
  target,
  onClose,
}: {
  purchase: PurchaseDetail
  target?: PurchaseStatus
  onClose: () => void
}) {
  const { t, moneyInput } = useI18n()
  const form = useForm({
    status: (target ?? p.status) as string,
    date: p.receivedOn ?? today(),
    refund: moneyInput(p.refundCents),
    ...supplierOf(p),
  })
  const status = form.values.status as PurchaseStatus
  const ended = status === 'cancelled' || status === 'returned'
  const saving = useSave(
    () =>
      api.setPurchaseStatus(p.id, {
        status,
        date: form.values.date,
        ...(ended ? { refundCents: parseCents(form.values.refund) } : {}),
        ...(status === 'received' ? { supplier: supplierInput(form.values) } : {}),
        version: p.version,
      }),
    onClose,
  )
  return (
    <Dialog title={target ? t.purchaseStatuses[target] : t.otherStatus} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        {!target && (
          <SelectField
            label={t.status}
            options={t.purchaseStatuses}
            {...form.bind('status')}
            onChange={(e) =>
              form.set({
                status: e.target.value,
                date: (e.target.value === 'received' && p.receivedOn) || today(),
              })
            }
          />
        )}
        {(ended || status === 'received') && (
          <Field label={t.date} type="date" max={today()} {...form.bind('date')} />
        )}
        {ended && <MoneyField label={t.purchaseRefund} {...form.bind('refund')} />}
        {status === 'received' && (
          <fieldset className="space-y-4">
            <legend className="text-base font-semibold">{t.supplier}</legend>
            <p className={muted}>{t.arrivedText}</p>
            <SupplierFields form={form} />
          </fieldset>
        )}
        <ErrorText error={saving.error} />
        <DialogButtons label={t.save} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}

interface ItemEntry {
  key: number
  id?: string
  title: string
  scope: Scope
  cost: string
  /** From the listing. Saved with the item and edited there. */
  details?: ItemDetails
}
type ItemDetails = Pick<Listing, 'description' | 'brand' | 'category' | 'size' | 'color' | 'condition'>
let lastKey = 0
const newEntry = (scope: Scope = 'business'): ItemEntry => ({ key: ++lastKey, title: '', scope, cost: '' })

/** With a link, the form appears only after the listing was read, so that nothing entered is replaced. */
export function NewPurchasePage() {
  const { t } = useI18n()
  const { link } = getRouteApi('/purchases/new').useSearch()
  const navigate = useNavigate()
  const [found, setFound] = useState<ListingResult | null>(null)
  if (link && !found)
    return (
      <LinkDialog
        title={t.byLinkTitle}
        onDone={setFound}
        onClose={() => navigate({ to: '/purchases', replace: true })}
      />
    )
  return <PurchaseForm {...(link && found ? { found } : {})} />
}
const entryOf = (listing: Listing): ItemEntry => {
  const { title, description, brand, category, size, color, condition } = listing
  return { ...newEntry(), title, details: { description, brand, category, size, color, condition } }
}
export function EditPurchasePage() {
  const { id } = getRouteApi('/purchases/$id/edit').useParams()
  const { data } = useSuspenseQuery(queries.purchase(id))
  return <PurchaseForm purchase={data} />
}

const equalSplit = (p: PurchaseDetail) => {
  if (p.totalCents === null) return true
  const equal = splitEqually(p.totalCents, p.items.length)
  return p.items.every((item, i) => item.costCents === equal[i])
}

function PurchaseForm({ purchase: p, found }: { purchase?: PurchaseDetail; found?: ListingResult }) {
  const { t, money, moneyInput } = useI18n()
  const navigate = useNavigate()
  const fee = (cents: number | undefined) => (cents ? moneyInput(cents) : '')
  const listing = found?.listing
  const form = useForm({
    source: (p?.source ?? found?.source ?? 'vinted') as string,
    status: 'ordered' as string,
    orderedOn: p?.orderedOn ?? today(),
    receivedOn: p?.receivedOn ?? today(),
    goods: moneyInput(p?.goodsCents ?? listing?.goodsCents ?? null),
    shipping: fee(p?.shippingCents ?? listing?.shippingCents ?? 0),
    fee: fee(p?.feeCents ?? listing?.feeCents ?? 0),
    sellerShipping: fee(p?.sellerShippingCents),
    otherCosts: fee(p?.otherCents),
    inputVat: moneyInput(p?.inputVatCents ?? null),
    place: p?.place ?? '',
    paymentMethod: (p?.paymentMethod ?? '') as string,
    supplierVatType: (p?.supplierVatType ?? listing?.supplierVatType ?? 'unknown') as string,
    supplierName: p?.supplierName ?? listing?.supplierName ?? '',
    supplierAddress: p?.supplierAddress ?? listing?.supplierAddress ?? '',
    supplierUsername: p?.supplierUsername ?? listing?.supplierUsername ?? '',
    sourceUrl: p?.sourceUrl ?? found?.sourceUrl ?? '',
    externalId: p?.externalId ?? found?.externalId ?? '',
    originalCurrency: p?.originalCurrency ?? listing?.original?.currency ?? '',
    originalAmount: moneyInput(p?.originalAmountCents ?? listing?.original?.cents ?? null),
    refund: moneyInput(p?.refundCents ?? null),
    refundOn: p?.refundOn ?? '',
    notes: p?.notes ?? '',
  })
  const v = form.values
  const [items, setItems] = useState<ItemEntry[]>(
    () =>
      p?.items.map((i) => ({
        key: ++lastKey,
        id: i.id,
        title: i.title,
        scope: i.scope,
        cost: moneyInput(i.costCents),
      })) ?? [listing ? entryOf(listing) : newEntry()],
  )
  const [bundle, setBundle] = useState(items.length > 1)
  const [offer, setOffer] = useState(false)
  const [ownSplit, setOwnSplit] = useState(p ? !equalSplit(p) : false)
  const change = (key: number, changes: Partial<ItemEntry>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...changes } : i)))

  const goods = parseCents(v.goods)
  const extra = [v.shipping, v.fee, v.sellerShipping, v.otherCosts].reduce(
    (sum, text) => sum + (parseCents(text) ?? 0),
    0,
  )
  const total = goods === null ? null : goods + extra
  const received = p ? p.receivedOn !== null : v.status === 'received'

  const saving = useSave(
    async () => {
      const fields = {
        source: v.source as PurchaseSource,
        orderedOn: v.orderedOn,
        receivedOn: received ? v.receivedOn : null,
        goodsCents: goods,
        shippingCents: parseCents(v.shipping) ?? 0,
        feeCents: parseCents(v.fee) ?? 0,
        sellerShippingCents: parseCents(v.sellerShipping) ?? 0,
        otherCents: parseCents(v.otherCosts) ?? 0,
        inputVatCents: parseCents(v.inputVat),
        place: v.place,
        paymentMethod: (v.paymentMethod || null) as PaymentMethod | null,
        supplierVatType: v.supplierVatType as SupplierVatType,
        supplierName: v.supplierName,
        supplierAddress: v.supplierAddress,
        supplierUsername: v.supplierUsername,
        sourceUrl: v.sourceUrl.trim(),
        externalId: v.externalId,
        originalCurrency: v.originalCurrency.trim().toUpperCase() || null,
        originalAmountCents: parseCents(v.originalAmount),
        refundCents: parseCents(v.refund),
        refundOn: v.refundOn || null,
        notes: v.notes,
        items: items.map(({ id, title, scope, cost, details }) => ({
          ...details,
          ...(id ? { id } : {}),
          title,
          scope,
          costCents: bundle && ownSplit ? parseCents(cost) : null,
        })),
      }
      if (p) {
        await api.updatePurchase(p.id, { ...fields, version: p.version })
        return { id: p.id }
      }
      const status = v.status as 'ordered' | 'shipped' | 'received'
      const { id, itemIds } = await api.createPurchase({ ...fields, status, offer })
      const photo = found && photoFile(found)
      if (!photo) return { id }
      // The purchase is saved already. Without the photo it only needs a notice.
      const [itemId, ...others] = itemIds
      const saved = await (itemId && others.length === 0
        ? api.upload('item', itemId, 'listing_photo', photo)
        : api.upload('purchase', id, 'listing_photo', photo)
      ).catch(() => null)
      return { id, photo: saved ? undefined : ('missing' as const) }
    },
    ({ id, photo }: { id: string; photo?: 'missing' | undefined }) =>
      navigate({ to: '/purchases/$id', params: { id }, search: photo ? { photo } : {}, replace: true }),
  )

  const first = items[0]
  return (
    <form className="mx-auto max-w-2xl space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
      <PageTitle title={p ? t.edit : t.newPurchase} />
      {found && <ListingSummary result={found} />}
      <Card>
        <div className="space-y-4">
          {!bundle && first && (
            <>
              <Field
                label={t.title}
                maxLength={200}
                autoComplete="off"
                value={first.title}
                onChange={(e) => change(first.key, { title: e.target.value })}
              />
              {!first.id && (
                <ScopeChoice value={first.scope} onChange={(scope) => change(first.key, { scope })} />
              )}
            </>
          )}
          {items.length === 1 && (
            <Checkbox label={t.bundle} checked={bundle} onChange={(e) => setBundle(e.target.checked)} />
          )}
          {bundle && (
            <>
              <ul className="space-y-3">
                {items.map((entry, i) => (
                  <li key={entry.key} className="space-y-3 rounded-lg bg-stone-100 p-3 dark:bg-stone-900">
                    <div className="flex items-end gap-2">
                      <div className="grow">
                        <Field
                          label={`${t.title} ${i + 1}`}
                          maxLength={200}
                          autoComplete="off"
                          value={entry.title}
                          onChange={(e) => change(entry.key, { title: e.target.value })}
                        />
                      </div>
                      {items.length > 1 && (
                        <Button
                          look="secondary"
                          aria-label={`${t.removeItem} ${i + 1}`}
                          onClick={() => setItems((list) => list.filter((x) => x.key !== entry.key))}
                        >
                          <X size={18} aria-hidden />
                        </Button>
                      )}
                    </div>
                    {!entry.id && (
                      <ScopeChoice value={entry.scope} onChange={(scope) => change(entry.key, { scope })} />
                    )}
                    {ownSplit && (
                      <MoneyField
                        label={t.share}
                        required
                        value={entry.cost}
                        onChange={(e) => change(entry.key, { cost: e.target.value })}
                      />
                    )}
                  </li>
                ))}
              </ul>
              <Button
                look="secondary"
                disabled={items.length >= MAX_ITEMS}
                onClick={() => setItems((list) => [...list, newEntry(list.at(-1)?.scope)])}
              >
                <Plus size={18} aria-hidden />
                {t.addItem}
              </Button>
              <Checkbox
                label={t.splitOwn}
                hint={t.splitHint}
                checked={ownSplit}
                onChange={(e) => setOwnSplit(e.target.checked)}
              />
            </>
          )}
          {!p && (
            <Checkbox
              label={t.offerNow}
              hint={t.offerNowHint}
              checked={offer}
              onChange={(e) => setOffer(e.target.checked)}
            />
          )}
        </div>
      </Card>

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.source}
            options={t.sources}
            {...form.bind('source')}
            onChange={(e) =>
              form.set({
                source: e.target.value,
                // At a flea market nobody gives a name, so that is recorded right away.
                ...(e.target.value === 'local'
                  ? {
                      status: 'received',
                      supplierName: v.supplierName || NOT_STATED,
                      supplierAddress: v.supplierAddress || NOT_STATED,
                    }
                  : {
                      supplierName: v.supplierName === NOT_STATED ? '' : v.supplierName,
                      supplierAddress: v.supplierAddress === NOT_STATED ? '' : v.supplierAddress,
                    }),
              })
            }
          />
          <Field
            label={t.orderedOn}
            type="date"
            max={today()}
            {...form.bind('orderedOn')}
            onChange={(e) =>
              form.set({
                orderedOn: e.target.value,
                // Things bought on the spot are received on the same day.
                ...(v.source === 'local' ? { receivedOn: e.target.value } : {}),
              })
            }
          />
          {!p && (
            <div className="sm:col-span-2">
              <Choice
                label={t.status}
                options={{
                  ordered: t.purchaseStatuses.ordered,
                  shipped: t.purchaseStatuses.shipped,
                  received: t.purchaseStatuses.received,
                }}
                value={v.status as 'ordered' | 'shipped' | 'received'}
                onChange={(status) => form.set({ status })}
              />
            </div>
          )}
          {(v.source === 'local' || v.place) && (
            <Field label={t.place} required={false} maxLength={200} {...form.bind('place')} />
          )}
          {received && <Field label={t.receivedOn} type="date" max={today()} {...form.bind('receivedOn')} />}
        </div>
      </Card>

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <MoneyField label={t.goods} hint={t.goodsHint} {...form.bind('goods')} />
          </div>
          <MoneyField label={t.shipping} hint={t.shippingHint} {...form.bind('shipping')} />
          <MoneyField label={t.fee} {...form.bind('fee')} />
          <MoneyField label={t.sellerShipping} hint={t.sellerShippingHint} {...form.bind('sellerShipping')} />
          <MoneyField label={t.otherCosts} hint={t.otherCostsHint} {...form.bind('otherCosts')} />
          <div className="sm:col-span-2">
            <SelectField
              label={t.paymentMethod}
              options={{ '': t.none, ...t.paymentMethods }}
              {...form.bind('paymentMethod')}
            />
          </div>
        </div>
        <p className="mt-4 flex justify-between font-semibold">
          {t.total}
          <output className="tabular-nums">{total === null ? '–' : money(total)}</output>
        </p>
      </Card>

      <Card title={t.supplier}>
        <div className="grid gap-4 sm:grid-cols-2">
          <p className={`sm:col-span-2 ${muted}`}>{t.supplierHint}</p>
          <SupplierFields form={form} />
        </div>
      </Card>

      <details
        open={Boolean(listing?.original)}
        className="rounded-xl border border-stone-200 bg-white p-4 sm:px-5 dark:border-stone-700 dark:bg-stone-800"
      >
        <summary className="cursor-pointer text-lg font-semibold">{t.moreDetails}</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t.link} type="url" required={false} autoComplete="off" {...form.bind('sourceUrl')} />
          <Field label={t.externalId} required={false} autoComplete="off" {...form.bind('externalId')} />
          <Field
            label={t.currency}
            hint={t.currencyHint}
            required={false}
            maxLength={3}
            autoComplete="off"
            {...form.bind('originalCurrency')}
          />
          <MoneyField label={t.foreignAmount} {...form.bind('originalAmount')} />
          <div className="sm:col-span-2">
            <MoneyField label={t.inputVat} hint={t.inputVatHint} {...form.bind('inputVat')} />
          </div>
          {p && (
            <>
              <MoneyField label={t.purchaseRefund} {...form.bind('refund')} />
              <Field
                label={t.refundOn}
                type="date"
                max={today()}
                required={false}
                {...form.bind('refundOn')}
              />
            </>
          )}
          <div className="sm:col-span-2">
            <TextArea label={t.notes} {...form.bind('notes')} />
          </div>
        </div>
      </details>
      <ErrorText error={saving.error} />
      <Button type="submit" className="w-full" disabled={saving.isPending}>
        {saving.isPending ? t.saving : t.save}
      </Button>
    </form>
  )
}
