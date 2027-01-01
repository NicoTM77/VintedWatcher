import { useSyncExternalStore } from 'react'
import { useI18n } from './i18n.tsx'
import { muted } from './records/common.tsx'
import { Button, Card } from './ui.tsx'

/** Offered by Chrome and Edge. Safari and Firefox do not know it. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>
}

interface State {
  offer: InstallEvent | null
  installed: boolean
  updated: boolean
}
let snapshot: State = { offer: null, installed: false, updated: false }
const listeners = new Set<() => void>()
function change(values: Partial<State>) {
  snapshot = { ...snapshot, ...values }
  for (const listener of listeners) listener()
}
const useInstall = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => snapshot,
  )

/** Runs before the first page is shown, because the browser makes its offer early and only once. */
export function prepareApp() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    change({ offer: event as InstallEvent })
  })
  window.addEventListener('appinstalled', () => change({ offer: null, installed: true }))

  // Browsers allow this only over HTTPS or on localhost.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const worker = navigator.serviceWorker
  // The first one that takes over belongs to this version. Every later one is an update.
  let known = worker.controller !== null
  worker.addEventListener('controllerchange', () => {
    if (known) change({ updated: true })
    known = true
  })
  worker
    .register('/sw.js')
    .then((registration) => {
      // An installed app is often only put aside and never closed, so it looks for updates on return.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {})
      })
    })
    .catch(() => {})
}

/** Never reloads on its own, because that would lose what is being typed. */
export function UpdateNotice() {
  const { t } = useI18n()
  if (!useInstall().updated) return null
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 bg-sky-100 px-4 py-1 text-sm text-sky-950"
    >
      {t.install.update}
      <button type="button" className="min-h-11 font-medium underline" onClick={() => location.reload()}>
        {t.install.reload}
      </button>
    </div>
  )
}

// An iPad calls itself a Mac, but no Mac has a touch screen.
const isApple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

export function InstallCard() {
  const { t } = useI18n()
  const { offer, installed } = useInstall()
  const steps = isApple() ? t.install.ios : /Android/.test(navigator.userAgent) ? t.install.android : null
  // Apple adds the page as an app without HTTPS as well.
  const insecure = !isSecureContext && !isApple()
  const content = () => {
    if (installed || matchMedia('(display-mode: standalone)').matches) return <p>{t.install.installed}</p>
    if (offer) {
      return (
        <Button onClick={() => offer.prompt().finally(() => change({ offer: null }))}>
          {t.install.button}
        </Button>
      )
    }
    if (insecure) return <p>{t.install.insecure}</p>
    if (!steps) return <p>{t.install.other}</p>
    return (
      <>
        <ol className="list-decimal space-y-1 pl-5">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {isApple() && <p className={`mt-3 ${muted}`}>{t.install.iosHint}</p>}
      </>
    )
  }
  return <Card title={t.install.title}>{content()}</Card>
}
