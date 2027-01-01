import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  redirect,
} from '@tanstack/react-router'
import { LayoutDashboard, type LucideIcon, Settings, TriangleAlert } from 'lucide-react'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiError, queries } from './api.ts'
import { I18nProvider, useI18n } from './i18n.tsx'
import { LoginPage, PasskeyRequiredPage, SetupPage } from './pages/login.tsx'
import { OverviewPage } from './pages/overview.tsx'
import { EnrollPage } from './pages/second-factor.tsx'
import { SettingsPage } from './pages/settings.tsx'
import './styles.css'
import { LoadError, Loading } from './ui.tsx'

function Warnings({ http, no2fa }: { http: boolean; no2fa: boolean }) {
  const { t } = useI18n()
  const texts = [http && t.httpWarning, no2fa && t.no2faWarning].filter(Boolean)
  if (texts.length === 0) return null
  return (
    <div className="flex items-center justify-center gap-2 bg-amber-200 px-4 py-2 text-sm text-amber-950">
      <TriangleAlert size={16} className="shrink-0" aria-hidden />
      <p>{texts.join(' ')}</p>
    </div>
  )
}

function Shell() {
  const { t } = useI18n()
  const items: { to: '/' | '/settings'; label: string; icon: LucideIcon }[] = [
    { to: '/', label: t.overview, icon: LayoutDashboard },
    { to: '/settings', label: t.settings, icon: Settings },
  ]
  return (
    <div className="mx-auto max-w-5xl md:flex">
      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:flex-col md:gap-1 md:border-0 md:bg-transparent md:p-4 dark:border-stone-700 dark:bg-stone-800 md:dark:bg-transparent">
        <p className="hidden items-center gap-2 px-3 py-2 font-semibold md:mb-3 md:flex">
          <img src="/icon.svg" alt="" className="size-7" />
          VintedWatcher
        </p>
        {items.map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: to === '/' }}
            activeProps={{
              className: 'text-orange-800 md:bg-orange-100 dark:text-orange-300 md:dark:bg-stone-800',
            }}
            inactiveProps={{
              className:
                'text-stone-600 md:hover:bg-stone-100 dark:text-stone-300 md:dark:hover:bg-stone-800',
            }}
            className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-medium md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-3 md:text-base"
          >
            <Icon size={20} aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <main className="min-w-0 flex-1 px-4 pt-6 pb-28 md:pb-10">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}

/** Shows the app only to a complete login. The server enforces the same rules on its own. */
function Gate() {
  const status = useQuery(queries.status)
  const me = useQuery(queries.me)
  const error = status.error ?? me.error
  if (error) return <LoadError error={error} retry={() => Promise.all([status.refetch(), me.refetch()])} />
  if (!status.data || me.data === undefined) return <Loading />

  const page = () => {
    if (status.data.setupRequired) return <SetupPage />
    if (!me.data) return <LoginPage />
    if (me.data.access === 'enroll') return <EnrollPage />
    if (me.data.access === 'second_factor') return <PasskeyRequiredPage />
    return <Shell />
  }
  return (
    <>
      <Warnings http={status.data.insecureHttp} no2fa={!status.data.secondFactorRequired} />
      {page()}
    </>
  )
}

const root = createRootRoute({
  component: Gate,
  notFoundComponent: () => null,
  errorComponent: ({ error, reset }) => <LoadError error={error} retry={reset} />,
})
const routes = [
  createRoute({ getParentRoute: () => root, path: '/', component: OverviewPage }),
  createRoute({ getParentRoute: () => root, path: '/settings', component: SettingsPage }),
  createRoute({
    getParentRoute: () => root,
    path: '$',
    beforeLoad: () => {
      throw redirect({ to: '/' })
    },
  }),
]
const router = createRouter({ routeTree: root.addChildren(routes) })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Answers such as "not allowed" do not change by asking again.
      retry: (count, err) => count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
})

// Browsers offer this only over HTTPS or on localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

const element = document.getElementById('root')
if (!element) throw new Error('root element is missing')
createRoot(element).render(
  <StrictMode>
    <I18nProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nProvider>
  </StrictMode>,
)
