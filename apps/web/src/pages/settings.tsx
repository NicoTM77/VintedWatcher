import { useInfiniteQuery, useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, type SessionInfo } from '@vw/shared'
import { useState } from 'react'
import { api, fetchHistory, HISTORY_PAGE, type PasskeyInfo, queries } from '../api.ts'
import { deviceName } from '../device.ts'
import { useI18n } from '../i18n.tsx'
import { InstallCard } from '../install.tsx'
import { SalesAccounts } from '../records/accounts.tsx'
import { Button, Card, Dialog, ErrorText, Field, LoadError, Loading } from '../ui.tsx'
import { BackupCard } from './backup.tsx'
import { LanguageSelect } from './frame.tsx'
import { useSessionChanged } from './login.tsx'
import { ChangeError, PasskeyAdd, PasswordForm, RecoveryCodes, TotpSetup } from './second-factor.tsx'

const muted = 'text-sm text-stone-600 dark:text-stone-400'

function Passkeys() {
  const { t, dateTime } = useI18n()
  const client = useQueryClient()
  const { data: passkeys } = useSuspenseQuery(queries.passkeys)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<PasskeyInfo | null>(null)
  const refresh = () => {
    setAdding(false)
    setRemoving(null)
    return client.invalidateQueries()
  }
  const remove = useMutation({ mutationFn: api.deletePasskey, onSuccess: refresh })
  return (
    <Card
      title={t.passkeys}
      action={
        <Button look="secondary" onClick={() => setAdding(true)}>
          {t.passkeyAdd}
        </Button>
      }
    >
      {passkeys.length === 0 && <p className={muted}>{t.passkeyNone}</p>}
      <ul className="divide-y divide-stone-200 dark:divide-stone-700">
        {passkeys.map((passkey) => (
          <li key={passkey.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{passkey.name || t.passkeyUnnamed}</p>
              <p className={muted}>{dateTime(passkey.createdAt)}</p>
            </div>
            <Button look="link" onClick={() => setRemoving(passkey)}>
              {t.remove}
            </Button>
          </li>
        ))}
      </ul>
      {adding && (
        <Dialog title={t.passkeyAdd} onClose={() => setAdding(false)}>
          <PasskeyAdd onDone={refresh} />
        </Dialog>
      )}
      {removing && (
        <Dialog
          title={removing.name || t.passkeyUnnamed}
          onClose={() => {
            setRemoving(null)
            remove.reset()
          }}
        >
          <div className="space-y-4">
            <p>{t.passkeyRemoveConfirm}</p>
            <ChangeError error={remove.error} />
            <div className="flex justify-end gap-2">
              <Button look="secondary" onClick={() => setRemoving(null)}>
                {t.cancel}
              </Button>
              <Button disabled={remove.isPending} onClick={() => remove.mutate(removing.id)}>
                {t.remove}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </Card>
  )
}

function RecoveryRenewal({ onDone }: { onDone: () => void }) {
  const renew = useMutation({ mutationFn: api.newRecoveryCodes })
  if (renew.data) return <RecoveryCodes codes={renew.data.backupCodes} onDone={onDone} />
  return <PasswordForm error={renew.error} pending={renew.isPending} onSubmit={(p) => renew.mutate(p)} />
}

function TotpDisable({ onDone }: { onDone: () => void }) {
  const disable = useMutation({ mutationFn: api.disableTotp, onSuccess: onDone })
  return (
    <PasswordForm error={disable.error} pending={disable.isPending} onSubmit={(p) => disable.mutate(p)} />
  )
}

function Totp() {
  const { t } = useI18n()
  const client = useQueryClient()
  const { data: me } = useSuspenseQuery(queries.me)
  const [dialog, setDialog] = useState<'setup' | 'disable' | 'codes' | null>(null)
  const done = () => {
    setDialog(null)
    return client.invalidateQueries()
  }
  const on = me?.totpEnabled
  const titles = { setup: t.totpSetup, disable: t.totpDisable, codes: t.recoveryNew }
  return (
    <Card title={t.totp} action={<span className={muted}>{on ? t.totpOn : t.totpOff}</span>}>
      <p className={`mb-3 ${muted}`}>{t.totpText}</p>
      <div className="flex flex-wrap gap-2">
        {on ? (
          <>
            <Button look="secondary" onClick={() => setDialog('codes')}>
              {t.recoveryNew}
            </Button>
            <Button look="secondary" onClick={() => setDialog('disable')}>
              {t.totpDisable}
            </Button>
          </>
        ) : (
          <Button look="secondary" onClick={() => setDialog('setup')}>
            {t.totpSetup}
          </Button>
        )}
      </div>
      {dialog && (
        <Dialog title={titles[dialog]} onClose={done}>
          {dialog === 'setup' && <TotpSetup onDone={done} />}
          {dialog === 'disable' && <TotpDisable onDone={done} />}
          {dialog === 'codes' && <RecoveryRenewal onDone={done} />}
        </Dialog>
      )}
    </Card>
  )
}

function ChangePassword() {
  const { t } = useI18n()
  const client = useQueryClient()
  const change = useMutation({
    mutationFn: (form: FormData) => api.changePassword(String(form.get('current')), String(form.get('new'))),
    onSuccess: () => client.invalidateQueries(),
  })
  return (
    <Card title={t.changePassword}>
      {change.isSuccess ? (
        <p role="status">{t.passwordChanged}</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            change.mutate(new FormData(e.currentTarget))
          }}
        >
          <Field name="current" label={t.currentPassword} type="password" autoComplete="current-password" />
          <Field
            name="new"
            label={t.newPassword}
            hint={t.passwordHint}
            type="password"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
          />
          <ChangeError error={change.error} />
          <Button type="submit" look="secondary" disabled={change.isPending}>
            {t.changePassword}
          </Button>
        </form>
      )}
    </Card>
  )
}

function Sessions() {
  const { t, dateTime } = useI18n()
  const client = useQueryClient()
  const { data: sessions } = useSuspenseQuery(queries.sessions)
  const end = useMutation({ mutationFn: api.endSession, onSuccess: () => client.invalidateQueries() })
  const details = (s: SessionInfo) =>
    [t.methods[s.method], s.ip, `${t.lastSeen} ${dateTime(s.lastSeenAt)}`].filter(Boolean).join(' · ')
  return (
    <Card
      title={t.sessions}
      action={
        sessions.length > 1 && (
          <Button look="secondary" disabled={end.isPending} onClick={() => end.mutate('others')}>
            {t.endOthers}
          </Button>
        )
      }
    >
      <ul className="divide-y divide-stone-200 dark:divide-stone-700">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-medium">{deviceName(s.userAgent) ?? t.unknownDevice}</p>
              <p className={muted}>{details(s)}</p>
            </div>
            {s.current ? (
              <span className="shrink-0 text-sm font-medium">{t.thisDevice}</span>
            ) : (
              <Button look="link" disabled={end.isPending} onClick={() => end.mutate(s.id)}>
                {t.endSession}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorText error={end.error} />
    </Card>
  )
}

function History() {
  const { t, dateTime } = useI18n()
  const history = useInfiniteQuery({
    queryKey: ['history'],
    queryFn: ({ pageParam }) => fetchHistory(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length < HISTORY_PAGE ? undefined : pages.length * HISTORY_PAGE),
  })
  return (
    <Card title={t.history}>
      {history.isPending && <Loading />}
      {history.isError && <LoadError error={history.error} retry={() => history.refetch()} />}
      <ul className="divide-y divide-stone-200 dark:divide-stone-700">
        {history.data?.pages.flat().map((e) => (
          <li key={e.id} className="py-2">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span
                className={
                  e.type === 'login_failure' ? 'font-medium text-red-800 dark:text-red-300' : 'font-medium'
                }
              >
                {t.events[e.type]}
                {e.newDevice && (
                  <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-xs text-amber-950">
                    {t.newDevice}
                  </span>
                )}
              </span>
              <time dateTime={e.at} className={muted}>
                {dateTime(e.at)}
              </time>
            </p>
            <p className={muted}>
              {[e.method && t.methods[e.method], deviceName(e.userAgent) ?? t.unknownDevice, e.ip]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button look="link" onClick={() => history.fetchNextPage()}>
          {t.historyMore}
        </Button>
      )}
    </Card>
  )
}

export function SettingsPage() {
  const { t } = useI18n()
  const { data: status } = useSuspenseQuery(queries.status)
  const { data: me } = useSuspenseQuery(queries.me)
  const changed = useSessionChanged()
  const navigate = useNavigate()
  const signOut = useMutation({
    mutationFn: api.signOut,
    onSuccess: async () => {
      await navigate({ to: '/' })
      await changed()
    },
  })
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold">{t.settings}</h1>
          <p className={`truncate ${muted}`}>{me?.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSelect />
          <Button look="secondary" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
            {t.signOut}
          </Button>
        </div>
      </div>
      <BackupCard />
      <InstallCard />
      <SalesAccounts />
      {status.passkeysAvailable ? <Passkeys /> : <p className={muted}>{t.passkeyNeedsHttps}</p>}
      <Totp />
      <ChangePassword />
      <Sessions />
      <History />
      <p className={muted}>
        VintedWatcher {status.version} · AGPL-3.0 ·{' '}
        <a
          className="underline"
          href="https://github.com/NicoTM77/VintedWatcher"
          target="_blank"
          rel="noreferrer"
        >
          {t.sourceCode}
        </a>
      </p>
    </div>
  )
}
