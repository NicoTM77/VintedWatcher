import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react'
import { ApiError } from './api.ts'
import { useI18n } from './i18n.tsx'

const buttonStyles = {
  primary:
    'px-4 bg-orange-800 text-white hover:bg-orange-900 dark:bg-orange-300 dark:text-stone-950 dark:hover:bg-orange-200',
  secondary:
    'px-4 border border-stone-300 bg-white hover:bg-stone-100 dark:border-stone-600 dark:bg-stone-800 dark:hover:bg-stone-700',
  link: 'text-orange-800 underline underline-offset-4 dark:text-orange-300',
}

export function Button({
  look = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof buttonStyles }) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg font-medium disabled:opacity-60 ${buttonStyles[look]} ${className}`}
      {...props}
    />
  )
}

export function Field({
  label,
  hint,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {/* 16 px text keeps iOS from zooming in when the field gets the focus. */}
      <input
        id={id}
        required
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={`min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base dark:border-stone-500 dark:bg-stone-950 ${className}`}
        {...props}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-stone-600 dark:text-stone-400">
          {hint}
        </p>
      )}
    </div>
  )
}

/** Code from an authenticator app, offered for autofill by iOS and Android. */
export function CodeField(props: InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useI18n()
  return (
    <Field
      label={t.code}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
      className="text-center font-mono text-xl tracking-[0.4em]"
      {...props}
    />
  )
}

const passkeyErrors: Record<string, string> = {
  NotAllowedError: 'PASSKEY_CANCELLED',
  AbortError: 'PASSKEY_CANCELLED',
  InvalidStateError: 'PASSKEY_EXISTS',
}

export function ErrorText({ error }: { error: unknown }) {
  const { t } = useI18n()
  if (!error) return null
  const code =
    error instanceof ApiError ? error.code : error instanceof Error ? passkeyErrors[error.name] : undefined
  return (
    <p
      role="alert"
      className="rounded-lg bg-red-100 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-200"
    >
      {t.errors[code ?? ''] ?? t.errors.OTHER}
    </p>
  )
}

export function Card({
  title,
  action,
  children,
}: {
  title?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 sm:p-5 dark:border-stone-700 dark:bg-stone-800">
      {title && (
        <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl bg-white p-5 text-stone-900 backdrop:bg-black/50 dark:bg-stone-800 dark:text-stone-100"
    >
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  )
}

export function Loading() {
  const { t } = useI18n()
  return <p className="p-6 text-center text-stone-600 dark:text-stone-400">{t.loading}</p>
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useI18n()
  return (
    <div className="space-y-3 p-4">
      <ErrorText error={error} />
      <Button look="secondary" onClick={retry}>
        {t.retry}
      </Button>
    </div>
  )
}
