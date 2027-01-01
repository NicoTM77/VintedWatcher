import { useQuery } from '@tanstack/react-query'
import { type MonthFigures, today } from '@vw/shared'
import { useState } from 'react'
import { queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Card, LoadError, Loading } from '../ui.tsx'
import { muted } from './common.tsx'

/** Sales per month and the figures of the whole year, below the tasks on the overview. */
export function YearOverview() {
  const { t, money } = useI18n()
  const y = t.year
  const [year, setYear] = useState(() => Number(today().slice(0, 4)))
  const { data, error, refetch } = useQuery(queries.year(year))
  return (
    <Card
      title={y.title}
      action={
        <select
          aria-label={y.choose}
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="min-h-11 rounded-lg border border-stone-400 bg-white px-3 text-base tabular-nums dark:border-stone-500 dark:bg-stone-950"
        >
          {(data?.years ?? [year]).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      }
    >
      {error ? (
        <LoadError error={error} retry={refetch} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <p className={muted}>{y.hint}</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
            {[
              [y.sold, money(data.total.soldCents)],
              [y.bought, money(data.total.boughtCents)],
              [y.result, money(data.total.resultCents)],
              [y.vat, money(data.total.vatCents)],
              [y.count, data.total.soldCount],
              [y.hints, data.hints],
            ].map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col justify-between">
                <dt className={muted}>{label}</dt>
                <dd className="text-lg font-semibold tabular-nums sm:text-2xl">{value}</dd>
              </div>
            ))}
          </dl>
          <MonthTable months={data.months} total={data.total} />
          {data.total.openCount > 0 && <p className="text-sm">{y.noteOpen(data.total.openCount)}</p>}
          <p className={muted}>{y.noteResult}</p>
        </div>
      )}
    </Card>
  )
}

const cell = 'border-b border-stone-200 px-2 py-2 dark:border-stone-700'
const first = 'sticky left-0 border-r border-r-stone-300 text-left dark:border-r-stone-600'

function MonthTable({ months, total }: { months: MonthFigures[]; total: MonthFigures }) {
  const { t, money, month } = useI18n()
  const y = t.year
  const head = `${cell} bg-stone-100 font-semibold dark:bg-stone-900`
  const columns: [string, (m: MonthFigures) => string | number][] = [
    [y.colBought, (m) => money(m.boughtCents)],
    [y.colSold, (m) => money(m.soldCents)],
    [y.colCount, (m) => m.soldCount],
    [y.vat, (m) => money(m.vatCents)],
    [y.result, (m) => money(m.resultCents)],
    [y.colInputVat, (m) => money(m.inputVatCents)],
    [y.colOpen, (m) => m.openCount],
  ]
  const open = 'bg-amber-200 font-semibold text-amber-950 dark:bg-amber-900 dark:text-amber-100'
  const values = (m: MonthFigures, style: string) =>
    columns.map(([label, value]) => (
      <td
        key={label}
        className={`text-right whitespace-nowrap tabular-nums ${label === y.colOpen && m.openCount > 0 ? `${cell} ${open}` : style}`}
      >
        {value(m)}
      </td>
    ))
  return (
    <section
      aria-label={y.title}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: lets the keyboard scroll the table.
      tabIndex={0}
      className="overflow-x-auto rounded-lg border border-stone-200 dark:border-stone-700"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th scope="col" className={`${head} ${first} align-bottom`}>
              {y.month}
            </th>
            {columns.map(([label]) => (
              <th key={label} scope="col" className={`${head} min-w-16 text-right align-bottom`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {months.map((m, i) => (
            <tr key={month(i)}>
              <th scope="row" className={`${cell} ${first} bg-white font-medium dark:bg-stone-800`}>
                {month(i)}
              </th>
              {values(m, cell)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className={`${head} ${first}`}>
              {y.total}
            </th>
            {values(total, head)}
          </tr>
        </tfoot>
      </table>
    </section>
  )
}
