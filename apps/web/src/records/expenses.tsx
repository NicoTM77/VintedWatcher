import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import {
  type ExpenseCategory,
  type ExpenseDetail,
  type ExpenseRow,
  type PaymentMethod,
  parseCents,
  today,
} from '@vw/shared'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, Checkbox, ErrorText, Field, MoneyField, SelectField, TextArea } from '../ui.tsx'
import {
  Badge,
  Changes,
  Facts,
  Files,
  muted,
  PageTitle,
  ReasonDialog,
  SearchField,
  StatusFilter,
  submit,
  useForm,
  useSave,
} from './common.tsx'
import { LinkButton } from './links.tsx'
import { countsOf, Rows } from './list.tsx'

/** What the business pays for besides goods. */
export function ExpensesPage() {
  const { t, money } = useI18n()
  const { year, ...rest } = getRouteApi('/expenses').useSearch()
  const filters = { ...rest, year: year?.toString() }
  const navigate = useNavigate({ from: '/expenses' })
  const list = useInfiniteQuery(queries.expenses(filters))
  const filter = (changes: object) => navigate({ search: (old) => ({ ...old, ...changes }), replace: true })
  const first = list.data?.pages[0]
  const years = [...new Set([...(first?.years ?? []), ...(year ? [year] : [])])].sort((a, b) => b - a)
  return (
    <div className="space-y-4">
      <PageTitle title={t.expenses.title}>
        <LinkButton to="/expenses/new">
          <Plus size={18} aria-hidden />
          {t.expenses.add}
        </LinkButton>
      </PageTitle>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-48 flex-1">
          <SearchField value={filters.q ?? ''} onSearch={(q) => filter({ q: q || undefined })} />
        </div>
        <SelectField
          label={t.expenses.year}
          // An object would sort the years upwards, so the newest would not be first.
          options={Object.fromEntries([['', t.expenses.allYears], ...years.map((y) => [` ${y}`, String(y)])])}
          value={year ? ` ${year}` : ''}
          onChange={(e) => filter({ year: Number(e.target.value) || undefined })}
        />
      </div>
      <StatusFilter
        label={t.expenses.category}
        options={t.expenses.categories}
        counts={countsOf(list.data)}
        value={filters.category}
        onChange={(category) => filter({ category })}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <Checkbox
          label={t.expenses.onlyMissing}
          checked={filters.missing === 'receipt'}
          onChange={(e) => filter({ missing: e.target.checked ? 'receipt' : undefined })}
        />
        {first && (
          <p className="font-semibold">
            {t.expenses.sum}: <output className="tabular-nums">{money(first.sumCents)}</output>
          </p>
        )}
      </div>
      <Rows list={list} filtered={Object.values(filters).some(Boolean)} empty={t.expenses.empty}>
        {(row) => <ExpenseLine row={row} />}
      </Rows>
    </div>
  )
}

function Badges({ row }: { row: ExpenseRow }) {
  const { t } = useI18n()
  return (
    <>
      {row.cancelReason !== null && <Badge status="cancelled">{t.expenses.cancelled}</Badge>}
      {row.missingReceipt && <Badge status="missing">{t.missing.receipt}</Badge>}
    </>
  )
}

function ExpenseLine({ row }: { row: ExpenseRow }) {
  const { t, money, day } = useI18n()
  const struck = row.cancelReason === null ? '' : 'line-through'
  return (
    <Link
      to="/expenses/$id"
      params={{ id: row.id }}
      className="block space-y-1 p-3 hover:bg-stone-50 dark:hover:bg-stone-700"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className={`truncate font-medium ${struck}`}>{row.description}</span>
        <span className={`shrink-0 tabular-nums ${struck}`}>{money(row.amountCents)}</span>
      </span>
      <span className={`block truncate ${muted}`}>
        {[t.expenses.categories[row.category], row.supplierName, day(row.paidOn)].filter(Boolean).join(' · ')}
      </span>
      <span className="flex gap-1 empty:hidden">
        <Badges row={row} />
      </span>
    </Link>
  )
}

export function ExpensePage() {
  const { t, money, day } = useI18n()
  const { id } = getRouteApi('/expenses/$id').useParams()
  const { data: e } = useSuspenseQuery(queries.expense(id))
  const [cancelling, setCancelling] = useState(false)
  return (
    <div className="space-y-4">
      <PageTitle title={e.description}>
        {e.cancelReason === null && (
          <>
            <Button look="secondary" onClick={() => setCancelling(true)}>
              {t.expenses.cancel}
            </Button>
            <LinkButton look="secondary" to="/expenses/$id/edit" params={{ id }}>
              {t.edit}
            </LinkButton>
          </>
        )}
      </PageTitle>
      <Card>
        <div className="space-y-3">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${e.cancelReason === null ? '' : 'line-through'}`}
            >
              {money(e.amountCents)}
            </span>
            <span className="flex gap-1">
              <Badges row={e} />
            </span>
          </p>
          <Facts
            entries={[
              [t.reason, e.cancelReason],
              [t.expenses.category, t.expenses.categories[e.category]],
              [t.expenses.paidOn, day(e.paidOn)],
              [t.expenses.supplier, e.supplierName],
              [t.expenses.invoiceNumber, e.externalId],
              [t.paymentMethod, e.paymentMethod && t.paymentMethods[e.paymentMethod]],
              [t.inputVat, e.inputVatCents === null ? null : money(e.inputVatCents)],
              [t.notes, e.notes],
            ]}
          />
        </div>
      </Card>
      <Files
        owner="expense"
        id={id}
        files={e.attachments}
        kinds={['receipt', 'invoice', 'self_issued_receipt', 'other']}
      />
      <Changes id={id} />
      {cancelling && (
        <ReasonDialog
          title={t.expenses.cancel}
          text={t.expenses.cancelText}
          onClose={() => setCancelling(false)}
          save={(reason) => api.cancelExpense(id, reason, e.version)}
        />
      )}
    </div>
  )
}

export function NewExpensePage() {
  return <ExpenseForm />
}
export function EditExpensePage() {
  const { id } = getRouteApi('/expenses/$id/edit').useParams()
  const { data } = useSuspenseQuery(queries.expense(id))
  return <ExpenseForm expense={data} />
}

function ExpenseForm({ expense: e }: { expense?: ExpenseDetail }) {
  const { t, moneyInput } = useI18n()
  const navigate = useNavigate()
  const form = useForm({
    description: e?.description ?? '',
    category: (e?.category ?? 'material') as string,
    amount: moneyInput(e?.amountCents ?? null),
    paidOn: e?.paidOn ?? today(),
    supplierName: e?.supplierName ?? '',
    externalId: e?.externalId ?? '',
    paymentMethod: (e?.paymentMethod ?? '') as string,
    inputVat: moneyInput(e?.inputVatCents ?? null),
    notes: e?.notes ?? '',
  })
  const v = form.values
  const saving = useSave(
    async () => {
      const fields = {
        description: v.description,
        category: v.category as ExpenseCategory,
        amountCents: parseCents(v.amount) ?? 0,
        paidOn: v.paidOn,
        supplierName: v.supplierName,
        externalId: v.externalId,
        paymentMethod: (v.paymentMethod || null) as PaymentMethod | null,
        inputVatCents: parseCents(v.inputVat),
        notes: v.notes,
      }
      if (!e) return (await api.createExpense(fields)).id
      await api.updateExpense(e.id, { ...fields, version: e.version })
      return e.id
    },
    (id) => navigate({ to: '/expenses/$id', params: { id }, replace: true }),
  )
  return (
    <form className="mx-auto max-w-2xl space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
      <PageTitle title={e ? t.edit : t.expenses.add} />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          {!e && <p className={`sm:col-span-2 ${muted}`}>{t.expenses.goodsHint}</p>}
          <div className="sm:col-span-2">
            <Field
              label={t.expenses.description}
              hint={t.expenses.descriptionHint}
              maxLength={200}
              autoComplete="off"
              {...form.bind('description')}
            />
          </div>
          <div className="sm:col-span-2">
            <SelectField
              label={t.expenses.category}
              options={t.expenses.categories}
              {...form.bind('category')}
            />
          </div>
          <MoneyField
            label={t.expenses.amount}
            hint={t.expenses.amountHint}
            required
            {...form.bind('amount')}
          />
          <Field label={t.expenses.paidOn} type="date" max={today()} {...form.bind('paidOn')} />
          <Field
            label={t.expenses.supplier}
            required={false}
            maxLength={200}
            autoComplete="off"
            {...form.bind('supplierName')}
          />
          <Field
            label={t.expenses.invoiceNumber}
            required={false}
            maxLength={100}
            autoComplete="off"
            {...form.bind('externalId')}
          />
          <SelectField
            label={t.paymentMethod}
            options={{ '': t.none, ...t.paymentMethods }}
            {...form.bind('paymentMethod')}
          />
          <MoneyField label={t.inputVat} hint={t.inputVatHint} {...form.bind('inputVat')} />
          <div className="sm:col-span-2">
            <TextArea label={t.notes} {...form.bind('notes')} />
          </div>
        </div>
      </Card>
      <ErrorText error={saving.error} />
      <Button type="submit" className="w-full" disabled={saving.isPending}>
        {saving.isPending ? t.saving : t.save}
      </Button>
    </form>
  )
}
