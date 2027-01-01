import { NOT_STATED, type PurchaseDetail, type SupplierVatType } from '@vw/shared'
import { useI18n } from '../i18n.tsx'
import { Field, SelectField, TextArea } from '../ui.tsx'
import type { useForm } from './common.tsx'

type Key = 'supplierVatType' | 'supplierName' | 'supplierAddress' | 'supplierUsername'

/** What is known about the seller. At a flea market it is recorded that there is no name. */
export function supplierOf(p: PurchaseDetail): Record<Key, string> {
  const unknown = p.source === 'local' ? NOT_STATED : ''
  return {
    supplierVatType: p.supplierVatType,
    supplierName: p.supplierName ?? unknown,
    supplierAddress: p.supplierAddress ?? unknown,
    supplierUsername: p.supplierUsername ?? '',
  }
}

export const supplierInput = (values: Record<Key, string>) => ({
  supplierVatType: values.supplierVatType as SupplierVatType,
  supplierName: values.supplierName,
  supplierAddress: values.supplierAddress,
  supplierUsername: values.supplierUsername,
})

export function SupplierFields({
  form,
}: {
  form: { bind: (key: Key) => ReturnType<ReturnType<typeof useForm>['bind']> }
}) {
  const { t } = useI18n()
  return (
    <>
      <SelectField label={t.supplierVatType} options={t.vatTypes} {...form.bind('supplierVatType')} />
      <Field label={t.username} required={false} autoComplete="off" {...form.bind('supplierUsername')} />
      <Field label={t.name} required={false} autoComplete="off" {...form.bind('supplierName')} />
      <TextArea label={t.address} rows={2} autoComplete="off" {...form.bind('supplierAddress')} />
    </>
  )
}
