import { type QueryKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type Attachment,
  type AttachmentKind,
  type AttachmentOwner,
  type AuditEntry,
  attachmentKinds,
  parseCents,
  type Scope,
} from '@vw/shared'
import { Camera, FilePlus, FileText, FileUp, Package } from 'lucide-react'
import { type ChangeEvent, type FormEvent, type ReactNode, useEffect, useId, useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import {
  Button,
  Card,
  Choice,
  Dialog,
  ErrorText,
  LoadError,
  Loading,
  MoneyField,
  SelectField,
  TextArea,
} from '../ui.tsx'

export const muted = 'text-sm text-stone-600 dark:text-stone-400'

/** Form values as typed. `bind` connects a field, whatever kind of control it is. */
export function useForm<T extends Record<string, unknown>>(initial: T | (() => T)) {
  const [values, setValues] = useState(initial)
  const set = (changes: Partial<T>) => setValues((v) => ({ ...v, ...changes }))
  const bind = <K extends keyof T & string>(key: K) => ({
    name: key,
    value: values[key] as string,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      set({ [key]: e.target.value } as unknown as Partial<T>),
  })
  return { values, set, bind }
}

/** Saves and then reloads what is shown, because one change often affects several lists. */
export function useSave<I, O>(save: (input: I) => Promise<O>, onDone?: (result: O) => unknown) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: save,
    onSuccess: async (result) => {
      onDone?.(result)
      await client.invalidateQueries({ predicate: (q) => !loginData(q.queryKey) })
    },
  })
}
const loginData = (key: QueryKey) =>
  ['status', 'me', 'sessions', 'passkeys', 'history'].includes(String(key[0]))

export const submit = (work: () => void) => (e: FormEvent) => {
  e.preventDefault()
  work()
}

const tones = {
  busy: 'bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-100',
  open: 'bg-sky-100 text-sky-950 dark:bg-sky-900 dark:text-sky-100',
  done: 'bg-green-100 text-green-950 dark:bg-green-900 dark:text-green-100',
  ended: 'bg-stone-200 text-stone-800 dark:bg-stone-700 dark:text-stone-100',
}
const toneOf: Record<string, keyof typeof tones> = {
  send_pending: 'busy',
  draft: 'busy',
  missing: 'busy',
  completed: 'done',
  stock: 'done',
  withdrawn: 'ended',
  cancelled: 'ended',
  returned: 'ended',
  lost: 'ended',
  gone: 'ended',
  sold: 'ended',
  private: 'ended',
}
export function Badge({ status, children }: { status: string; children: ReactNode }) {
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${tones[toneOf[status] ?? 'open']}`}
    >
      {children}
    </span>
  )
}

/** Business is the normal case, so only private entries are marked. */
export function PrivateBadge({ scope }: { scope: Scope }) {
  const { t } = useI18n()
  return scope === 'private' ? <Badge status="private">{t.scopes.private}</Badge> : null
}

export function Thumbnail({ id }: { id: string | null }) {
  return id ? (
    <img
      src={`/api/v1/attachments/${id}/thumbnail`}
      alt=""
      loading="lazy"
      className="size-14 shrink-0 rounded-lg bg-stone-100 object-cover dark:bg-stone-900"
    />
  ) : (
    <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-500 dark:bg-stone-900 dark:text-stone-400">
      <Package size={22} aria-hidden />
    </span>
  )
}

export function PageTitle({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="min-w-0 text-2xl font-semibold break-words">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/** Names and values, without the ones that are empty. */
export function Facts({ entries }: { entries: [string, ReactNode][] }) {
  const shown = entries.filter(([, value]) => value !== null && value !== undefined && value !== '')
  return (
    <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-2">
      {shown.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className={muted}>{name}</dt>
          <dd className="min-w-0 break-words whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ExternalLink({ url }: { url: string | null }) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
      {new URL(url).hostname}
    </a>
  ) : null
}

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'

export function Files({
  owner,
  id,
  files,
  kinds,
  onSelfReceipt,
}: {
  owner: AttachmentOwner
  id: string
  files: Attachment[]
  /** Kinds that make sense here. The first one is suggested. */
  kinds: AttachmentKind[]
  /** Opens the form that creates an Eigenbeleg. */
  onSelfReceipt?: () => void
}) {
  const { t, dateTime } = useI18n()
  const [chosen, setKind] = useState<AttachmentKind | null>(null)
  const kind = chosen ?? kinds[0] ?? 'other'
  const [wrong, setWrong] = useState<Attachment | null>(null)
  const upload = useSave(async (list: File[]) => {
    const results = []
    for (const file of list) results.push(await api.upload(owner, id, kind, file))
    return results
  })
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files ?? [])]
    e.target.value = ''
    if (list.length > 0) upload.mutate(list)
  }
  const options = Object.fromEntries(
    attachmentKinds.filter((k) => kinds.includes(k)).map((k) => [k, t.kinds[k]]),
  )
  const buttonLook =
    'inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 font-medium hover:bg-stone-100 has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-orange-700 dark:border-stone-600 dark:bg-stone-800 dark:hover:bg-stone-700'

  return (
    <Card title={t.files}>
      {files.length === 0 && <p className={muted}>{t.noFiles}</p>}
      <ul className="divide-y divide-stone-200 dark:divide-stone-700">
        {files.map((file) => (
          <li key={file.id} className="py-2 sm:flex sm:items-center sm:gap-3">
            <a
              href={`/api/v1/attachments/${file.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="flex min-w-0 flex-1 items-center gap-3"
            >
              {file.hasThumbnail ? (
                <Thumbnail id={file.id} />
              ) : (
                <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-stone-100 dark:bg-stone-900">
                  <FileText size={22} aria-hidden />
                </span>
              )}
              <span className="min-w-0">
                <span className={`block font-medium ${file.voidReason ? 'line-through' : ''}`}>
                  {t.kinds[file.kind]}
                </span>
                <span className={`block truncate ${muted}`}>{file.name}</span>
                <span className={`block ${muted}`}>
                  {file.voidReason ? `${t.voided}: ${file.voidReason}` : dateTime(file.createdAt)}
                </span>
              </span>
            </a>
            {!file.voidReason && (
              <Button look="link" className="ml-17 shrink-0 text-sm sm:ml-0" onClick={() => setWrong(file)}>
                {t.voidFile}
              </Button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-4 space-y-3">
        <SelectField
          label={t.kind}
          options={options}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as AttachmentKind)
            if (e.target.value === 'self_issued_receipt') onSelfReceipt?.()
          }}
        />
        {kind === 'self_issued_receipt' && onSelfReceipt && (
          <Button className="w-full" onClick={onSelfReceipt}>
            <FilePlus size={18} aria-hidden />
            {t.selfReceipt.create}
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          {/* Only devices with a touch screen open the camera for this. */}
          <label className={`${buttonLook} pointer-fine:hidden`}>
            <Camera size={18} aria-hidden />
            {t.takePhoto}
            <input
              type="file"
              accept="image/jpeg"
              capture="environment"
              className="sr-only"
              disabled={upload.isPending}
              onChange={pick}
            />
          </label>
          <label className={buttonLook}>
            <FileUp size={18} aria-hidden />
            {t.addFile}
            <input
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              disabled={upload.isPending}
              onChange={pick}
            />
          </label>
        </div>
        <p role="status" className={muted}>
          {upload.isPending ? t.uploading : upload.data?.some((r) => r.duplicate) ? t.duplicate : t.fileHint}
        </p>
        <ErrorText error={upload.error} />
      </div>
      {wrong && (
        <ReasonDialog
          title={t.voidFile}
          text={t.voidFileText}
          onClose={() => setWrong(null)}
          save={(reason) => api.voidFile(wrong.id, reason)}
        />
      )}
    </Card>
  )
}

function DialogButtons({
  label,
  pending,
  onClose,
}: {
  label: string
  pending: boolean
  onClose: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="flex justify-end gap-2">
      <Button look="secondary" onClick={onClose}>
        {t.cancel}
      </Button>
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
    </div>
  )
}

export { DialogButtons }

export function ReasonDialog({
  title,
  text,
  onClose,
  save,
}: {
  title: string
  text: string
  onClose: () => void
  save: (reason: string) => Promise<unknown>
}) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const saving = useSave(() => save(reason), onClose)
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        <p>{text}</p>
        <TextArea
          label={t.reason}
          required
          minLength={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <ErrorText error={saving.error} />
        <DialogButtons label={title} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}

/** Shows whether something is business or private and lets it be changed with a reason. */
export function ScopeField({
  owner,
  record,
  needsValue,
  locked = false,
}: {
  owner: 'items' | 'sales'
  record: { id: string; version: number; scope: Scope }
  needsValue: boolean
  locked?: boolean
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-x-3">
      {t.scopes[record.scope]}
      {!locked && (
        <button type="button" className="min-h-6 underline underline-offset-4" onClick={() => setOpen(true)}>
          {t.changeScope}
        </button>
      )}
      {open && <ScopeDialog {...{ owner, record, needsValue }} onClose={() => setOpen(false)} />}
    </span>
  )
}

function ScopeDialog({
  owner,
  record,
  needsValue,
  onClose,
}: {
  owner: 'items' | 'sales'
  record: { id: string; version: number; scope: Scope }
  needsValue: boolean
  onClose: () => void
}) {
  const { t } = useI18n()
  const scope = record.scope === 'business' ? 'private' : 'business'
  const form = useForm({ reason: '', value: '' })
  const saving = useSave(
    () =>
      api.changeScope(owner, record.id, {
        scope,
        reason: form.values.reason,
        valueCents: parseCents(form.values.value),
        version: record.version,
      }),
    onClose,
  )
  return (
    <Dialog title={t.changeScopeTitle} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
        <p>{t.changeScopeText}</p>
        {scope === 'business' && needsValue && (
          <MoneyField label={t.value} hint={t.valueHint} required {...form.bind('value')} />
        )}
        <TextArea label={t.reason} required minLength={3} {...form.bind('reason')} />
        <ErrorText error={saving.error} />
        <DialogButtons label={t.toScope[scope]} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}

export function ScopeChoice({ value, onChange }: { value: Scope; onChange: (scope: Scope) => void }) {
  const { t } = useI18n()
  return <Choice label={t.scope} options={t.scopes} value={value} onChange={onChange} />
}

/** Change history. Only loaded when it is opened. */
export function Changes({ id }: { id: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <details
      className="rounded-xl border border-stone-200 bg-white p-4 sm:px-5 dark:border-stone-700 dark:bg-stone-800"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-lg font-semibold">{t.changes}</summary>
      {open && <ChangeList id={id} />}
    </details>
  )
}

function ChangeList({ id }: { id: string }) {
  const { t, dateTime } = useI18n()
  const { data, error, refetch } = useQuery(queries.changes(id))
  const describe = useDescribe()
  if (error) return <LoadError error={error} retry={refetch} />
  if (!data) return <Loading />
  return (
    <ul className="mt-3 divide-y divide-stone-200 dark:divide-stone-700">
      {data.map((entry) => (
        <li key={entry.id} className="py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-medium">{t.actions[entry.action] ?? entry.action}</span>
            <time dateTime={entry.at} className={muted}>
              {dateTime(entry.at)}
            </time>
          </p>
          {entry.reason && (
            <p className="text-sm">
              {t.reason}: {entry.reason}
            </p>
          )}
          <ul className={muted}>
            {describe(entry).map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

/** Turns the stored values of a change into readable lines. */
function useDescribe() {
  const { t, money, day } = useI18n()
  const labels: Record<string, string> = {
    title: t.title,
    paidOn: t.expenses.paidOn,
    amountCents: t.expenses.amount,
    number: t.number,
    name: t.name,
    item: t.item,
    items: t.items,
    status: t.status,
    scope: t.scope,
    source: t.source,
    sourceUrl: t.link,
    listingUrl: t.link,
    externalId: t.externalId,
    orderedOn: t.orderedOn,
    offeredOn: t.offeredOn,
    soldOn: t.soldOn,
    sentOn: t.sentOn,
    receivedOn: t.receivedOn,
    completedOn: t.completedOn,
    endedOn: t.endedOn,
    supplierVatType: t.supplierVatType,
    supplierName: t.supplier,
    supplierAddress: t.address,
    supplierUsername: t.username,
    goodsCents: t.goods,
    shippingCents: t.shipping,
    feeCents: t.fee,
    sellerShippingCents: t.sellerShipping,
    otherCents: t.otherCosts,
    inputVatCents: t.inputVat,
    place: t.place,
    listingTitle: t.listingTitle,
    vatType: t.vatType,
    costCents: t.cost,
    noPurchase: t.noPurchase,
    paymentMethod: t.paymentMethod,
    askingCents: t.asking,
    priceCents: t.price,
    shippingChargedCents: t.shippingCharged,
    creditedCents: t.credited,
    refundCents: t.refund,
    refundOn: t.refundOn,
    compensationCents: t.compensation,
    buyerName: t.buyer,
    buyerAddress: t.address,
    buyerUsername: t.username,
    carrier: t.carrier,
    trackingNumber: t.tracking,
    originalCurrency: t.currency,
    originalAmountCents: t.foreignAmount,
    notes: t.notes,
    kind: t.kind,
    description: t.description,
    brand: t.brand,
    category: t.category,
    size: t.size,
    color: t.color,
    condition: t.condition,
  }
  const words = (entry: AuditEntry, field: string): Record<string, string> | undefined => {
    if (field === 'status') return entry.entity === 'purchase' ? t.purchaseStatuses : t.saleStatuses
    if (field === 'scope') return t.scopes
    if (field === 'category' && entry.entity === 'expense') return t.expenses.categories
    if (field === 'source') return t.sources
    if (field === 'supplierVatType') return t.vatTypes
    if (field === 'vatType') return t.saleVatTypes
    if (field === 'carrier') return t.carriers
    if (field === 'noPurchase') return t.noPurchaseReasons
    if (field === 'paymentMethod') return t.paymentMethods
    if (field === 'kind') return t.kinds
    return undefined
  }
  const text = (entry: AuditEntry, field: string, value: unknown): string => {
    if (value === null || value === '') return '–'
    if (Array.isArray(value)) {
      return value
        .map(([name, cents]: [string, number | null]) =>
          cents === null ? name : `${name} (${money(cents)})`,
        )
        .join(', ')
    }
    if (field.endsWith('Cents') && typeof value === 'number') return money(value)
    if (field.endsWith('On') && typeof value === 'string') return day(value)
    return words(entry, field)?.[String(value)] ?? String(value)
  }
  return (entry: AuditEntry) =>
    Object.entries(entry.changes).flatMap(([field, [before, after]]) => {
      const label = labels[field]
      // Technical fields and zero amounts of new entries would only distract.
      if (!label || (before === null && after === 0)) return []
      const now = text(entry, field, after)
      return [before === null ? `${label}: ${now}` : `${label}: ${text(entry, field, before)} → ${now}`]
    })
}

/** Search field that waits for a short pause in typing. */
export function SearchField({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const { t } = useI18n()
  const [text, setText] = useState(value)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only typing starts a search.
  useEffect(() => {
    if (text === value) return
    const timer = setTimeout(() => onSearch(text), 250)
    return () => clearTimeout(timer)
  }, [text])
  return (
    <input
      type="search"
      aria-label={t.search}
      placeholder={t.search}
      value={text}
      onChange={(e) => setText(e.target.value)}
      className="min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base dark:border-stone-500 dark:bg-stone-950"
    />
  )
}

/** Row of filters with the number of entries behind each. */
export function StatusFilter<S extends string>({
  label,
  options,
  counts,
  value,
  onChange,
}: {
  /** What is filtered, if it is not the status. */
  label?: string
  options: Record<S, string>
  counts: Partial<Record<S, number>>
  value: S | undefined
  onChange: (value: S | undefined) => void
}) {
  const { t } = useI18n()
  const name = useId()
  const all = Object.values<number | undefined>(counts).reduce<number>((a, b) => a + (b ?? 0), 0)
  const shown = (Object.entries(options) as [S, string][]).filter(([key]) => counts[key] || key === value)
  return (
    <fieldset className="-mx-4 min-w-0 overflow-x-auto px-4 md:mx-0 md:px-0">
      <legend className="sr-only">{label ?? t.status}</legend>
      <div className="flex w-max gap-2 py-1 md:w-auto md:flex-wrap">
        {[
          [undefined, t.all, all] as const,
          ...shown.map(([k, text]) => [k, text, counts[k] ?? 0] as const),
        ].map(([key, text, n]) => (
          <label
            key={key ?? 'all'}
            className="relative flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-stone-300 px-3 text-sm font-medium whitespace-nowrap has-checked:border-orange-800 has-checked:bg-orange-100 has-checked:text-orange-950 has-focus-visible:outline-2 has-focus-visible:outline-orange-700 dark:border-stone-600 dark:has-checked:border-orange-300 dark:has-checked:bg-orange-950 dark:has-checked:text-orange-100"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === key}
              onChange={() => onChange(key)}
            />
            {text} <span className="tabular-nums opacity-75">{n}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
