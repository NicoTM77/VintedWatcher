import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { BackupRun, BackupStatus } from '@vw/shared'
import { DatabaseBackup, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Facts, muted } from '../records/common.tsx'
import { Button, Card, Dialog, ErrorText, LoadError, Loading } from '../ui.tsx'
import { RestoreDialog } from './restore.tsx'
import { ChangeError } from './second-factor.tsx'

/** Shown on the overview only while something is wrong with the backups. */
export function BackupNotice() {
  const { t } = useI18n()
  const { data } = useQuery(queries.backup)
  if (!data?.warning || data.running) return null
  return (
    <section
      aria-label={t.backup.title}
      className="flex gap-3 rounded-xl border border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
    >
      <DatabaseBackup className="mt-0.5 shrink-0" size={20} aria-hidden />
      <div>
        <p className="font-medium">{t.backup.warnings[data.warning]}</p>
        <Link to="/settings" className="inline-flex min-h-11 items-center font-medium underline">
          {t.backup.toSettings}
        </Link>
      </div>
    </section>
  )
}

/** Without a total it only shows that something is happening. */
export function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
      {total === 0 ? (
        <div className="h-full w-1/3 animate-slide rounded-full bg-orange-700 dark:bg-orange-400" />
      ) : (
        <div
          className="h-full rounded-full bg-orange-700 dark:bg-orange-400"
          style={{ width: `${(done / total) * 100}%` }}
        />
      )}
    </div>
  )
}

function Copies({ copies, foreign }: { copies: string[]; foreign: boolean }) {
  const { t, dateTime } = useI18n()
  const [chosen, setChosen] = useState<string | null>(null)
  const download = useMutation({
    mutationFn: async (copy: string) => {
      await api.checkDownload(copy)
      window.location.assign(api.backupUrl(copy))
    },
  })
  const look = 'inline-flex min-h-11 items-center font-medium underline'
  return (
    <details open={foreign}>
      <summary className="cursor-pointer font-medium">
        {t.backup.copies} ({copies.length})
      </summary>
      <p className={`mt-2 ${muted}`}>{t.backup.copiesHint}</p>
      <ul className="mt-2 divide-y divide-stone-200 dark:divide-stone-700">
        {copies.map((copy) => (
          <li key={copy} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
            <span>{dateTime(copy)}</span>
            <span className="flex gap-4">
              <button
                type="button"
                className={look}
                disabled={download.isPending}
                onClick={() => download.mutate(copy)}
              >
                {t.backup.download}
              </button>
              <button type="button" className={look} onClick={() => setChosen(copy)}>
                {t.backup.restore}
              </button>
            </span>
          </li>
        ))}
      </ul>
      <ChangeError error={download.error} />
      {chosen && <RestoreDialog copy={chosen} foreign={foreign} onClose={() => setChosen(null)} />}
    </details>
  )
}

function Progress({ running }: { running: NonNullable<BackupStatus['running']> }) {
  const { t } = useI18n()
  const { step, done, total } = running
  const text = step === 'database' ? t.backup.savingDatabase : t.backup.savingFiles(done, total)
  return (
    <div className="space-y-2">
      <p role="status" className="flex items-center gap-2 font-medium">
        <LoaderCircle className="shrink-0 animate-spin" size={18} aria-hidden />
        {text}
      </p>
      <ProgressBar done={done} total={total} />
      <p className={muted}>{t.backup.leave}</p>
    </div>
  )
}

function Run({ run }: { run: BackupRun }) {
  const { t, dateTime } = useI18n()
  const details = [
    run.error ? t.backup.errors[run.error](run.filesDamaged ?? 0) : t.backup.successful,
    run.filesTotal !== null && t.backup.files(run.filesTotal, run.filesCopied ?? 0),
    run.manual ? t.backup.manual : null,
  ]
  return (
    <li className="py-2">
      <p className={run.error ? 'font-medium text-red-800 dark:text-red-300' : 'font-medium'}>
        {dateTime(run.startedAt)}
      </p>
      <p className={muted}>{details.filter(Boolean).join(' · ')}</p>
    </li>
  )
}

export function BackupCard() {
  const { t, dateTime } = useI18n()
  const client = useQueryClient()
  const { data: b, error, refetch } = useQuery(queries.backup)
  const [confirming, setConfirming] = useState(false)
  const refresh = () => {
    setConfirming(false)
    return client.invalidateQueries({ queryKey: queries.backup.queryKey })
  }
  const start = useMutation({ mutationFn: api.runBackup, onSuccess: refresh })
  const setUp = useMutation({ mutationFn: api.setUpBackup, onSuccess: refresh })

  const content = () => {
    if (error) return <LoadError error={error} retry={refetch} />
    if (!b) return <Loading />
    const canSetUp = b.store === 'new' || b.store === 'missing'
    const finished = b.runs.filter((run) => run.finishedAt)
    return (
      <div className="space-y-4">
        {b.store !== 'ready' && <p>{t.backup.stores[b.store]}</p>}
        {b.warning === 'failed' || b.warning === 'late' ? (
          <p className="font-medium text-red-800 dark:text-red-300">{t.backup.warnings[b.warning]}</p>
        ) : null}
        {(b.store === 'ready' || b.store === 'missing') && (
          <Facts
            entries={[
              [t.backup.last, b.lastSuccess ? dateTime(b.lastSuccess) : t.backup.never],
              [t.backup.planned, t.backup.daily(b.time)],
            ]}
          />
        )}
        {b.running ? (
          <Progress running={b.running} />
        ) : canSetUp ? (
          <Button onClick={() => setConfirming(true)}>{t.backup.setUp}</Button>
        ) : (
          b.store === 'ready' && (
            <Button look="secondary" disabled={start.isPending} onClick={() => start.mutate()}>
              {t.backup.now}
            </Button>
          )
        )}
        <ErrorText error={start.error} />
        {b.store === 'ready' && <p className={muted}>{t.backup.hint}</p>}
        {b.copies.length > 0 && !b.running && <Copies copies={b.copies} foreign={b.store === 'foreign'} />}
        {finished.length > 0 && (
          <details>
            <summary className="cursor-pointer font-medium">{t.backup.history}</summary>
            <ul className="mt-2 divide-y divide-stone-200 dark:divide-stone-700">
              {finished.map((run) => (
                <Run key={run.id} run={run} />
              ))}
            </ul>
          </details>
        )}
        {confirming && (
          <Dialog title={t.backup.setUp} onClose={() => setConfirming(false)}>
            <div className="space-y-4">
              <p>{b.store === 'missing' ? t.backup.confirmAgain : t.backup.confirm}</p>
              <ErrorText error={setUp.error} />
              <div className="flex justify-end gap-2">
                <Button look="secondary" onClick={() => setConfirming(false)}>
                  {t.cancel}
                </Button>
                <Button disabled={setUp.isPending} onClick={() => setUp.mutate()}>
                  {t.backup.confirmed}
                </Button>
              </div>
            </div>
          </Dialog>
        )}
      </div>
    )
  }
  return <Card title={t.backup.title}>{content()}</Card>
}
