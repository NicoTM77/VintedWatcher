import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { PurchaseGap, SaleGap, SaleStatus } from '@vw/shared'
import { Link2, Settings, ShieldAlert } from 'lucide-react'
import { api, queries } from '../api.ts'
import { deviceName } from '../device.ts'
import { useI18n } from '../i18n.tsx'
import { muted, PageTitle } from '../records/common.tsx'
import { LinkButton } from '../records/links.tsx'
import { YearOverview } from '../records/year.tsx'
import { Card } from '../ui.tsx'
import { BackupNotice } from './backup.tsx'

function LoginNotice() {
  const { t, dateTime } = useI18n()
  const client = useQueryClient()
  const { data } = useSuspenseQuery(queries.notices)
  const acknowledge = useMutation({
    mutationFn: api.acknowledge,
    onSuccess: () => client.invalidateQueries({ queryKey: queries.notices.queryKey }),
  })
  if (data.newDevices.length === 0 && data.failedAttempts === 0) return null
  return (
    <section
      aria-label={t.noticeCheck}
      className="rounded-xl border border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <div className="flex gap-3">
        <ShieldAlert className="mt-0.5 shrink-0" size={20} aria-hidden />
        <div className="space-y-1">
          {data.newDevices.map((event) => (
            <p key={event.id}>
              <span className="font-medium">{t.noticeDevice}:</span>{' '}
              {deviceName(event.userAgent) ?? t.unknownDevice}, {event.ip}, {dateTime(event.at)}
            </p>
          ))}
          {data.failedAttempts > 0 && <p className="font-medium">{t.noticeFailed(data.failedAttempts)}</p>}
          <p className="text-sm">{t.noticeHint}</p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              className="min-h-11 font-medium underline"
              disabled={acknowledge.isPending}
              onClick={() => acknowledge.mutate()}
            >
              {t.noticeOk}
            </button>
            <Link to="/settings" className="inline-flex min-h-11 items-center font-medium underline">
              {t.noticeCheck}
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}

function Task({ n, text, ...target }: { n: number; text: string } & Target) {
  if (n === 0) return null
  return (
    <li>
      <Link {...target} className="flex min-h-12 items-center justify-between gap-3 py-2">
        <span>{text}</span>
        <span className="min-w-8 rounded-full bg-amber-200 px-2 py-0.5 text-center font-semibold text-amber-950 tabular-nums">
          {n}
        </span>
      </Link>
    </li>
  )
}
type Target =
  | { to: '/sales'; search: { status: SaleStatus } | { missing: SaleGap } }
  | { to: '/purchases'; search: { missing: PurchaseGap } }

export function OverviewPage() {
  const { t } = useI18n()
  const { data: o } = useSuspenseQuery(queries.overview)
  const open =
    o.toOffer +
    o.missingPurchase +
    o.missingVat +
    o.toSend +
    o.toComplete +
    o.incoming +
    o.missingReceipt +
    o.missingSupplier +
    o.missingPrice
  return (
    <div className="space-y-4">
      <PageTitle title={t.overview}>
        <Link
          to="/settings"
          aria-label={t.settings}
          className="flex size-11 items-center justify-center rounded-lg text-stone-600 md:hidden dark:text-stone-300"
        >
          <Settings size={22} aria-hidden />
        </Link>
      </PageTitle>
      <LoginNotice />
      <BackupNotice />
      <div className="grid grid-cols-2 gap-3">
        <LinkButton to="/purchases/new">{t.newPurchase}</LinkButton>
        <LinkButton to="/sales/new">{t.newSale}</LinkButton>
        <LinkButton look="secondary" className="col-span-2" to="/purchases/new" search={{ link: true }}>
          <Link2 size={18} aria-hidden />
          {t.byLinkTitle}
        </LinkButton>
      </div>
      <Card title={t.toDo}>
        {open === 0 && <p className={muted}>{t.allDone}</p>}
        <ul className="divide-y divide-stone-200 dark:divide-stone-700">
          <Task n={o.toSend} text={t.tasks.toSend} to="/sales" search={{ status: 'send_pending' }} />
          <Task n={o.toComplete} text={t.tasks.toComplete} to="/sales" search={{ status: 'received' }} />
          <Task n={o.toOffer} text={t.tasks.toOffer} to="/sales" search={{ status: 'draft' }} />
          <Task
            n={o.missingPurchase}
            text={t.tasks.missingPurchase}
            to="/sales"
            search={{ missing: 'purchase' }}
          />
          <Task n={o.missingVat} text={t.tasks.missingVat} to="/sales" search={{ missing: 'vat' }} />
          <Task n={o.incoming} text={t.tasks.incoming} to="/purchases" search={{ missing: 'arrival' }} />
          <Task
            n={o.missingPrice}
            text={t.tasks.missingPrice}
            to="/purchases"
            search={{ missing: 'price' }}
          />
          <Task
            n={o.missingReceipt}
            text={t.tasks.missingReceipt}
            to="/purchases"
            search={{ missing: 'receipt' }}
          />
          <Task
            n={o.missingSupplier}
            text={t.tasks.missingSupplier}
            to="/purchases"
            search={{ missing: 'supplier' }}
          />
        </ul>
      </Card>
      <Card title={t.stock}>
        <dl className="grid grid-cols-2 gap-3">
          {(
            [
              [t.inStock, o.inStock, '/items', { state: 'stock' }],
              [t.offeredNow, o.offered, '/sales', { status: 'offered' }],
            ] as const
          ).map(([label, n, to, search]) => (
            <div key={to}>
              <dt className={muted}>{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                <Link to={to} search={search}>
                  {n}
                </Link>
              </dd>
            </div>
          ))}
        </dl>
      </Card>
      <YearOverview />
    </div>
  )
}
