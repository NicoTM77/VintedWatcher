import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@vw/shared'
import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, CodeField, ErrorText, Field } from '../ui.tsx'
import { AuthFrame } from './frame.tsx'

/** Everything depends on who is signed in, so a login or logout starts with empty data. */
export function useSessionChanged() {
  const client = useQueryClient()
  return () => client.resetQueries()
}

export function SetupPage() {
  const { t } = useI18n()
  const changed = useSessionChanged()
  const setup = useMutation({
    mutationFn: async (form: FormData) => {
      const input = {
        code: String(form.get('code')),
        email: String(form.get('email')),
        password: String(form.get('password')),
      }
      await api.setup(input)
      await api.signIn(input.email, input.password)
    },
    onSuccess: changed,
  })
  return (
    <AuthFrame title={t.setupTitle} text={t.setupText}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          setup.mutate(new FormData(e.currentTarget))
        }}
      >
        <Field
          name="code"
          label={t.setupCode}
          autoComplete="off"
          autoCapitalize="characters"
          className="font-mono"
        />
        <Field name="email" label={t.email} type="email" autoComplete="username" />
        <Field
          name="password"
          label={t.password}
          hint={t.passwordHint}
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
        />
        <ErrorText error={setup.error} />
        <Button type="submit" className="w-full" disabled={setup.isPending}>
          {t.setupSubmit}
        </Button>
      </form>
    </AuthFrame>
  )
}

function PasskeyButton() {
  const { t } = useI18n()
  const changed = useSessionChanged()
  const signIn = useMutation({ mutationFn: api.signInWithPasskey, onSuccess: changed })
  return (
    <div className="space-y-3">
      <Button className="w-full" onClick={() => signIn.mutate()} disabled={signIn.isPending}>
        <KeyRound size={18} aria-hidden />
        {t.signInPasskey}
      </Button>
      <ErrorText error={signIn.error} />
    </div>
  )
}

export function LoginPage() {
  const { t } = useI18n()
  const { data: status } = useSuspenseQuery(queries.status)
  const [needsCode, setNeedsCode] = useState(false)
  const changed = useSessionChanged()
  const signIn = useMutation({
    mutationFn: (form: FormData) => api.signIn(String(form.get('email')), String(form.get('password'))),
    onSuccess: (result) => (result.twoFactorRedirect ? setNeedsCode(true) : changed()),
  })
  if (needsCode) return <CodePage onStartOver={() => setNeedsCode(false)} />
  return (
    <AuthFrame title={t.signInTitle}>
      {status.passkeysAvailable && (
        <>
          <PasskeyButton />
          <div className="flex items-center gap-3 text-sm text-stone-600 before:h-px before:flex-1 before:bg-stone-300 after:h-px after:flex-1 after:bg-stone-300 dark:text-stone-400 dark:before:bg-stone-600 dark:after:bg-stone-600">
            {t.or}
          </div>
        </>
      )}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          signIn.mutate(new FormData(e.currentTarget))
        }}
      >
        <Field name="email" label={t.email} type="email" autoComplete="username" />
        <Field name="password" label={t.password} type="password" autoComplete="current-password" />
        <ErrorText error={signIn.error} />
        <Button
          type="submit"
          look={status.passkeysAvailable ? 'secondary' : 'primary'}
          className="w-full"
          disabled={signIn.isPending}
        >
          {t.signIn}
        </Button>
      </form>
    </AuthFrame>
  )
}

function CodePage({ onStartOver }: { onStartOver: () => void }) {
  const { t } = useI18n()
  const [recovery, setRecovery] = useState(false)
  const changed = useSessionChanged()
  const verify = useMutation({
    mutationFn: (code: string) => (recovery ? api.verifyRecoveryCode(code) : api.verifyTotp(code)),
    onSuccess: changed,
  })
  return (
    <AuthFrame title={t.codeTitle} text={recovery ? t.recoveryText : t.codeText}>
      <form
        key={String(recovery)}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          verify.mutate(String(new FormData(e.currentTarget).get('code')).trim())
        }}
      >
        {recovery ? (
          <Field name="code" label={t.recoveryCode} autoComplete="off" autoFocus className="font-mono" />
        ) : (
          <CodeField name="code" autoFocus />
        )}
        <ErrorText error={verify.error} />
        <Button type="submit" className="w-full" disabled={verify.isPending}>
          {t.signIn}
        </Button>
      </form>
      <div className="flex flex-wrap gap-x-2">
        <Button
          look="link"
          onClick={() => {
            verify.reset()
            setRecovery(!recovery)
          }}
        >
          {recovery ? t.useApp : t.useRecovery}
        </Button>
        <Button look="link" className="ml-auto" onClick={onStartOver}>
          {t.startOver}
        </Button>
      </div>
    </AuthFrame>
  )
}

/** Shown when the password was right, but the account has a passkey that was not used. */
export function PasskeyRequiredPage() {
  const { t } = useI18n()
  const { data: status } = useSuspenseQuery(queries.status)
  const changed = useSessionChanged()
  const signOut = useMutation({ mutationFn: api.signOut, onSuccess: changed })
  return (
    <AuthFrame title={t.codeTitle} text={status.passkeysAvailable ? t.passkeyNeeded : t.passkeyNeedsHttps}>
      {status.passkeysAvailable && <PasskeyButton />}
      <Button look="secondary" onClick={() => signOut.mutate()}>
        {t.startOver}
      </Button>
    </AuthFrame>
  )
}
