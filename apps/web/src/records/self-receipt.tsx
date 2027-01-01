import { useQuery } from '@tanstack/react-query'
import { type BuyerDetails, type PaymentMethod, type PurchaseDetail, today } from '@vw/shared'
import type { ReactNode } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Dialog, ErrorText, Field, LoadError, Loading, SelectField, TextArea } from '../ui.tsx'
import { DialogButtons, Facts, muted, submit, useForm, useSave } from './common.tsx'
import { SupplierFields, supplierInput, supplierOf } from './supplier.tsx'

/** Creates an Eigenbeleg from the purchase and attaches it as a PDF. */
export function SelfReceiptDialog({ purchase, onClose }: { purchase: PurchaseDetail; onClose: () => void }) {
  const { t } = useI18n()
  const buyer = useQuery(queries.buyer)
  return (
    <Dialog title={t.selfReceipt.create} onClose={onClose}>
      {buyer.data ? (
        <ReceiptForm purchase={purchase} buyer={buyer.data} onClose={onClose} />
      ) : buyer.error ? (
        <LoadError error={buyer.error} retry={() => buyer.refetch()} />
      ) : (
        <Loading />
      )}
    </Dialog>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 border-t border-stone-300 pt-3 dark:border-stone-600">
      <legend className="float-left mb-3 w-full font-semibold">{title}</legend>
      <div className="clear-both space-y-4">{children}</div>
    </fieldset>
  )
}

function ReceiptForm({
  purchase: p,
  buyer,
  onClose,
}: {
  purchase: PurchaseDetail
  buyer: BuyerDetails
  onClose: () => void
}) {
  const { t, money, day } = useI18n()
  const r = t.selfReceipt
  const form = useForm({
    // The number of the item, as in the record of goods received.
    number: p.items[0]?.number ?? '',
    buyerName: buyer.buyerName,
    buyerAddress: buyer.buyerAddress,
    ...supplierOf(p),
    place: p.place ?? '',
    paymentMethod: (p.paymentMethod ?? '') as string,
    externalId: p.externalId ?? '',
    reference: '',
    reason: '',
    enclosures: p.attachments
      .filter((a) => !a.voidReason && a.kind !== 'self_issued_receipt')
      .map((a) => `${a.name} (${t.kinds[a.kind]})`)
      .join('\n'),
    issuedOn: today(),
    issuedAt: buyer.issuedAt,
  })
  const v = form.values
  const saving = useSave(
    () =>
      api.createSelfReceipt(p.id, {
        ...supplierInput(v),
        number: v.number,
        buyerName: v.buyerName,
        buyerAddress: v.buyerAddress,
        place: v.place,
        paymentMethod: (v.paymentMethod || null) as PaymentMethod | null,
        externalId: v.externalId,
        reference: v.reference,
        reason: v.reason,
        enclosures: v.enclosures,
        issuedOn: v.issuedOn,
        issuedAt: v.issuedAt,
        version: p.version,
      }),
    onClose,
  )
  return (
    <form className="space-y-5" onSubmit={submit(() => saving.mutate(undefined))}>
      <p className={muted}>{r.intro}</p>
      <div className="space-y-2 rounded-lg bg-stone-100 p-3 dark:bg-stone-900">
        <p className="font-semibold">{r.fromPurchase}</p>
        <Facts
          entries={[
            [t.items, p.items.map((i) => `${i.number} ${i.title}`).join('\n')],
            [t.source, t.sources[p.source]],
            [t.orderedOn, day(p.orderedOn)],
            [t.receivedOn, p.receivedOn && day(p.receivedOn)],
            [t.goods, p.goodsCents === null ? t.unknown : money(p.goodsCents)],
            [t.sellerShipping, p.sellerShippingCents > 0 ? money(p.sellerShippingCents) : null],
            [t.shipping, p.shippingCents > 0 ? money(p.shippingCents) : null],
            [t.fee, p.feeCents > 0 ? money(p.feeCents) : null],
            [t.otherCosts, p.otherCents > 0 ? money(p.otherCents) : null],
            [t.total, p.totalCents === null ? t.unknown : money(p.totalCents)],
          ]}
        />
        <p className={muted}>{r.fixed}</p>
      </div>
      <Field label={r.number} maxLength={50} autoComplete="off" {...form.bind('number')} />
      <Part title={r.buyer}>
        <Field label={r.buyerName} maxLength={200} {...form.bind('buyerName')} />
        <TextArea label={r.buyerAddress} required rows={2} maxLength={500} {...form.bind('buyerAddress')} />
        <p className={muted}>{r.remembered}</p>
      </Part>
      <Part title={r.purchase}>
        <SupplierFields form={form} />
        <Field label={t.externalId} required={false} autoComplete="off" {...form.bind('externalId')} />
        <SelectField
          label={t.paymentMethod}
          options={{ '': t.none, ...t.paymentMethods }}
          {...form.bind('paymentMethod')}
        />
        <Field label={r.reference} required={false} maxLength={300} {...form.bind('reference')} />
        <Field label={t.place} required={false} maxLength={200} {...form.bind('place')} />
      </Part>
      <Part title={r.issue}>
        <TextArea
          label={r.reason}
          required
          minLength={3}
          maxLength={500}
          placeholder={r.reasonHint}
          {...form.bind('reason')}
        />
        <TextArea label={r.enclosures} maxLength={1000} {...form.bind('enclosures')} />
        <Field label={r.issuedOn} type="date" max={today()} {...form.bind('issuedOn')} />
        <Field label={r.issuedAt} maxLength={100} {...form.bind('issuedAt')} />
      </Part>
      <ErrorText error={saving.error} />
      <DialogButtons label={r.done} pending={saving.isPending} onClose={onClose} />
    </form>
  )
}
