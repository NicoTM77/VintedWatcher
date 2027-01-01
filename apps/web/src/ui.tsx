import { parseCents } from '@vw/shared'
import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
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

export const buttonClass = (look: keyof typeof buttonStyles) =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg font-medium disabled:opacity-60 ${buttonStyles[look]}`

export function Button({
  look = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof buttonStyles }) {
  return <button type="button" className={`${buttonClass(look)} ${className}`} {...props} />
}

export function Field({
  label,
  hint,
  className = '',
  ...props
}: ComponentProps<'input'> & { label: string; hint?: string }) {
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

const control =
  'min-h-11 w-full rounded-lg border border-stone-400 bg-white px-3 text-base dark:border-stone-500 dark:bg-stone-950'

export function SelectField({
  label,
  options,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; options: Record<string, string> }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <select id={id} className={control} {...props}>
        {Object.entries(options).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

export function TextArea({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <textarea id={id} rows={3} className={`${control} py-2`} {...props} />
    </div>
  )
}

/** Amount in euros. The browser shows the message if it cannot be read. */
export function MoneyField(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & {
    label: string
    hint?: string
    value: string
  },
) {
  const { t, moneyInput } = useI18n()
  const cents = parseCents(props.value)
  const invalid = props.value.trim() !== '' && cents === null
  return (
    <Field
      inputMode="decimal"
      autoComplete="off"
      placeholder={moneyInput(0)}
      required={false}
      className="text-right tabular-nums"
      ref={(el: HTMLInputElement | null) => el?.setCustomValidity(invalid ? t.moneyInvalid : '')}
      {...props}
    />
  )
}

/** A choice between a few options that are all visible. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Partial<Record<T, string>>
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <div className="flex rounded-lg border border-stone-400 p-0.5 dark:border-stone-500">
        {(Object.entries(options) as [T, string][]).map(([key, text]) => (
          <label
            key={key}
            className="flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-md px-2 text-center text-sm font-medium has-checked:bg-orange-800 has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-orange-700 dark:has-checked:bg-orange-300 dark:has-checked:text-stone-950"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === key}
              onChange={() => onChange(key)}
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Checkbox({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-orange-800 dark:accent-orange-300"
        {...props}
      />
      <span>
        {label}
        {hint && <span className="block text-sm text-stone-600 dark:text-stone-400">{hint}</span>}
      </span>
    </label>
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
    typeof error === 'string'
      ? error
      : error instanceof ApiError
        ? error.code
        : error instanceof Error
          ? passkeyErrors[error.name]
          : undefined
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
