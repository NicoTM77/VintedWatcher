import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { encode } from 'uqr'
import { ApiError, api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, CodeField, Dialog, ErrorText, Field } from '../ui.tsx'
import { AuthFrame } from './frame.tsx'
import { useSessionChanged } from './login.tsx'

/** Error text, or an explanation with a way to sign in again if the login is too old. */
export function ChangeError({ error }: { error: unknown }) {
  const { t } = useI18n()
  const changed = useSessionChanged()
  const signOut = useMutation({ mutationFn: api.signOut, onSuccess: changed })
  if (!(error instanceof ApiError && (error.code === 'LOGIN_AGAIN' || error.code === 'SESSION_NOT_FRESH'))) {
    return <ErrorText error={error} />
  }
  return (
    <div role="alert" className="space-y-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">
      <p className="font-medium">{t.loginAgainTitle}</p>
      <p>{t.loginAgainText}</p>
      <button type="button" className="min-h-11 font-medium underline" onClick={() => signOut.mutate()}>
        {t.signOut}
      </button>
    </div>
  )
}

export function PasswordForm({
  error,
  pending,
  onSubmit,
  children,
}: {
  error: unknown
  pending: boolean
  onSubmit: (password: string) => void
  children?: ReactNode
}) {
  const { t } = useI18n()
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(String(new FormData(e.currentTarget).get('password')))
      }}
    >
      <p>{t.totpPassword}</p>
      {children}
      <Field name="password" label={t.password} type="password" autoComplete="current-password" autoFocus />
      <ChangeError error={error} />
      <Button type="submit" className="w-full" disabled={pending}>
        {t.next}
      </Button>
    </form>
  )
}

export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-4">
      <p>{t.recoverySave}</p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-stone-100 p-3 font-mono text-sm select-all dark:bg-stone-900">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {/* The clipboard is only available over HTTPS. Selecting the text always works. */}
        {navigator.clipboard && (
          <Button
            look="secondary"
            onClick={() => navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true))}
          >
            {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
            {copied ? t.copied : t.copy}
          </Button>
        )}
        <Button className="grow" onClick={onDone}>
          {t.recoverySaved}
        </Button>
      </div>
    </div>
  )
}

function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 })
  const path = data
    .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join('')
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="mx-auto w-52 rounded-lg bg-white"
      role="img"
      aria-label="QR-Code"
    >
      <path d={path} fill="#000" shapeRendering="crispEdges" />
    </svg>
  )
}

export function TotpSetup({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const [verified, setVerified] = useState(false)
  const enable = useMutation({ mutationFn: api.enableTotp })
  const verify = useMutation({ mutationFn: api.verifyTotp, onSuccess: () => setVerified(true) })

  if (!enable.data) {
    return <PasswordForm error={enable.error} pending={enable.isPending} onSubmit={(p) => enable.mutate(p)} />
  }
  if (verified) return <RecoveryCodes codes={enable.data.backupCodes} onDone={onDone} />
  const secret = new URL(enable.data.totpURI).searchParams.get('secret') ?? ''
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        verify.mutate(String(new FormData(e.currentTarget).get('code')))
      }}
    >
      <p>{t.totpScan}</p>
      <QrCode text={enable.data.totpURI} />
      <p className="text-sm text-stone-600 dark:text-stone-300">
        {t.totpManual}{' '}
        <span
          data-testid="totp-secret"
          className="font-mono break-all text-stone-900 select-all dark:text-stone-100"
        >
          {secret}
        </span>
      </p>
      <CodeField name="code" autoFocus />
      <ChangeError error={verify.error} />
      <Button type="submit" className="w-full" disabled={verify.isPending}>
        {t.next}
      </Button>
    </form>
  )
}

export function PasskeyAdd({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const add = useMutation({ mutationFn: api.addPasskey, onSuccess: onDone })
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        add.mutate(String(new FormData(e.currentTarget).get('name')).trim() || t.passkeyUnnamed)
      }}
    >
      <Field name="name" label={t.passkeyName} required={false} maxLength={60} autoComplete="off" />
      <ChangeError error={add.error} />
      <Button type="submit" className="w-full" disabled={add.isPending}>
        {t.passkeyAdd}
      </Button>
    </form>
  )
}

export function EnrollPage() {
  const { t } = useI18n()
  const { data: status } = useSuspenseQuery(queries.status)
  const client = useQueryClient()
  const [totp, setTotp] = useState(false)
  const done = () => client.resetQueries()
  return (
    <AuthFrame title={t.enrollTitle} text={t.enrollText}>
      {status.passkeysAvailable && (
        <Card title={t.passkey}>
          <p className="mb-4 text-stone-600 dark:text-stone-300">{t.passkeyText}</p>
          <PasskeyAdd onDone={done} />
        </Card>
      )}
      <Card title={t.totp}>
        <p className="mb-4 text-stone-600 dark:text-stone-300">{t.totpText}</p>
        <Button
          look={status.passkeysAvailable ? 'secondary' : 'primary'}
          className="w-full"
          onClick={() => setTotp(true)}
        >
          {t.totpSetup}
        </Button>
      </Card>
      {!status.passkeysAvailable && (
        <p className="text-sm text-stone-600 dark:text-stone-400">{t.passkeyNeedsHttps}</p>
      )}
      {totp && (
        <Dialog title={t.totp} onClose={done}>
          <TotpSetup onDone={done} />
        </Dialog>
      )}
    </AuthFrame>
  )
}
