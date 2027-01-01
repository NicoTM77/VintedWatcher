import { useSuspenseQuery } from '@tanstack/react-query'
import type { platforms, SalesAccount, SaleVatType, Scope } from '@vw/shared'
import { useState } from 'react'
import { api, queries } from '../api.ts'
import { useI18n } from '../i18n.tsx'
import { Button, Card, Checkbox, Choice, Dialog, ErrorText, Field, SelectField } from '../ui.tsx'
import { DialogButtons, muted, submit, useForm, useSave } from './common.tsx'

export function SalesAccounts() {
  const { t } = useI18n()
  const { data } = useSuspenseQuery(queries.accounts)
  const [editing, setEditing] = useState<SalesAccount | 'new' | null>(null)
  return (
    <Card
      title={t.accounts}
      action={
        <Button look="secondary" onClick={() => setEditing('new')}>
          {t.addAccount}
        </Button>
      }
    >
      <p className={muted}>{t.accountsText}</p>
      <ul className="divide-y divide-stone-200 dark:divide-stone-700">
        {data.map((account) => (
          <li key={account.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{account.name}</p>
              <p className={muted}>
                {t.platforms[account.platform]} · {t.scopes[account.defaultScope]}
                {!account.isActive && ` · ${t.accountInactive}`}
              </p>
            </div>
            <Button look="link" onClick={() => setEditing(account)}>
              {t.edit}
            </Button>
          </li>
        ))}
      </ul>
      {editing && (
        <AccountDialog account={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </Card>
  )
}

function AccountDialog({ account, onClose }: { account: SalesAccount | undefined; onClose: () => void }) {
  const { t } = useI18n()
  const form = useForm({
    name: account?.name ?? '',
    platform: (account?.platform ?? 'vinted') as string,
    defaultScope: (account?.defaultScope ?? 'business') as string,
    defaultVatType: (account?.defaultVatType ?? '') as string,
    isActive: account?.isActive ?? true,
  })
  const v = form.values
  const saving = useSave<void, unknown>(() => {
    const input = {
      name: v.name,
      platform: v.platform as (typeof platforms)[number],
      defaultScope: v.defaultScope as Scope,
      defaultVatType: (v.defaultVatType || null) as SaleVatType | null,
      isActive: v.isActive,
    }
    return account ? api.updateAccount(account.id, input) : api.createAccount(input)
  }, onClose)
  return (
    <Dialog title={account ? t.edit : t.addAccount} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit(() => saving.mutate())}>
        <Field label={t.name} maxLength={80} autoComplete="off" {...form.bind('name')} />
        <SelectField label={t.platform} options={t.platforms} {...form.bind('platform')} />
        <Choice
          label={t.defaultScope}
          options={t.scopes}
          value={v.defaultScope as Scope}
          onChange={(defaultScope) => form.set({ defaultScope })}
        />
        {v.defaultScope === 'business' && (
          <SelectField
            label={t.defaultVatType}
            options={{ '': t.none, ...t.saleVatTypes }}
            {...form.bind('defaultVatType')}
          />
        )}
        {account && (
          <Checkbox
            label={t.accountActive}
            checked={v.isActive}
            onChange={(e) => form.set({ isActive: e.target.checked })}
          />
        )}
        <ErrorText error={saving.error} />
        <DialogButtons label={t.save} pending={saving.isPending} onClose={onClose} />
      </form>
    </Dialog>
  )
}
