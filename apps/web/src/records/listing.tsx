import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ListingResult } from '@vw/shared'
import { CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { api } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Dialog, ErrorText, Field } from '../ui.tsx'
import { Facts, muted, submit } from './common.tsx'

const warning =
  'flex gap-3 rounded-lg bg-amber-100 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100'

function Warning({ children }: { children: ReactNode }) {
  return (
    <div className={warning}>
      <TriangleAlert className="mt-0.5 shrink-0" size={18} aria-hidden />
      <div>{children}</div>
    </div>
  )
}

/** Shown while the server reads the listing. Says so if it takes longer than usual. */
function Reading() {
  const { t } = useI18n()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className="flex items-center gap-3 rounded-lg bg-stone-100 p-4 dark:bg-stone-900">
      <LoaderCircle
        className="shrink-0 animate-spin text-orange-800 dark:text-orange-300"
        size={28}
        aria-hidden
      />
      <div>
        <p className="font-medium">{t.listingReading}</p>
        <p className={muted}>{slow ? t.listingSlow : t.listingReadingHint}</p>
      </div>
    </div>
  )
}

/** Asks for the link and always ends with an answer: the details, or why there are none. */
export function LinkDialog({
  onClose,
  onDone,
}: {
  onClose: () => void
  onDone: (result: ListingResult) => void
}) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const running = useRef<AbortController>(null)
  useEffect(() => () => running.current?.abort(), [])
  const reading = useMutation({
    mutationFn: () => {
      running.current = new AbortController()
      return api.readListing(text, running.current.signal)
    },
    onSuccess: (result) => {
      if (!result.problem) onDone(result)
    },
  })
  const failed = reading.data?.problem ? reading.data : null
  return (
    <Dialog title={t.byLinkTitle} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => reading.mutate())}>
        <Field
          label={t.listingLink}
          hint={t.listingLinkHint}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="https://www.vinted.de/items/…"
          value={text}
          readOnly={reading.isPending}
          onChange={(e) => {
            setText(e.target.value)
            // The old answer belongs to the old link.
            reading.reset()
          }}
        />
        {reading.isPending && <Reading />}
        <ErrorText error={reading.error} />
        {failed?.problem && (
          <div role="alert">
            <Warning>
              <p className="font-medium">{t.listingProblems[failed.problem]}</p>
              <p className="mt-1">{t.listingByHandHint}</p>
            </Warning>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button look="secondary" onClick={onClose}>
            {t.cancel}
          </Button>
          {failed ? (
            <>
              {failed.problem !== 'ebay_not_set_up' && (
                <Button type="submit" look="secondary">
                  {t.retry}
                </Button>
              )}
              <Button onClick={() => onDone(failed)}>{t.listingByHand}</Button>
            </>
          ) : (
            <Button type="submit" disabled={reading.isPending}>
              {reading.isPending ? t.listingReadingShort : t.listingRead}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  )
}

/** Above the form: what was taken from the listing and what still has to be checked. */
export function ListingSummary({ result }: { result: ListingResult }) {
  const { t, day } = useI18n()
  const { listing, existing, photo } = result
  const missing = listing && [
    listing.goodsCents === null && t.goods,
    listing.shippingCents === null && t.shipping,
    !listing.supplierUsername && t.username,
    !listing.supplierName && t.listingSellerName,
    !listing.supplierAddress && t.listingSellerAddress,
  ]
  return (
    <section
      aria-label={t.listingSummary}
      className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 sm:p-5 dark:border-stone-700 dark:bg-stone-800"
    >
      {existing && (
        <Warning>
          <p className="font-medium">{t.listingExists}</p>
          <Link to="/purchases/$id" params={{ id: existing.id }} className="underline underline-offset-4">
            {existing.title}, {day(existing.orderedOn)}
          </Link>
        </Warning>
      )}
      {listing ? (
        <>
          <p role="status" className="flex items-center gap-2 font-semibold">
            <CircleCheck className="shrink-0 text-green-700 dark:text-green-400" size={20} aria-hidden />
            {t.listingTaken(t.sources[result.source])}
          </p>
          <div className="flex flex-col gap-4 sm:flex-row">
            {photo && (
              <img src={photo} alt={t.listingPhoto} className="h-40 w-32 shrink-0 rounded-lg object-cover" />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <Facts
                entries={[
                  [t.brand, listing.brand],
                  [t.size, listing.size],
                  [t.color, listing.color],
                  [t.condition, listing.condition],
                  [t.category, listing.category],
                  [t.description, listing.description && <Clamped key="text" text={listing.description} />],
                ]}
              />
              <p className={muted}>{t.listingSavedWithItem}</p>
            </div>
          </div>
          <Warning>
            <p>{t.listingCheckPrices}</p>
            {missing?.some(Boolean) && (
              <p className="mt-1">
                {t.listingMissing} {missing.filter(Boolean).join(', ')}.
              </p>
            )}
          </Warning>
        </>
      ) : (
        <Warning>
          <p role="status">{t.listingOnlyLink}</p>
        </Warning>
      )}
    </section>
  )
}

const Clamped = ({ text }: { text: string }) => <span className="line-clamp-4">{text}</span>

/** The photo comes with the answer, so that it is still there when the listing is gone. */
export function photoFile({ photo, externalId }: ListingResult): File | null {
  const [, type, data] = /^data:image\/(\w+);base64,(.+)$/.exec(photo ?? '') ?? []
  if (!type || !data) return null
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  return new File([bytes], `Anzeige ${externalId}.${type}`)
}
