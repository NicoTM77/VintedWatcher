import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import { api, queries } from '../api.ts'
import { deviceName } from '../device.ts'
import { useI18n } from '../i18n.tsx'
import { Card } from '../ui.tsx'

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

export function OverviewPage() {
  const { t } = useI18n()
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.overview}</h1>
      <LoginNotice />
      <Card title={t.hello}>
        <p className="max-w-prose text-stone-600 dark:text-stone-300">{t.emptyText}</p>
      </Card>
    </div>
  )
}
