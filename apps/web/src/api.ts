import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import {
  type AppStatus,
  type AttachmentKind,
  type AttachmentOwner,
  type AuditEntry,
  type AuthEvent,
  type BackupStatus,
  type BuyerDetails,
  type ExpenseCategory,
  type ExpenseDetail,
  type ExpenseInput,
  type ExpensePage,
  type ExpenseRow,
  type ExpenseUpdate,
  type ExportFormat,
  type ItemDetail,
  type ItemInput,
  type ItemRow,
  type ItemState,
  type ItemUpdate,
  type ListingResult,
  type LoginNotices,
  MAX_FILE_BYTES,
  type Me,
  type NoPurchaseInput,
  type Overview,
  type Page,
  type PurchaseCreate,
  type PurchaseDetail,
  type PurchaseRow,
  type PurchaseStatus,
  type PurchaseStatusInput,
  type PurchaseUpdate,
  type RestoreStatus,
  type SaleBulk,
  type SaleCreate,
  type SaleDetail,
  type SaleRow,
  type SaleStatus,
  type SaleStatusInput,
  type SalesAccount,
  type SalesAccountInput,
  type SaleUpdate,
  type ScopeChange,
  type SelfReceiptInput,
  type SessionInfo,
  type TableRow,
  type UploadResult,
  type YearFigures,
} from '@vw/shared'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfter: number | undefined
  constructor(status: number, code: string, retryAfter?: number) {
    super(code)
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
  }
}

async function send<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new ApiError(0, 'OFFLINE')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'INTERNAL_ERROR', data?.retryAfter)
  return data as T
}
const request = <T>(method: string, url: string, body?: object) =>
  send<T>(url, {
    method,
    ...(method === 'GET'
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
  })
const get = <T>(url: string) => request<T>('GET', url)
const post = <T = unknown>(url: string, body?: object) => request<T>('POST', url, body)

/** Filters of a list. Empty ones are left out of the address. */
export type Filters = Record<string, string | undefined>
const withQuery = (path: string, params: Filters) => {
  const entries = Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))
  return entries.length > 0 ? `${path}?${new URLSearchParams(entries)}` : path
}
const PAGE = 50
const list = <T, S extends string, P extends Page<T, S> = Page<T, S>>(path: string, filters: Filters) =>
  infiniteQueryOptions({
    queryKey: ['list', path, filters],
    queryFn: ({ pageParam }) =>
      get<P>(withQuery(`/api/v1/${path}`, { ...filters, limit: String(PAGE), offset: String(pageParam) })),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, page) => n + page.rows.length, 0)
      return loaded < last.total && last.rows.length > 0 ? loaded : undefined
    },
    // The old list stays visible while typing a search.
    placeholderData: (previous) => previous,
  })

export interface PasskeyInfo {
  id: string
  name?: string
  createdAt: string
}

export const queries = {
  status: queryOptions({ queryKey: ['status'], queryFn: () => get<AppStatus>('/api/v1/status') }),
  me: queryOptions({
    queryKey: ['me'],
    queryFn: () =>
      get<Me>('/api/v1/me').catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }),
  }),
  notices: queryOptions({ queryKey: ['notices'], queryFn: () => get<LoginNotices>('/api/v1/login-notices') }),
  sessions: queryOptions({ queryKey: ['sessions'], queryFn: () => get<SessionInfo[]>('/api/v1/sessions') }),
  backup: queryOptions({
    queryKey: ['backup'],
    queryFn: () => get<BackupStatus>('/api/v1/backup'),
    refetchInterval: (query) => (query.state.data?.running ? 1000 : false),
  }),
  /** Also answered while a backup is restored and nothing else is. */
  restore: queryOptions({
    queryKey: ['restore'],
    queryFn: () => get<{ restore: RestoreStatus | null }>('/api/v1/restore'),
    refetchInterval: (query) => (query.state.data?.restore?.active ? 1000 : false),
  }),
  overview: queryOptions({ queryKey: ['overview'], queryFn: () => get<Overview>('/api/v1/overview') }),
  year: (year: number) =>
    queryOptions({
      queryKey: ['year', year],
      queryFn: () => get<YearFigures>(`/api/v1/year?year=${year}`),
      placeholderData: (previous) => previous,
    }),
  buyer: queryOptions({ queryKey: ['buyer'], queryFn: () => get<BuyerDetails>('/api/v1/buyer') }),
  accounts: queryOptions({
    queryKey: ['accounts'],
    queryFn: () => get<SalesAccount[]>('/api/v1/sales-accounts'),
  }),
  purchases: (filters: Filters) => list<PurchaseRow, PurchaseStatus>('purchases', filters),
  table: (filters: Filters) => list<TableRow, ItemState>('table', filters),
  expenses: (filters: Filters) => list<ExpenseRow, ExpenseCategory, ExpensePage>('expenses', filters),
  expense: (id: string) =>
    queryOptions({ queryKey: ['expense', id], queryFn: () => get<ExpenseDetail>(`/api/v1/expenses/${id}`) }),
  items: (filters: Filters) => list<ItemRow, ItemState>('items', filters),
  sales: (filters: Filters) => list<SaleRow, SaleStatus>('sales', filters),
  /** What can be offered, for choosing items in a sale. */
  stock: (q: string, scope: string | undefined) =>
    queryOptions({
      queryKey: ['stock', q, scope],
      queryFn: () =>
        get<Page<ItemRow, ItemState>>(withQuery('/api/v1/items', { q, scope, available: '1', limit: '30' })),
      placeholderData: (previous) => previous,
    }),
  /** What an item can be linked to: entries from sales for a bought item, otherwise bought items. */
  linkable: (q: string, scope: string, fromPurchase: boolean) =>
    queryOptions({
      queryKey: ['linkable', q, scope, fromPurchase],
      queryFn: () =>
        get<Page<ItemRow, ItemState>>(
          withQuery('/api/v1/items', {
            q,
            scope,
            [fromPurchase ? 'unlinked' : 'linkable']: '1',
            limit: '30',
          }),
        ),
      placeholderData: (previous) => previous,
    }),
  purchase: (id: string) =>
    queryOptions({
      queryKey: ['purchase', id],
      queryFn: () => get<PurchaseDetail>(`/api/v1/purchases/${id}`),
    }),
  item: (id: string) =>
    queryOptions({ queryKey: ['item', id], queryFn: () => get<ItemDetail>(`/api/v1/items/${id}`) }),
  sale: (id: string) =>
    queryOptions({ queryKey: ['sale', id], queryFn: () => get<SaleDetail>(`/api/v1/sales/${id}`) }),
  changes: (id: string) =>
    queryOptions({ queryKey: ['changes', id], queryFn: () => get<AuditEntry[]>(`/api/v1/history/${id}`) }),
  passkeys: queryOptions({
    queryKey: ['passkeys'],
    queryFn: () => get<PasskeyInfo[]>('/api/auth/passkey/list-user-passkeys'),
  }),
}
export const HISTORY_PAGE = 20
export const fetchHistory = (offset: number) =>
  get<AuthEvent[]>(`/api/v1/login-history?limit=${HISTORY_PAGE}&offset=${offset}`)

export const api = {
  setup: (input: { code: string; email: string; password: string }) => post('/api/v1/setup', input),
  signIn: (email: string, password: string) =>
    post<{ twoFactorRedirect?: boolean }>('/api/auth/sign-in/email', { email, password }),
  verifyTotp: (code: string) => post('/api/auth/two-factor/verify-totp', { code }),
  verifyRecoveryCode: (code: string) => post('/api/auth/two-factor/verify-backup-code', { code }),
  signOut: () => post('/api/auth/sign-out'),
  enableTotp: (password: string) =>
    post<{ totpURI: string; backupCodes: string[] }>('/api/auth/two-factor/enable', { password }),
  disableTotp: (password: string) => post('/api/auth/two-factor/disable', { password }),
  newRecoveryCodes: (password: string) =>
    post<{ backupCodes: string[] }>('/api/auth/two-factor/generate-backup-codes', { password }),
  changePassword: (currentPassword: string, newPassword: string) =>
    post('/api/auth/change-password', { currentPassword, newPassword }),
  deletePasskey: (id: string) => post('/api/auth/passkey/delete-passkey', { id }),
  endSession: (id: string) => request('DELETE', `/api/v1/sessions/${encodeURIComponent(id)}`),
  acknowledge: () => post('/api/v1/login-notices/acknowledge'),

  createAccount: (input: SalesAccountInput) => post('/api/v1/sales-accounts', input),
  updateAccount: (id: string, input: SalesAccountInput) =>
    request('PUT', `/api/v1/sales-accounts/${id}`, input),
  createPurchase: (input: PurchaseCreate) =>
    post<{ id: string; itemIds: string[] }>('/api/v1/purchases', input),
  updatePurchase: (id: string, input: PurchaseUpdate) => request('PUT', `/api/v1/purchases/${id}`, input),
  setPurchaseStatus: (id: string, input: PurchaseStatusInput) =>
    post(`/api/v1/purchases/${id}/status`, input),
  createSelfReceipt: (id: string, input: SelfReceiptInput) =>
    post<UploadResult>(`/api/v1/purchases/${id}/self-issued-receipt`, input),
  createItem: (input: ItemInput) => post<{ id: string }>('/api/v1/items', input),
  updateItem: (id: string, input: ItemUpdate) => request('PUT', `/api/v1/items/${id}`, input),
  linkItem: (id: string, itemId: string) => post(`/api/v1/items/${id}/link`, { itemId }),
  setNoPurchase: (id: string, input: NoPurchaseInput) => post(`/api/v1/items/${id}/no-purchase`, input),
  createSale: (input: SaleCreate) => post<{ id: string }>('/api/v1/sales', input),
  updateSale: (id: string, input: SaleUpdate) => request('PUT', `/api/v1/sales/${id}`, input),
  setSaleStatus: (id: string, input: SaleStatusInput) => post(`/api/v1/sales/${id}/status`, input),
  advanceSales: (input: SaleBulk) => post('/api/v1/sales/status', input),
  changeScope: (owner: 'items' | 'sales', id: string, input: ScopeChange) =>
    post(`/api/v1/${owner}/${id}/scope`, input),
  voidFile: (id: string, reason: string) => post(`/api/v1/attachments/${id}/void`, { reason }),
  createExpense: (input: ExpenseInput) => post<{ id: string }>('/api/v1/expenses', input),
  updateExpense: (id: string, input: ExpenseUpdate) => request('PUT', `/api/v1/expenses/${id}`, input),
  cancelExpense: (id: string, reason: string, version: number) =>
    post(`/api/v1/expenses/${id}/cancel`, { reason, version }),

  setUpBackup: () => post('/api/v1/backup/setup', {}),
  /** Tells why, if a download is not allowed. */
  checkDownload: (copy: string) => get(withQuery('/api/v1/backup/download/check', { copy })),
  backupUrl: (copy: string) => withQuery('/api/v1/backup/download', { copy }),
  restoreBackup: (copy: string) => post<{ restore: RestoreStatus }>('/api/v1/restore', { copy }),
  runBackup: () => post('/api/v1/backup/run', {}),

  /** Fetched instead of linked, so that the page can show that it is working and what went wrong. */
  async exportTable(filters: Filters, format: ExportFormat, signal: AbortSignal) {
    let res: Response
    try {
      res = await fetch(withQuery('/api/v1/table/export', { ...filters, format }), { signal })
    } catch {
      throw new ApiError(0, 'OFFLINE')
    }
    if (!res.ok)
      throw new ApiError(res.status, (await res.json().catch(() => null))?.code ?? 'INTERNAL_ERROR')
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1]
    return { name: name ?? `Tabelle.${format}`, file: await res.blob() }
  },

  /** Reads a public listing. Nothing is saved yet. */
  readListing: (text: string, signal: AbortSignal) =>
    send<ListingResult>('/api/v1/listing', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal,
    }),
  async upload(owner: AttachmentOwner, id: string, kind: AttachmentKind, file: File) {
    // Checked here as well, so that a large file is not sent for nothing.
    if (file.size > MAX_FILE_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE')
    return send<UploadResult>(withQuery('/api/v1/attachments', { owner, id, kind }), {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-file-name': encodeURIComponent(file.name.toWellFormed()),
      },
      body: file,
    })
  },

  async signInWithPasskey() {
    const optionsJSON = await get<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
      '/api/auth/passkey/generate-authenticate-options',
    )
    const response = await startAuthentication({ optionsJSON })
    await post('/api/auth/passkey/verify-authentication', { response })
  },
  async addPasskey(name: string) {
    const optionsJSON = await get<Parameters<typeof startRegistration>[0]['optionsJSON']>(
      '/api/auth/passkey/generate-register-options',
    )
    const response = await startRegistration({ optionsJSON })
    await post('/api/auth/passkey/verify-registration', { response, name })
  },
}
