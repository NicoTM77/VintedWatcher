import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { RestoreStatus } from '@vw/shared'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { muted } from '../records/common.tsx'
import { Button, Card, Dialog } from '../ui.tsx'
import { ProgressBar } from './backup.tsx'
import { ChangeError } from './second-factor.tsx'

/** Asks before everything is replaced. */
export function RestoreDialog({
  copy,
  foreign,
  onClose,
}: {
  copy: string
  foreign: boolean
  onClose: () => void
}) {
  const { t, dateTime } = useI18n()
  const client = useQueryClient()
  const [understood, setUnderstood] = useState(false)
  const start = useMutation({
    mutationFn: api.restoreBackup,
    onSuccess: (answer) => client.setQueryData(queries.restore.queryKey, answer),
  })
  return (
    <Dialog title={t.backup.restoreTitle(dateTime(copy))} onClose={onClose}>
      <div className="space-y-4">
        <p>{t.backup.restoreText}</p>
        <p>{foreign ? t.backup.restoreForeign : t.backup.restoreSafety}</p>
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input
            type="checkbox"
            className="size-5 accent-orange-700"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          {t.backup.understood}
        </label>
        <ChangeError error={start.error} />
        <div className="flex justify-end gap-2">
          <Button look="secondary" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button disabled={!understood || start.isPending} onClick={() => start.mutate(copy)}>
            {t.backup.restore}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

const steps = ['safety', 'database', 'files'] as const

/** Takes the place of the whole app until the restore is finished and its result was read. */
export function RestorePage({ restore: r }: { restore: RestoreStatus }) {
  const { t, dateTime } = useI18n()
  const now = steps.indexOf(r.step)
  if (r.active)
    return (
      <main className="mx-auto max-w-md p-4 pt-10">
        <Card title={t.backup.restoringTitle(dateTime(r.copy))}>
          <div className="space-y-4">
            <ol className="space-y-2">
              {steps.map((step, i) => (
                <li
                  key={step}
                  aria-current={i === now ? 'step' : undefined}
                  className={i === now ? 'font-medium' : muted}
                >
                  {i < now ? '✓ ' : ''}
                  {t.backup.steps[step]}
                  {i === now && r.total > 0 && ` (${t.backup.fileCount(r.done, r.total)})`}
                </li>
              ))}
            </ol>
            <ProgressBar done={r.done} total={r.total} />
            <p role="status" className={muted}>
              {t.backup.restoringHint}
            </p>
          </div>
        </Card>
      </main>
    )
  const Icon = r.error || r.filesLost > 0 ? TriangleAlert : CircleCheck
  return (
    <main className="mx-auto max-w-md p-4 pt-10">
      <Card title={r.error ? t.backup.restoreFailed : t.backup.restored}>
        <div className="space-y-4">
          <p role="status" className="flex gap-3">
            <Icon className="mt-0.5 shrink-0" size={20} aria-hidden />
            <span>{r.error ? t.backup.restoreErrors[r.error] : t.backup.restoredText(dateTime(r.copy))}</span>
          </p>
          {r.filesLost > 0 && <p>{t.backup.filesLost(r.filesLost)}</p>}
          {/* Loads the app again, so that nothing of the old state stays on the screen. */}
          <Button onClick={() => window.location.assign('/')}>{t.backup.goOn}</Button>
        </div>
      </Card>
    </main>
  )
}
