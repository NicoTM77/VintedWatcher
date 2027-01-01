import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type ItemDetail, type ItemRow, scopes } from '@vw/shared'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, ErrorText, Field, TextArea } from '../ui.tsx'
import {
  Badge,
  Changes,
  Facts,
  Files,
  muted,
  PageTitle,
  PrivateBadge,
  ScopeField,
  SearchField,
  StatusFilter,
  submit,
  Thumbnail,
  useForm,
  useSave,
} from './common.tsx'
import { LinkButton } from './links.tsx'
import { countsOf, Rows } from './list.tsx'
import { LinkDialog, Origin, OriginBadges, SaleLink, Trade, TradeCard } from './trade.tsx'

export function ScopeFilter({
  value,
  onChange,
}: {
  value: string | undefined
  onChange: (scope: string | undefined) => void
}) {
  const { t } = useI18n()
  return (
    <select
      aria-label={t.scope}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || undefined)}
      className="min-h-11 shrink-0 rounded-lg border border-stone-400 bg-white px-2 text-base dark:border-stone-500 dark:bg-stone-950"
    >
      <option value="">{t.all}</option>
      {scopes.map((scope) => (
        <option key={scope} value={scope}>
          {t.scopes[scope]}
        </option>
      ))}
    </select>
  )
}

export function ItemsPage() {
  const { t } = useI18n()
  const filters = getRouteApi('/items').useSearch()
  const navigate = useNavigate({ from: '/items' })
  const list = useInfiniteQuery(queries.items(filters))
  const filter = (changes: object) => navigate({ search: (old) => ({ ...old, ...changes }), replace: true })
  return (
    <div className="space-y-4">
      <PageTitle title={t.items}>
        <LinkButton look="secondary" to="/items/new">
          {t.newItem}
        </LinkButton>
      </PageTitle>
      <div className="flex gap-2">
        <SearchField value={filters.q ?? ''} onSearch={(q) => filter({ q: q || undefined })} />
        <ScopeFilter value={filters.scope} onChange={(scope) => filter({ scope })} />
      </div>
      <StatusFilter
        options={t.itemStates}
        counts={countsOf(list.data)}
        value={filters.state}
        onChange={(state) => filter({ state })}
      />
      <Rows list={list} filtered={Object.values(filters).some(Boolean)} empty={t.noItems}>
        {(row) => (
          <Link
            to="/items/$id"
            params={{ id: row.id }}
            className="block p-3 hover:bg-stone-50 dark:hover:bg-stone-700"
          >
            <ItemLine item={row} />
          </Link>
        )}
      </Rows>
    </div>
  )
}

/** Without `trade` the prices are left out, because they are shown right above. */
export function ItemLine({ item, trade = true }: { item: ItemRow; trade?: boolean }) {
  const { t, money } = useI18n()
  return (
    <span className="flex items-center gap-3">
      <Thumbnail id={item.photoId} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="truncate font-medium">{item.title}</span>
          <span className="shrink-0 tabular-nums">
            {item.soldCents === null && item.boughtCents !== null && money(item.boughtCents)}
          </span>
        </span>
        <span className={`block truncate ${muted}`}>
          {[item.number, item.brand, item.size].filter(Boolean).join(' · ')}
        </span>
        <span className="flex flex-wrap gap-1">
          <Badge status={item.state}>{t.itemStates[item.state]}</Badge>
          <PrivateBadge scope={item.scope} />
          <OriginBadges item={item} />
        </span>
        {trade && <Trade bought={item.boughtCents} sold={item.soldCents} />}
      </span>
    </span>
  )
}

export function ItemPage() {
  const { t, money } = useI18n()
  const { id } = getRouteApi('/items/$id').useParams()
  const { data: item } = useSuspenseQuery(queries.item(id))
  const navigate = useNavigate()
  const [linking, setLinking] = useState(false)
  const inSale = item.saleId !== null
  const free = item.state === 'stock' || item.state === 'incoming'
  return (
    <div className="space-y-4">
      <PageTitle title={item.title}>
        <LinkButton look="secondary" to="/items/$id/edit" params={{ id }}>
          {t.edit}
        </LinkButton>
        {free && !inSale && (
          <LinkButton to="/sales/new" search={{ item: id }}>
            {t.sellItem}
          </LinkButton>
        )}
      </PageTitle>
      {linking && <LinkDialog item={item} onClose={() => setLinking(false)} />}
      <TradeCard
        bought={item.boughtCents}
        sold={item.soldCents}
        cost={item.costCents}
        note={item.noPurchase && `${t.noPurchase}: ${t.noPurchaseReasons[item.noPurchase]}`}
      />
      <Card title={t.details} action={<Badge status={item.state}>{t.itemStates[item.state]}</Badge>}>
        <Facts
          entries={[
            [t.number, item.number],
            [
              t.scope,
              <ScopeField
                key="scope"
                owner="items"
                record={item}
                needsValue={!item.purchaseId}
                locked={inSale}
              />,
            ],
            [t.cost, item.costCents === null ? null : money(item.costCents)],
            [
              t.purchase,
              item.purchaseId && (
                <Link
                  key="purchase"
                  to="/purchases/$id"
                  params={{ id: item.purchaseId }}
                  className="underline underline-offset-4"
                >
                  {t.open}
                </Link>
              ),
            ],
            [t.sale, item.saleId && <SaleLink key="sale" id={item.saleId} />],
            [t.brand, item.brand],
            [t.category, item.category],
            [t.size, item.size],
            [t.color, item.color],
            [t.condition, item.condition],
            [t.description, item.description],
          ]}
        />
        <div className="mt-4 empty:hidden">
          <Origin
            item={item}
            onLinked={(bought) => navigate({ to: '/items/$id', params: { id: bought }, replace: true })}
          />
          {item.purchaseId && free && (
            <Button look="secondary" onClick={() => setLinking(true)}>
              {t.linkSale}
            </Button>
          )}
        </div>
      </Card>
      {item.sales.length > 0 && (
        <Card title={t.salesOfItem}>
          <ul className="divide-y divide-stone-200 dark:divide-stone-700">
            {item.sales.map((sale) => (
              <li key={sale.id}>
                <Link
                  to="/sales/$id"
                  params={{ id: sale.id }}
                  className="flex min-h-11 items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-2">
                    {sale.accountName}
                    <Badge status={sale.status}>{t.saleStatuses[sale.status]}</Badge>
                  </span>
                  {sale.priceCents !== null && <span className="tabular-nums">{money(sale.priceCents)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Files owner="item" id={id} files={item.attachments} kinds={['item_photo', 'listing_photo', 'other']} />
      <Changes id={id} />
    </div>
  )
}

export function NewItemPage() {
  return <ItemForm />
}
export function EditItemPage() {
  const { id } = getRouteApi('/items/$id/edit').useParams()
  const { data } = useSuspenseQuery(queries.item(id))
  return <ItemForm item={data} />
}

function ItemForm({ item }: { item?: ItemDetail }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const form = useForm({
    title: item?.title ?? '',
    brand: item?.brand ?? '',
    category: item?.category ?? '',
    size: item?.size ?? '',
    color: item?.color ?? '',
    condition: item?.condition ?? '',
    description: item?.description ?? '',
  })
  const saving = useSave(
    async () => {
      if (!item) return (await api.createItem(form.values)).id
      await api.updateItem(item.id, { ...form.values, version: item.version })
      return item.id
    },
    (id) => navigate({ to: '/items/$id', params: { id }, replace: true }),
  )
  const optional = { required: false, autoComplete: 'off' }
  return (
    <form className="mx-auto max-w-2xl space-y-4" onSubmit={submit(() => saving.mutate(undefined))}>
      <PageTitle title={item ? t.edit : t.newItem} />
      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label={t.title} maxLength={200} autoComplete="off" {...form.bind('title')} />
          </div>
          <Field label={t.brand} {...optional} {...form.bind('brand')} />
          <Field label={t.size} {...optional} {...form.bind('size')} />
          <Field label={t.category} {...optional} {...form.bind('category')} />
          <Field label={t.color} {...optional} {...form.bind('color')} />
          <Field label={t.condition} {...optional} {...form.bind('condition')} />
          <div className="sm:col-span-2">
            <TextArea label={t.description} {...form.bind('description')} />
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
