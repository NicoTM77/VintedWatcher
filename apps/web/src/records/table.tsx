import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type ExportFormat, exportFormats, type ProofFile, type TableRow } from '@vw/shared'
import { Download, ExternalLink, LoaderCircle, Share } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { api, type Filters, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, Dialog, ErrorText, LoadError, Loading } from '../ui.tsx'
import { Badge, muted, PageTitle, PrivateBadge, SearchField, StatusFilter } from './common.tsx'
import { ScopeFilter } from './items.tsx'
import { countsOf } from './list.tsx'

const line = 'border-b border-stone-200 dark:border-stone-700'
const head = `bg-stone-100 px-3 text-left text-sm font-semibold dark:bg-stone-900 ${line}`
const cell = `px-3 py-2 align-top ${line}`
/** Marks where the purchase, the sale and the notes begin. */
const start = 'border-l border-l-stone-300 dark:border-l-stone-600'
const numeric = 'text-right whitespace-nowrap tabular-nums'

/** Every item with its purchase and sale in one wide table. */
export function TablePage() {
  const { t } = useI18n()
  const filters = getRouteApi('/table').useSearch()
  const navigate = useNavigate({ from: '/table' })
  const list = useInfiniteQuery(queries.table(filters))
  const filter = (changes: object) => navigate({ search: (old) => ({ ...old, ...changes }), replace: true })
  const rows = list.data?.pages.flatMap((page) => page.rows) ?? []
  const [exporting, setExporting] = useState(false)
  return (
    <div className="space-y-4">
      <PageTitle title={t.table}>
        <Button look="secondary" disabled={!list.data?.pages[0]?.total} onClick={() => setExporting(true)}>
          <Download size={18} aria-hidden />
          {t.exporting.button}
        </Button>
      </PageTitle>
      {exporting && (
        <ExportDialog
          filters={filters}
          count={list.data?.pages[0]?.total ?? 0}
          onClose={() => setExporting(false)}
        />
      )}
      <div className="flex gap-2 md:max-w-xl">
        <SearchField value={filters.q ?? ''} onSearch={(q) => filter({ q: q || undefined })} />
        <ScopeFilter value={filters.scope} onChange={(scope) => filter({ scope })} />
      </div>
      <StatusFilter
        options={t.itemStates}
        counts={countsOf(list.data)}
        value={filters.state}
        onChange={(state) => filter({ state })}
      />
      {list.error ? (
        <LoadError error={list.error} retry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Card>
          <p className={muted}>{Object.values(filters).some(Boolean) ? t.nothingFound : t.noItems}</p>
        </Card>
      ) : (
        <>
          <p className={muted}>{t.tableHint}</p>
          <ItemTable rows={rows} />
          {list.hasNextPage && (
            <Button
              look="secondary"
              className="w-full"
              disabled={list.isFetchingNextPage}
              onClick={() => list.fetchNextPage()}
            >
              {t.more}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

/** Saves everything that matches the filters, not only the rows that are already loaded. */
function ExportDialog({ filters, count, onClose }: { filters: Filters; count: number; onClose: () => void }) {
  const { t } = useI18n()
  const [abort] = useState(() => new AbortController())
  // Closing the window also stops the download.
  const close = () => {
    abort.abort()
    onClose()
  }
  const saving = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const { name, file } = await api.exportTable(filters, format, abort.signal)
      const url = URL.createObjectURL(file)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      // Some browsers start reading only after the click has ended.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      return new File([file], name, { type: file.type })
    },
  })
  const filtered = Object.values(filters).some(Boolean)
  return (
    <Dialog title={t.exporting.title} onClose={close}>
      <div className="space-y-4">
        <p>{filtered ? t.exporting.filtered(count) : t.exporting.all(count)}</p>
        <ul className="space-y-2">
          {exportFormats.map((format) => (
            <li key={format}>
              <button
                type="button"
                disabled={saving.isPending}
                onClick={() => saving.mutate(format)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-stone-300 p-3 text-left hover:bg-stone-100 disabled:opacity-60 dark:border-stone-600 dark:hover:bg-stone-700"
              >
                <span>
                  <span className="block font-medium">{t.exporting.formats[format]}</span>
                  <span className={`block ${muted}`}>{t.exporting.hints[format]}</span>
                </span>
                {saving.isPending && saving.variables === format ? (
                  <LoaderCircle className="shrink-0 animate-spin" size={20} aria-hidden />
                ) : (
                  <Download className="shrink-0" size={20} aria-hidden />
                )}
              </button>
            </li>
          ))}
        </ul>
        {saving.isPending && (
          <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
            <div className="h-full w-1/3 animate-slide rounded-full bg-orange-700 dark:bg-orange-400" />
          </div>
        )}
        <p role="status" className={saving.isPending ? 'font-medium' : muted}>
          {saving.isPending
            ? t.exporting.working(count)
            : saving.data
              ? t.exporting.done(saving.data.name)
              : t.exporting.private}
        </p>
        <ErrorText error={saving.error} />
        <div className="flex flex-wrap justify-end gap-2">
          {/* An installed app on an iPhone has no download list, but it can pass the file on. */}
          {saving.data &&
            matchMedia('(pointer: coarse)').matches &&
            navigator.canShare?.({ files: [saving.data] }) && (
              <Button onClick={() => navigator.share({ files: [saving.data] }).catch(() => {})}>
                <Share size={18} aria-hidden />
                {t.exporting.share}
              </Button>
            )}
          <Button look="secondary" onClick={close}>
            {saving.isPending ? t.cancel : t.exporting.close}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function ItemTable({ rows }: { rows: TableRow[] }) {
  const { t } = useI18n()
  const c = t.columns
  const purchase = [
    c.orderedOn,
    c.receivedOn,
    c.source,
    c.supplierName,
    c.supplierAddress,
    c.supplierUsername,
    c.supplierVatType,
    c.description,
    c.externalId,
    c.proof,
    t.paymentMethod,
    c.goods,
    c.shipping,
    c.fee,
    c.other,
  ]
  const sale = [c.soldOn, c.saleProof, c.price]
  const amounts = [c.goods, c.shipping, c.fee, c.other, c.price]
  const column = (label: string, first: boolean) => (
    <th
      key={label}
      scope="col"
      className={`sticky top-9 z-10 h-11 whitespace-nowrap ${head} ${first ? start : ''} ${amounts.includes(label) ? 'text-right' : ''}`}
    >
      {label}
    </th>
  )
  return (
    <section
      aria-label={t.table}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: lets the keyboard scroll the table.
      tabIndex={0}
      className="max-h-[72dvh] overflow-auto rounded-xl border border-stone-200 bg-white md:max-h-[calc(100dvh-16rem)] dark:border-stone-700 dark:bg-stone-800"
    >
      <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th
              scope="col"
              rowSpan={2}
              className={`sticky top-0 left-0 z-20 border-r border-r-stone-300 dark:border-r-stone-600 align-bottom pb-3 ${head}`}
            >
              {c.number}
            </th>
            <th scope="colgroup" colSpan={purchase.length} className={`sticky top-0 z-10 h-9 ${head}`}>
              <span className="sticky left-36">{c.purchase}</span>
            </th>
            <th scope="colgroup" colSpan={sale.length} className={`sticky top-0 z-10 h-9 ${head} ${start}`}>
              <span className="sticky left-36">{c.sale}</span>
            </th>
            <th
              scope="col"
              rowSpan={2}
              className={`sticky top-0 z-10 align-bottom pb-3 whitespace-nowrap ${head} ${start}`}
            >
              {c.tags}
            </th>
          </tr>
          <tr>
            {purchase.map((label) => column(label, false))}
            {sale.map((label, i) => column(label, i === 0))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </tbody>
      </table>
    </section>
  )
}

const link = 'underline underline-offset-4'

function Row({ row: { item, purchase: p, sale: s } }: { row: TableRow }) {
  const { t, money, day } = useI18n()
  const text = (value: ReactNode) => value || '–'
  const amount = (cents: number | null | undefined) =>
    cents === null || cents === undefined ? '–' : money(cents)
  return (
    <tr>
      <th
        scope="row"
        className={`sticky left-0 z-[5] border-r border-r-stone-300 dark:border-r-stone-600 bg-white text-left font-medium whitespace-nowrap tabular-nums dark:bg-stone-800 ${cell}`}
      >
        <Link to="/items/$id" params={{ id: item.id }} className={link}>
          {item.number}
        </Link>
      </th>
      <td className={`whitespace-nowrap ${cell}`}>
        {p ? (
          <Link to="/purchases/$id" params={{ id: p.id }} className={link}>
            {day(p.orderedOn)}
          </Link>
        ) : (
          '–'
        )}
      </td>
      <td className={`whitespace-nowrap ${cell}`}>{text(p?.receivedOn && day(p.receivedOn))}</td>
      <td className={`whitespace-nowrap ${cell}`}>
        {p ? t.sources[p.source] : text(item.noPurchase && t.noPurchaseReasons[item.noPurchase])}
      </td>
      <td className={`max-w-56 min-w-32 break-words ${cell}`}>{text(p?.supplierName)}</td>
      <td className={`max-w-64 min-w-40 break-words whitespace-pre-line ${cell}`}>
        {text(p?.supplierAddress)}
      </td>
      <td className={`max-w-56 break-words ${cell}`}>{text(p?.supplierUsername)}</td>
      <td className={`max-w-48 ${cell}`}>{text(p && t.vatTypes[p.supplierVatType])}</td>
      <td className={`max-w-80 min-w-56 break-words ${cell}`}>
        <span className="font-medium">{item.title}</span>
        {item.description && (
          <span className={`line-clamp-3 whitespace-pre-line ${muted}`}>{item.description}</span>
        )}
      </td>
      <td className={`max-w-56 break-words ${cell}`}>{text(p?.externalId)}</td>
      <td className={cell}>
        <Proofs files={p?.files ?? []} />
      </td>
      <td className={`max-w-48 ${cell}`}>{text(p?.paymentMethod && t.paymentMethods[p.paymentMethod])}</td>
      <td className={`${numeric} ${cell}`}>
        {amount(p?.goodsCents)}
        {p?.refundCents ? (
          <span className={`block ${muted}`}>
            {t.refund} {money(p.refundCents)}
          </span>
        ) : null}
      </td>
      <td className={`${numeric} ${cell}`}>{amount(p?.shippingCents)}</td>
      <td className={`${numeric} ${cell}`}>{amount(p?.feeCents)}</td>
      <td className={`${numeric} ${cell}`}>{amount(p?.otherCents)}</td>
      <td className={`whitespace-nowrap ${cell} ${start}`}>
        {s?.soldOn ? (
          <Link to="/sales/$id" params={{ id: s.id }} className={link}>
            {day(s.soldOn)}
          </Link>
        ) : (
          '–'
        )}
      </td>
      <td className={cell}>
        <Proofs files={s?.files ?? []} />
      </td>
      <td className={`${numeric} ${cell}`}>{amount(s?.priceCents)}</td>
      <td className={`${cell} ${start}`}>
        <span className="flex w-72 flex-wrap gap-1">
          {p && (
            <Badge status={p.status === 'received' ? 'completed' : p.status}>
              {t.columns.purchase}: {t.purchaseStatuses[p.status]}
            </Badge>
          )}
          {s && (
            <Badge status={s.status}>
              {t.columns.sale}: {t.saleStatuses[s.status]}
            </Badge>
          )}
          <PrivateBadge scope={item.scope} />
          {item.noPurchase && <Badge status="private">{t.noPurchaseBadge}</Badge>}
          {p?.missing.map((gap) => (
            <Badge key={gap} status="missing">
              {t.missing[gap]}
            </Badge>
          ))}
          {item.scope === 'business' && !p && !item.noPurchase && (
            <Badge status="missing">{t.missing.purchase}</Badge>
          )}
          {s?.hasLabel && s.status === 'send_pending' && (
            <Badge status="offered">{t.kinds.shipping_label}</Badge>
          )}
        </span>
      </td>
    </tr>
  )
}

/** Links to the files. They open in a new tab, so that the place in the table is kept. */
function Proofs({ files }: { files: ProofFile[] }) {
  const { t } = useI18n()
  if (files.length === 0) return '–'
  return (
    <ul className="space-y-1">
      {files.map((file) => (
        <li key={file.id}>
          <a
            href={`/api/v1/attachments/${file.id}/file`}
            target="_blank"
            rel="noreferrer"
            title={file.name}
            className={`inline-flex items-center gap-1 whitespace-nowrap ${link}`}
          >
            {t.kinds[file.kind]}
            <ExternalLink size={14} aria-label={t.newTab} />
          </a>
        </li>
      ))}
    </ul>
  )
}
