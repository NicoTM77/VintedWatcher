import type { ReactNode } from 'react'
import { type Language, languages, useI18n } from '../i18n.tsx'

export function LanguageSelect() {
  const { t, language, setLanguage } = useI18n()
  return (
    <select
      aria-label={t.language}
      value={language}
      onChange={(e) => setLanguage(e.target.value as Language)}
      className="min-h-11 rounded-lg bg-transparent px-2 text-base sm:text-sm"
    >
      {Object.keys(languages).map((code) => (
        <option key={code} value={code} className="bg-white dark:bg-stone-800">
          {code === 'de' ? 'Deutsch' : 'English'}
        </option>
      ))}
    </select>
  )
}

/** Centred page for everything before the login is complete. */
export function AuthFrame({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-8">
      <header>
        <img src="/icon.svg" alt="" className="mb-5 size-12" />
        <h1 className="text-2xl font-semibold text-balance">{title}</h1>
        {text && <p className="mt-2 text-stone-600 dark:text-stone-300">{text}</p>}
      </header>
      {children}
      <footer className="-ml-2">
        <LanguageSelect />
      </footer>
    </main>
  )
}
