import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  redirect,
  useRouterState,
} from '@tanstack/react-router'
import {
  type ExpenseCategory,
  expenseCategories,
  type ItemState,
  itemStates,
  type PurchaseGap,
  type PurchaseStatus,
  purchaseGaps,
  purchaseStatuses,
  type SaleGap,
  type SaleStatus,
  type Scope,
  saleGaps,
  saleStatuses,
  scopes,
} from '@vw/shared'
import {
  LayoutDashboard,
  type LucideIcon,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Store,
  Table2,
  TriangleAlert,
} from 'lucide-react'
import { StrictMode, Suspense, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ApiError, queries } from './api.ts'
import { I18nProvider, useI18n } from './i18n.tsx'
import { prepareApp, UpdateNotice } from './install.tsx'
import { LoginPage, PasskeyRequiredPage, SetupPage } from './pages/login.tsx'
import { OverviewPage } from './pages/overview.tsx'
import { RestorePage } from './pages/restore.tsx'
import { EnrollPage } from './pages/second-factor.tsx'
import { SettingsPage } from './pages/settings.tsx'
import { EditExpensePage, ExpensePage, ExpensesPage, NewExpensePage } from './records/expenses.tsx'
import { EditItemPage, ItemPage, ItemsPage, NewItemPage } from './records/items.tsx'
import { EditPurchasePage, NewPurchasePage, PurchasePage, PurchasesPage } from './records/purchases.tsx'
import { EditSalePage, NewSalePage, SalePage, SalesPage } from './records/sales.tsx'
import { TablePage } from './records/table.tsx'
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
  // The table needs all the room there is.
  const wide = useRouterState({ select: (s) => s.location.pathname === '/table' })
  const items: {
    to: '/' | '/purchases' | '/items' | '/sales' | '/expenses' | '/table' | '/settings'
    label: string
    icon: LucideIcon
    /** A phone has no room for it. There it is reached from the overview. */
    wideOnly?: true
  }[] = [
    { to: '/', label: t.overview, icon: LayoutDashboard },
    { to: '/table', label: t.table, icon: Table2 },
    { to: '/purchases', label: t.purchases, icon: ShoppingCart },
    { to: '/items', label: t.items, icon: Package },
    { to: '/sales', label: t.sales, icon: Store },
    { to: '/expenses', label: t.expenses.title, icon: ReceiptText },
    { to: '/settings', label: t.settings, icon: Settings, wideOnly: true },
  ]
  return (
    <div className={`mx-auto md:flex ${wide ? '' : 'max-w-5xl'}`}>
      <nav className="fixed inset-x-0 bottom-0 z-10 flex border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:flex-col md:gap-1 md:border-0 md:bg-transparent md:p-4 dark:border-stone-700 dark:bg-stone-800 md:dark:bg-transparent">
        <p className="hidden items-center gap-2 px-3 py-2 font-semibold md:mb-3 md:flex">
          <img src="/icon.svg" alt="" className="size-7" />
          VintedWatcher
        </p>
        {items.map(({ to, label, icon: Icon, wideOnly }) => (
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
            className={`${wideOnly ? 'hidden md:flex' : 'flex'} min-h-14 flex-auto flex-col items-center justify-center gap-0.5 rounded-lg text-[0.6875rem] font-medium md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:px-3 md:text-base`}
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

type ExpenseFilters = {
  q?: string | undefined
  category?: ExpenseCategory | undefined
  year?: number | undefined
  missing?: 'receipt' | undefined
}
type PurchaseFilters = {
  q?: string | undefined
  status?: PurchaseStatus | undefined
  missing?: PurchaseGap | undefined
}
type ItemFilters = { q?: string | undefined; state?: ItemState | undefined; scope?: Scope | undefined }
type SaleFilters = {
  q?: string | undefined
  status?: SaleStatus | undefined
  scope?: Scope | undefined
  missing?: SaleGap | undefined
}

/** Shows the app only to a complete login. The server enforces the same rules on its own. */
function Gate() {
  const status = useQuery(queries.status)
  const me = useQuery(queries.me)
  const { data } = useQuery(queries.restore)
  const restore = data?.restore
  // The result stays on the screen only where the work was watched.
  const [watched, setWatched] = useState(false)
  if (restore?.active && !watched) setWatched(true)
  if (restore && (restore.active || watched)) return <RestorePage restore={restore} />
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
      <UpdateNotice />
      {page()}
    </>
  )
}

const root = createRootRoute({
  component: Gate,
  notFoundComponent: () => null,
  errorComponent: ({ error, reset }) => <LoadError error={error} retry={reset} />,
})

/** Takes known filters from the address and ignores everything else. */
const oneOf = <T extends string>(values: readonly T[], value: unknown) => values.find((v) => v === value)
const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined
type Search = Record<string, unknown>
/** The form starts with the link of a listing. */
const startWithLink = (s: Search): { link?: true } => (s.link === true ? { link: true } : {})
/** Everything but the photo of the listing was saved. */
const photoNotice = (s: Search): { photo?: 'missing' } => (s.photo === 'missing' ? { photo: 'missing' } : {})

const routes = [
  createRoute({
    getParentRoute: () => root,
    path: '/purchases',
    component: PurchasesPage,
    validateSearch: (s: Search): PurchaseFilters => ({
      q: text(s.q),
      status: oneOf(purchaseStatuses, s.status),
      missing: oneOf(purchaseGaps, s.missing),
    }),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/purchases/new',
    component: NewPurchasePage,
    validateSearch: startWithLink,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/purchases/$id',
    component: PurchasePage,
    validateSearch: photoNotice,
  }),
  createRoute({ getParentRoute: () => root, path: '/purchases/$id/edit', component: EditPurchasePage }),
  createRoute({
    getParentRoute: () => root,
    path: '/items',
    component: ItemsPage,
    validateSearch: (s: Search): ItemFilters => ({
      q: text(s.q),
      state: oneOf(itemStates, s.state),
      scope: oneOf(scopes, s.scope),
    }),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/table',
    component: TablePage,
    validateSearch: (s: Search): ItemFilters => ({
      q: text(s.q),
      state: oneOf(itemStates, s.state),
      scope: oneOf(scopes, s.scope),
    }),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/expenses',
    component: ExpensesPage,
    validateSearch: (s: Search): ExpenseFilters => ({
      q: text(s.q),
      category: oneOf(expenseCategories, s.category),
      year: typeof s.year === 'number' ? s.year : undefined,
      missing: oneOf(['receipt'] as const, s.missing),
    }),
  }),
  createRoute({ getParentRoute: () => root, path: '/expenses/new', component: NewExpensePage }),
  createRoute({ getParentRoute: () => root, path: '/expenses/$id', component: ExpensePage }),
  createRoute({ getParentRoute: () => root, path: '/expenses/$id/edit', component: EditExpensePage }),
  createRoute({ getParentRoute: () => root, path: '/items/new', component: NewItemPage }),
  createRoute({ getParentRoute: () => root, path: '/items/$id', component: ItemPage }),
  createRoute({ getParentRoute: () => root, path: '/items/$id/edit', component: EditItemPage }),
  createRoute({
    getParentRoute: () => root,
    path: '/sales',
    component: SalesPage,
    validateSearch: (s: Search): SaleFilters => ({
      q: text(s.q),
      status: oneOf(saleStatuses, s.status),
      scope: oneOf(scopes, s.scope),
      missing: oneOf(saleGaps, s.missing),
    }),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/sales/new',
    component: NewSalePage,
    validateSearch: (s: Search): { item?: string | undefined } => ({ item: text(s.item) }),
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/sales/$id',
    component: SalePage,
    validateSearch: photoNotice,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/sales/$id/edit',
    component: EditSalePage,
    validateSearch: startWithLink,
  }),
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

prepareApp()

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
