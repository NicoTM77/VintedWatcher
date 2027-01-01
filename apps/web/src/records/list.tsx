import { type InfiniteData, type UseInfiniteQueryResult, useInfiniteQuery } from '@tanstack/react-query'
import type { Page } from '@vw/shared'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n.tsx'
import { Button, Card, LoadError, Loading } from '../ui.tsx'
import { muted } from './common.tsx'

export { useInfiniteQuery }

/** The loaded rows of a list, or what to say instead. */
export function Rows<T extends { id: string }, S extends string>({
  list,
  filtered,
  empty,
  children,
}: {
  list: UseInfiniteQueryResult<InfiniteData<Page<T, S>>>
  filtered: boolean
  empty: string
  children: (row: T) => ReactNode
}) {
  const { t } = useI18n()
  if (list.error) return <LoadError error={list.error} retry={() => list.refetch()} />
  if (!list.data) return <Loading />
  const rows = list.data.pages.flatMap((page) => page.rows)
  if (rows.length === 0) {
    return (
      <Card>
        <p className={muted}>{filtered ? t.nothingFound : empty}</p>
      </Card>
    )
  }
  return (
    <>
      <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white dark:divide-stone-700 dark:border-stone-700 dark:bg-stone-800">
        {rows.map((row) => (
          <li key={row.id}>{children(row)}</li>
        ))}
      </ul>
      {list.hasNextPage && (
        <Button
          look="secondary"
          className="w-full"
          disabled={list.isFetchingNextPage}
          onClick={() => list.fetchNextPage()}
        >
          {t.more}
        </Button>
      )}
    </>
  )
}

export const countsOf = <T, S extends string>(data: InfiniteData<Page<T, S>> | undefined) =>
  data?.pages[0]?.counts ?? {}
