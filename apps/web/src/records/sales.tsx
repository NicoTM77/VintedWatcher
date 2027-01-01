import { useInfiniteQuery, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import {
  type AttachmentKind,
  allocate,
  type Carrier,
  type ItemRow,
  type ListingResult,
  type NoPurchase,
  nextSaleStatus,
  noPurchaseReasons,
  parseCents,
  releasingStatuses,
  type SaleCreate,
  type SaleDetail,
  type SaleRow,
  type SaleStatus,
  type SaleVatType,
  type Scope,
  saleSteps,
  splitEqually,
  today,
} from '@vw/shared'
import { Link2, Plus, Tag, X } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import {
  Button,
  Card,
  Checkbox,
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
  ScopeField,
  SearchField,
  StatusFilter,
  submit,
  Thumbnail,
  useForm,
  useSave,
} from './common.tsx'
import { ItemLine, ScopeFilter } from './items.tsx'
import { LinkButton } from './links.tsx'
import { countsOf, Rows } from './list.tsx'
import { LinkDialog, photoFile, SaleListingSummary, saleFromListing } from './listing.tsx'
import { Origin, Trade, TradeCard } from './trade.tsx'

type BulkStatus = 'offered' | 'sent' | 'received' | 'completed'
const advance = (status: BulkStatus, sales: { id: string; version: number }[]) =>
  api.advanceSales({ status, date: today(), sales: sales.map(({ id, version }) => ({ id, version })) })

export function SalesPage() {
  const { t } = useI18n()
  const filters = getRouteApi('/sales').useSearch()
  const navigate = useNavigate({ from: '/sales' })
  const list = useInfiniteQuery(queries.sales(filters))
  const filter = (changes: object) => navigate({ search: (old) => ({ ...old, ...changes }), replace: true })
  const [selection, setSelection] = useState<string[] | null>(null)
  const [selling, setSelling] = useState<{ sale: SaleRow; target: SaleStatus } | null>(null)
  const move = useSave(
    ({ status, sales }: { status: BulkStatus; sales: SaleRow[] }) => advance(status, sales),
    () => setSelection(null),
  )

  const rows = list.data?.pages.flatMap((page) => page.rows) ?? []
  const chosen = rows.filter((row) => selection?.includes(row.id))
  const statuses = new Set(chosen.map((row) => row.status))
  const next = statuses.size === 1 && chosen[0] ? nextSaleStatus(chosen[0].status) : null
  const bulk = next === null || next === 'send_pending' ? null : (next as BulkStatus)
  const toggle = (id: string) =>
    setSelection((ids) => (ids?.includes(id) ? ids.filter((x) => x !== id) : [...(ids ?? []), id]))

  return (
    <div className="space-y-4">
      <PageTitle title={t.sales}>
        {rows.length > 1 && (
          <Button look="secondary" onClick={() => setSelection(selection ? null : [])}>
            {selection ? t.selectDone : t.select}
          </Button>
        )}
        <LinkButton to="/sales/new">
          <Plus size={18} aria-hidden />
          {t.newSale}
        </LinkButton>
      </PageTitle>
      <div className="flex gap-2">
        <SearchField value={filters.q ?? ''} onSearch={(q) => filter({ q: q || undefined })} />
        <ScopeFilter value={filters.scope} onChange={(scope) => filter({ scope })} />
      </div>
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
        options={t.saleStatuses}
        counts={countsOf(list.data)}
        value={filters.status}
        onChange={(status) => filter({ status })}
      />
      <ErrorText error={move.error} />
      <Rows list={list} filtered={Object.values(filters).some(Boolean)} empty={t.noSales}>
        {(row) => (
          <SaleLine
            row={row}
            selected={selection ? selection.includes(row.id) : null}
            pending={move.isPending}
            onSelect={() => toggle(row.id)}
            onNext={(status) =>
              status === 'offered' || status === 'send_pending'
                ? setSelling({ sale: row, target: status })
                : move.mutate({ status: status as BulkStatus, sales: [row] })
            }
          />
        )}
      </Rows>
      {selection && (
        <div className="sticky bottom-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-300 bg-white p-3 shadow-lg md:bottom-4 dark:border-stone-600 dark:bg-stone-800">
          <p role="status">{chosen.length > 0 ? t.selected(chosen.length) : t.selectSame}</p>
          {bulk ? (
            <Button disabled={move.isPending} onClick={() => move.mutate({ status: bulk, sales: chosen })}>
              {t.moveTo[bulk]}
            </Button>
          ) : (
            chosen.length > 0 && <p className={muted}>{t.selectSame}</p>
          )}
        </div>
      )}
      {selling && <StatusDialog {...selling} onClose={() => setSelling(null)} />}
    </div>
  )
}

function SaleLine({
  row,
  selected,
  pending,
  onSelect,
  onNext,
}: {
  row: SaleRow
  /** Null unless several sales are being selected. */
  selected: boolean | null
  pending: boolean
  onSelect: () => void
  onNext: (status: SaleStatus) => void
}) {
  const { t, money, day } = useI18n()
  const next = nextSaleStatus(row.status)
  const amount = row.priceCents ?? row.askingCents
  const content = (
    <>
      <Thumbnail id={row.photoId} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium">{row.title}</span>
          {row.soldCents === null && amount !== null && (
            <span className="shrink-0 tabular-nums">{money(amount)}</span>
          )}
        </span>
        <span className={`block truncate ${muted}`}>
          {row.itemCount > 1 && `${t.andMore(row.itemCount - 1)} · `}
          {row.accountName}
          {row.statusOn && ` · ${day(row.statusOn)}`}
        </span>
        <span className="flex flex-wrap gap-1">
          <Badge status={row.status}>{t.saleStatuses[row.status]}</Badge>
          <PrivateBadge scope={row.scope} />
          {row.missingPurchase && <Badge status="missing">{t.missing.purchase}</Badge>}
          {row.hasLabel && row.status === 'send_pending' && (
            <Badge status="offered">
              <Tag size={12} className="mr-1 inline" aria-hidden />
              {t.kinds.shipping_label}
            </Badge>
          )}
        </span>
        <Trade bought={row.boughtCents} sold={row.soldCents} />
      </span>
    </>
  )
  if (selected !== null) {
    return (
      <label className="flex cursor-pointer items-center gap-3 p-3 has-checked:bg-orange-50 dark:has-checked:bg-stone-700">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-orange-800 dark:accent-orange-300"
          checked={selected}
          onChange={onSelect}
        />
        {content}
      </label>
    )
  }
  return (
    <div className="items-center gap-2 pr-3 pb-3 hover:bg-stone-50 sm:flex sm:pb-0 dark:hover:bg-stone-700">
      <Link
        to="/sales/$id"
        params={{ id: row.id }}
        className="flex min-w-0 flex-1 items-center gap-3 p-3 pr-0 sm:pr-3"
      >
        {content}
      </Link>
      {next && (
        <Button
          look="secondary"
          className="ml-20 w-[calc(100%-5rem)] shrink-0 text-sm sm:ml-0 sm:w-36"
          disabled={pending}
          aria-label={`${row.title}: ${t.moveTo[next]}`}
          onClick={() => onNext(next)}
        >
          {t.moveTo[next]}
        </Button>
      )}
    </div>
  )
}

function VatField({
  form,
}: {
  form: { bind: (key: 'vatType') => ReturnType<ReturnType<typeof useForm>['bind']> }
}) {
  const { t } = useI18n()
  return (
    <SelectField label={t.vatType} options={{ '': t.vatOpen, ...t.saleVatTypes }} {...form.bind('vatType')} />
  )
}

/** Asks for what a status needs. Without a target the status can be chosen freely. */
function StatusDialog({
  sale,
  target,
  onClose,
}: {
  sale: SaleRow & Partial<SaleDetail>
  target?: SaleStatus
  onClose: () => void
}) {
  const { t, moneyInput } = useI18n()
  const form = useForm({
    status: (target ?? sale.status) as string,
    date: today(),
    asking: moneyInput(sale.askingCents),
    price: moneyInput(sale.priceCents ?? sale.askingCents),
    vatType: (sale.vatType ?? sale.defaultVatType ?? '') as string,
    credited: '',
    refund: moneyInput(sale.refundCents ?? null),
    compensation: moneyInput(sale.priceCents),
    carrier: (sale.carrier ?? '') as string,
    tracking: sale.trackingNumber ?? '',
  })
  const v = form.values
  const status = v.status as SaleStatus
  const needsPrice =
    status === 'send_pending' ||
    (sale.priceCents === null && !['draft', 'offered', 'withdrawn'].includes(status))
  const expected = (parseCents(v.price) ?? 0) + sale.shippingChargedCents - (sale.refundCents ?? 0)
  const refund = status === 'cancelled' || status === 'returned'
  const goesBack =
    !target &&
    (saleSteps as readonly string[]).indexOf(status) < (saleSteps as readonly string[]).indexOf(sale.status)
  const saving = useSave(
    () =>
      api.setSaleStatus(sale.id, {
        status,
        date: v.date,
        version: sale.version,
        ...(status === 'offered' ? { askingCents: parseCents(v.asking) } : {}),
        ...(needsPrice ? { priceCents: parseCents(v.price) ?? undefined } : {}),
        ...(needsPrice && sale.scope === 'business'
          ? { vatType: (v.vatType || null) as SaleVatType | null }
          : {}),
        ...(status === 'completed' ? { creditedCents: parseCents(v.credited) ?? expected } : {}),
        ...(refund ? { refundCents: parseCents(v.refund) } : {}),
        ...(status === 'lost' ? { compensationCents: parseCents(v.compensation) } : {}),
        ...(status === 'sent'
          ? { carrier: (v.carrier || null) as Carrier | null, trackingNumber: v.tracking }
          : {}),
      }),
    onClose,
  )
  return (
    <Dialog title={target ? (t.moveTo[target] ?? t.status) : t.otherStatus} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        {!target && (
          <>
            <p>{t.otherStatusText}</p>
            <SelectField label={t.status} options={t.saleStatuses} {...form.bind('status')} />
            {goesBack && <p className={muted}>{t.clearsLater}</p>}
          </>
        )}
        {status !== 'draft' && <Field label={t.date} type="date" max={today()} {...form.bind('date')} />}
        {status === 'offered' && <MoneyField label={t.asking} {...form.bind('asking')} />}
        {needsPrice && <MoneyField label={t.price} required {...form.bind('price')} />}
        {needsPrice && sale.scope === 'business' && <VatField form={form} />}
        {status === 'completed' && (
          <MoneyField label={t.credited} {...form.bind('credited')} placeholder={moneyInput(expected)} />
        )}
        {status === 'sent' && <ParcelFields form={form} />}
        {refund && <MoneyField label={t.refund} {...form.bind('refund')} />}
        {status === 'lost' && <MoneyField label={t.compensation} {...form.bind('compensation')} />}
        <ErrorText error={saving.error} />
        <DialogButtons label={t.save} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}

function ParcelFields({
  form,
}: {
  form: { bind: (key: 'carrier' | 'tracking') => ReturnType<ReturnType<typeof useForm>['bind']> }
}) {
  const { t } = useI18n()
  return (
    <>
      <SelectField label={t.carrier} options={{ '': t.none, ...t.carriers }} {...form.bind('carrier')} />
      <Field label={t.tracking} required={false} autoComplete="off" {...form.bind('tracking')} />
    </>
  )
}

/** Everything paid for the items, including shipping and fees. */
const costOf = (s: SaleDetail) =>
  s.items.some((i) => i.costCents === null) ? null : s.items.reduce((sum, i) => sum + (i.costCents ?? 0), 0)

/** The kind of file that is most likely added next. */
const kindsFor = (status: SaleStatus): AttachmentKind[] =>
  status === 'draft'
    ? ['listing_photo', 'receipt', 'other']
    : status === 'offered' || status === 'send_pending'
      ? ['shipping_label', 'dropoff_receipt', 'receipt', 'invoice', 'listing_photo', 'other']
      : ['dropoff_receipt', 'shipping_label', 'receipt', 'invoice', 'listing_photo', 'other']

export function SalePage() {
  const { t, money, day } = useI18n()
  const { id } = getRouteApi('/sales/$id').useParams()
  const { photo } = getRouteApi('/sales/$id').useSearch()
  const { data: s } = useSuspenseQuery(queries.sale(id))
  const [dialog, setDialog] = useState<SaleStatus | 'other' | null>(null)
  const next = nextSaleStatus(s.status)
  const amount = (cents: number | null) => (cents === null ? null : money(cents))
  const date = (value: string | null) => value && day(value)
  const labels = s.attachments.filter((a) => a.kind === 'shipping_label' && !a.voidReason)
  return (
    <div className="space-y-4">
      <PageTitle
        title={s.itemCount > 1 && !s.listingTitle ? `${s.title} ${t.andMore(s.itemCount - 1)}` : s.title}
      >
        <span className="flex flex-wrap gap-2">
          <LinkButton look="secondary" to="/sales/$id/edit" params={{ id }} search={{ link: true }}>
            <Link2 size={18} aria-hidden />
            {t.enrich}
          </LinkButton>
          <LinkButton look="secondary" to="/sales/$id/edit" params={{ id }}>
            {t.edit}
          </LinkButton>
        </span>
      </PageTitle>
      {photo === 'missing' && <ErrorText error="PHOTO_NOT_SAVED" />}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <Badge status={s.status}>{t.saleStatuses[s.status]}</Badge>
            {s.statusOn && <span className={muted}>{day(s.statusOn)}</span>}
          </span>
          <span className="flex flex-wrap gap-2">
            <Button look="secondary" onClick={() => setDialog('other')}>
              {t.otherStatus}
            </Button>
            {next && <Button onClick={() => setDialog(next)}>{t.moveTo[next]}</Button>}
          </span>
        </div>
        {s.status === 'send_pending' &&
          labels.map((label) => (
            <a
              key={label.id}
              href={`/api/v1/attachments/${label.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 flex min-h-11 items-center gap-2 font-medium underline underline-offset-4"
            >
              <Tag size={18} aria-hidden />
              {t.kinds.shipping_label}: {t.open}
            </a>
          ))}
      </Card>

      {(s.soldCents !== null || s.boughtCents !== null) && (
        <TradeCard bought={s.boughtCents} sold={s.soldCents} cost={costOf(s)} />
      )}

      <Card title={t.items}>
        <ul className="divide-y divide-stone-200 dark:divide-stone-700">
          {s.items.map((item) => (
            <li key={item.id}>
              <Link to="/items/$id" params={{ id: item.id }} className="block py-2">
                <ItemLine item={item} trade={s.itemCount > 1} />
              </Link>
              <div className="pb-3 empty:hidden">
                <Origin item={item} />
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title={t.details}>
        <Facts
          entries={[
            [t.price, amount(s.priceCents)],
            [
              t.vatType,
              s.scope === 'business' && s.priceCents !== null
                ? s.vatType
                  ? t.saleVatTypes[s.vatType]
                  : t.vatOpen
                : null,
            ],
            [t.asking, amount(s.askingCents)],
            [t.shippingCharged, s.shippingChargedCents > 0 ? money(s.shippingChargedCents) : null],
            [t.credited, amount(s.creditedCents)],
            [t.refund, s.refundCents === null ? null : `${money(s.refundCents)}, ${date(s.refundOn)}`],
            [t.compensation, amount(s.compensationCents)],
            [
              t.scope,
              <ScopeField
                key="scope"
                owner="sales"
                record={s}
                needsValue={s.items.some((i) => !i.purchaseId)}
                locked={releasingStatuses.includes(s.status)}
              />,
            ],
            [t.account, s.accountName],
            [t.offeredOn, date(s.offeredOn)],
            [t.soldOn, date(s.soldOn)],
            [t.sentOn, date(s.sentOn)],
            [t.arrivedOn, date(s.receivedOn)],
            [t.completedOn, date(s.completedOn)],
            [t.endedOn, date(s.endedOn)],
            [t.carrier, s.carrier && t.carriers[s.carrier]],
            [t.tracking, s.trackingNumber],
            [t.buyer, [s.buyerName, s.buyerUsername, s.buyerAddress].filter(Boolean).join('\n')],
            [t.link, s.listingUrl && <ExternalLink key="link" url={s.listingUrl} />],
            [t.externalId, s.externalId],
            [t.notes, s.notes],
          ]}
        />
      </Card>
      <Files owner="sale" id={id} files={s.attachments} kinds={kindsFor(s.status)} />
      <Changes id={id} />
      {dialog && (
        <StatusDialog
          sale={s}
          {...(dialog === 'other' ? {} : { target: dialog })}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

interface Part {
  key: string
  title: string
  /** Missing for an item that is created together with the sale. */
  item?: ItemRow
  scope: Scope
  /** Only for new items. Empty if a purchase will be linked later. */
  noPurchase: NoPurchase | ''
  share: string
}

const partOf = (item: ItemRow): Part => ({
  key: item.id,
  title: item.title,
  item,
  scope: item.scope,
  noPurchase: '',
  share: '',
})

export function NewSalePage() {
  const { item } = getRouteApi('/sales/new').useSearch()
  return item ? <NewSaleOf id={item} /> : <SaleForm />
}
function NewSaleOf({ id }: { id: string }) {
  const { data } = useSuspenseQuery(queries.item(id))
  return <SaleForm item={data} />
}
export function EditSalePage() {
  const { id } = getRouteApi('/sales/$id/edit').useParams()
  const { t } = useI18n()
  const { link } = getRouteApi('/sales/$id/edit').useSearch()
  const navigate = useNavigate()
  const { data } = useSuspenseQuery(queries.sale(id))
  const [found, setFound] = useState<ListingResult | null>(null)
  if (link && !found)
    return (
      <LinkDialog
        title={t.enrichTitle}
        onDone={setFound}
        onClose={() => navigate({ to: '/sales/$id', params: { id }, replace: true })}
      />
    )
  return <SaleForm sale={data} {...(link && found ? { found } : {})} />
}

function SaleForm({ sale: s, item, found }: { sale?: SaleDetail; item?: ItemRow; found?: ListingResult }) {
  const { t, moneyInput } = useI18n()
  const navigate = useNavigate()
  const { data: accounts } = useSuspenseQuery(queries.accounts)
  const usable = accounts.filter((a) => a.isActive || a.id === s?.salesAccountId)
  const [parts, setParts] = useState<Part[]>(
    () =>
      s?.items.map((i) => ({ ...partOf(i), share: moneyInput(i.priceCents) })) ??
      (item ? [partOf(item)] : []),
  )
  const change = (key: string, changes: Partial<Part>) =>
    setParts((list) => list.map((p) => (p.key === key ? { ...p, ...changes } : p)))
  const [ownSplit, setOwnSplit] = useState(() => {
    if (!s || s.priceCents === null) return false
    const equal = splitEqually(s.priceCents, s.items.length)
    return s.items.some((i, n) => i.priceCents !== equal[n])
  })
  // The account that usually sells this kind of item is suggested.
  const suggested = usable.find((a) => a.defaultScope === (item?.scope ?? 'business')) ?? usable[0]
  // With a listing, the form starts with its details instead of the saved ones.
  const listed = s && { ...s, ...(found ? saleFromListing(s, found) : {}) }
  const [addPhoto, setAddPhoto] = useState(
    !s?.attachments.some((a) => a.kind === 'listing_photo' && !a.voidReason),
  )
  const form = useForm({
    salesAccountId: s?.salesAccountId ?? suggested?.id ?? '',
    listingTitle: listed?.listingTitle ?? '',
    vatType: (s ? (s.vatType ?? '') : (suggested?.defaultVatType ?? '')) as string,
    status: (s?.status ?? 'offered') as string,
    asking: moneyInput(listed?.askingCents ?? null),
    price: moneyInput(s?.priceCents ?? null),
    shippingCharged: s?.shippingChargedCents ? moneyInput(s.shippingChargedCents) : '',
    credited: moneyInput(s?.creditedCents ?? null),
    refund: moneyInput(s?.refundCents ?? null),
    refundOn: s?.refundOn ?? '',
    compensation: moneyInput(s?.compensationCents ?? null),
    offeredOn: listed ? (listed.offeredOn ?? '') : today(),
    soldOn: s ? (s.soldOn ?? '') : today(),
    sentOn: s?.sentOn ?? '',
    receivedOn: s?.receivedOn ?? '',
    completedOn: s?.completedOn ?? '',
    endedOn: s?.endedOn ?? '',
    buyerName: s?.buyerName ?? '',
    buyerAddress: s?.buyerAddress ?? '',
    buyerUsername: s?.buyerUsername ?? '',
    carrier: (s?.carrier ?? '') as string,
    tracking: s?.trackingNumber ?? '',
    listingUrl: listed?.listingUrl ?? '',
    externalId: listed?.externalId ?? '',
    notes: s?.notes ?? '',
  })
  const v = form.values
  const status = v.status as SaleStatus
  const steps: readonly SaleStatus[] = saleSteps
  const reached = (other: SaleStatus) => steps.indexOf(status) >= steps.indexOf(other)
  const ended = !steps.includes(status)
  const sold = !['draft', 'offered', 'withdrawn'].includes(status)
  const sent = reached('sent') || (ended && Boolean(s?.sentOn))
  const arrived = reached('received') || (ended && Boolean(s?.receivedOn))
  // Only the current step gets today's date. For a sale recorded later the others are often unknown.
  const startWith = (next: SaleStatus) =>
    form.set({
      status: next,
      offeredOn: next === 'offered' ? today() : '',
      soldOn: today(),
      sentOn: next === 'sent' ? today() : '',
      receivedOn: next === 'received' ? today() : '',
      completedOn: next === 'completed' ? today() : '',
    })
  const price = parseCents(v.price)
  const business = parts.some((p) => p.scope === 'business')
  const [problem, setProblem] = useState<string | null>(null)

  const saving = useSave(
    async () => {
      const shares = parts.map((p) => (ownSplit && parts.length > 1 ? parseCents(p.share) : null))
      const fields: Omit<SaleCreate, 'status'> = {
        salesAccountId: v.salesAccountId,
        listingTitle: v.listingTitle,
        vatType: (business && sold && (v.vatType as SaleVatType)) || null,
        listingUrl: v.listingUrl.trim(),
        externalId: v.externalId,
        offeredOn: (status !== 'draft' && v.offeredOn) || null,
        soldOn: (sold && v.soldOn) || null,
        sentOn: (sent && v.sentOn) || null,
        receivedOn: (arrived && v.receivedOn) || null,
        completedOn: (status === 'completed' && v.completedOn) || null,
        endedOn: (ended && v.endedOn) || null,
        askingCents: parseCents(v.asking),
        priceCents: sold ? price : null,
        shippingChargedCents: parseCents(v.shippingCharged) ?? 0,
        creditedCents: status === 'completed' ? parseCents(v.credited) : null,
        refundCents: sold ? parseCents(v.refund) : null,
        refundOn: v.refundOn || null,
        compensationCents: status === 'lost' ? parseCents(v.compensation) : null,
        buyerName: v.buyerName,
        buyerAddress: v.buyerAddress,
        buyerUsername: v.buyerUsername,
        carrier: (v.carrier || null) as Carrier | null,
        trackingNumber: v.tracking,
        notes: v.notes,
        items: parts.map((p, i) => ({
          ...(p.item
            ? { itemId: p.item.id }
            : { newTitle: p.title, scope: p.scope, noPurchase: p.noPurchase || null }),
          priceCents: sold ? (shares[i] ?? null) : null,
        })),
      }
      if (s) {
        await api.updateSale(s.id, { ...fields, version: s.version })
        const photo = addPhoto && found ? photoFile(found) : null
        if (!photo) return { id: s.id }
        // The sale is saved already. Without the photo it only needs a notice.
        const saved = await api.upload('sale', s.id, 'listing_photo', photo).catch(() => null)
        return { id: s.id, photo: saved ? undefined : ('missing' as const) }
      }
      return await api.createSale({ ...fields, status: status as (typeof saleSteps)[number] })
    },
    ({ id, photo }: { id: string; photo?: 'missing' | undefined }) =>
      navigate({ to: '/sales/$id', params: { id }, search: photo ? { photo } : {}, replace: true }),
  )
  const save = () => {
    const shares = parts.map((p) => parseCents(p.share))
    const code =
      parts.length === 0
        ? 'ITEM_MISSING'
        : sold && ownSplit && parts.length > 1 && !allocate(price, shares)
          ? 'SHARES_DO_NOT_ADD_UP'
          : null
    setProblem(code)
    if (!code) saving.mutate(undefined)
  }
  const dateField = (
    key: 'offeredOn' | 'soldOn' | 'sentOn' | 'receivedOn' | 'completedOn' | 'endedOn',
    label: string,
    required = false,
  ) => <Field label={label} type="date" max={today()} required={required} {...form.bind(key)} />
  const startOptions = Object.fromEntries(saleSteps.map((k) => [k, t.saleStatuses[k]]))

  return (
    <form className="mx-auto max-w-2xl space-y-4" onSubmit={submit(save)}>
      <PageTitle title={s ? t.edit : t.newSale} />
      {s && found && <SaleListingSummary sale={s} result={found} photo={addPhoto} onPhoto={setAddPhoto} />}
      <Card title={t.chooseItems}>
        <ul className="space-y-2">
          {parts.map((part) => (
            <li key={part.key} className="space-y-2 rounded-lg bg-stone-100 p-2 dark:bg-stone-900">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  {part.item ? (
                    <ItemLine item={part.item} />
                  ) : (
                    <p className="px-1 font-medium">
                      {part.title} <Badge status="offered">{t.isNew}</Badge>{' '}
                      <PrivateBadge scope={part.scope} />
                    </p>
                  )}
                </div>
                <Button
                  look="secondary"
                  aria-label={`${t.removeItem}: ${part.title}`}
                  onClick={() => setParts((list) => list.filter((p) => p.key !== part.key))}
                >
                  <X size={18} aria-hidden />
                </Button>
              </div>
              {!part.item && part.scope === 'business' && (
                <SelectField
                  label={t.purchase}
                  options={{
                    '': t.linkLater,
                    ...Object.fromEntries(
                      noPurchaseReasons.map((r) => [r, `${t.noPurchase}: ${t.noPurchaseReasons[r]}`]),
                    ),
                  }}
                  value={part.noPurchase}
                  onChange={(e) => change(part.key, { noPurchase: e.target.value as NoPurchase | '' })}
                />
              )}
              {sold && ownSplit && parts.length > 1 && (
                <MoneyField
                  label={t.share}
                  required
                  value={part.share}
                  onChange={(e) => change(part.key, { share: e.target.value })}
                />
              )}
            </li>
          ))}
        </ul>
        {sold && parts.length > 1 && (
          <Checkbox
            label={t.splitOwn}
            hint={t.splitHint}
            checked={ownSplit}
            onChange={(e) => setOwnSplit(e.target.checked)}
          />
        )}
        <ItemPicker parts={parts} onAdd={(part) => setParts((list) => [...list, part])} />
        <div className="mt-4">
          <Field
            label={t.listingTitle}
            hint={t.listingTitleHint}
            placeholder={parts[0]?.title}
            required={false}
            maxLength={200}
            autoComplete="off"
            {...form.bind('listingTitle')}
          />
        </div>
      </Card>

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.account}
            options={Object.fromEntries(usable.map((a) => [a.id, a.name]))}
            {...form.bind('salesAccountId')}
            onChange={(e) =>
              form.set({
                salesAccountId: e.target.value,
                ...(s ? {} : { vatType: usable.find((a) => a.id === e.target.value)?.defaultVatType ?? '' }),
              })
            }
          />
          {!s && (
            <SelectField
              label={t.status}
              options={startOptions}
              {...form.bind('status')}
              onChange={(e) => startWith(e.target.value as SaleStatus)}
            />
          )}
          <MoneyField label={t.asking} {...form.bind('asking')} />
          {status !== 'draft' && dateField('offeredOn', t.offeredOn, status === 'offered')}
          {sold && (
            <>
              <MoneyField label={t.price} required {...form.bind('price')} />
              {dateField('soldOn', t.soldOn, true)}
              {business && <VatField form={form} />}
            </>
          )}
          {sent && dateField('sentOn', t.sentOn, status === 'sent')}
          {arrived && dateField('receivedOn', t.arrivedOn, status === 'received')}
          {status === 'completed' && (
            <>
              <MoneyField label={t.credited} required {...form.bind('credited')} />
              {dateField('completedOn', t.completedOn, true)}
            </>
          )}
          {ended && dateField('endedOn', t.endedOn, true)}
          {status === 'lost' && <MoneyField label={t.compensation} {...form.bind('compensation')} />}
        </div>
      </Card>

      <details
        className="rounded-xl border border-stone-200 bg-white p-4 sm:px-5 dark:border-stone-700 dark:bg-stone-800"
        open={Boolean(s)}
      >
        <summary className="cursor-pointer text-lg font-semibold">{t.moreDetails}</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t.link} type="url" required={false} autoComplete="off" {...form.bind('listingUrl')} />
          <Field label={t.externalId} required={false} autoComplete="off" {...form.bind('externalId')} />
          {sold && (
            <>
              <ParcelFields form={form} />
              <div className="sm:col-span-2">
                <MoneyField
                  label={t.shippingCharged}
                  hint={t.shippingChargedHint}
                  {...form.bind('shippingCharged')}
                />
              </div>
              <MoneyField label={t.partialRefund} {...form.bind('refund')} />
              <Field
                label={t.refundOn}
                type="date"
                max={today()}
                required={Boolean(parseCents(v.refund))}
                {...form.bind('refundOn')}
              />
              <Field
                label={`${t.buyer}: ${t.name}`}
                required={false}
                autoComplete="off"
                {...form.bind('buyerName')}
              />
              <Field
                label={`${t.buyer}: ${t.username}`}
                required={false}
                autoComplete="off"
                {...form.bind('buyerUsername')}
              />
              <div className="sm:col-span-2">
                <TextArea
                  label={`${t.buyer}: ${t.address}`}
                  rows={2}
                  autoComplete="off"
                  {...form.bind('buyerAddress')}
                />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <TextArea label={t.notes} {...form.bind('notes')} />
          </div>
        </div>
      </details>
      <ErrorText error={problem ?? saving.error} />
      <Button type="submit" className="w-full" disabled={saving.isPending}>
        {saving.isPending ? t.saving : t.save}
      </Button>
    </form>
  )
}

function ItemPicker({ parts, onAdd }: { parts: Part[]; onAdd: (part: Part) => void }) {
  const { t } = useI18n()
  const [q, setQ] = useState('')
  const [title, setTitle] = useState('')
  // Business and private items cannot be mixed, so the first item decides what is offered next.
  const scope = parts[0]?.scope
  const [newScope, setNewScope] = useState<Scope>('business')
  const stock = useQuery({ ...queries.stock(q, scope) })
  const rows = stock.data?.rows.filter((row) => !parts.some((p) => p.key === row.id)) ?? []
  const addNew = () => {
    if (!title.trim()) return
    onAdd({
      key: crypto.getRandomValues(new Uint32Array(2)).join(),
      title: title.trim(),
      scope: scope ?? newScope,
      noPurchase: '',
      share: '',
    })
    setTitle('')
  }
  return (
    <details className="mt-3" open={parts.length === 0}>
      <summary className="min-h-11 cursor-pointer py-2 font-medium">{t.addItem}</summary>
      <div className="space-y-4">
        <div>
          <SearchField value={q} onSearch={setQ} />
          {rows.length === 0 && stock.data && <p className={`mt-2 ${muted}`}>{t.noStock}</p>}
          <ul className="mt-2 max-h-80 divide-y divide-stone-200 overflow-y-auto dark:divide-stone-700">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="w-full rounded-lg p-2 text-left hover:bg-stone-100 dark:hover:bg-stone-700"
                  onClick={() => onAdd(partOf(row))}
                >
                  <ItemLine item={row} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-3">
          <div className="flex items-end gap-2">
            <div className="grow">
              <Field
                label={t.orNew}
                required={false}
                maxLength={200}
                autoComplete="off"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  addNew()
                }}
              />
            </div>
            <Button look="secondary" onClick={addNew}>
              {t.addNew}
            </Button>
          </div>
          {!scope && title && <ScopeChoice value={newScope} onChange={setNewScope} />}
        </div>
      </div>
    </details>
  )
}
