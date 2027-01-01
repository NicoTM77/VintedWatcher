import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { de as deRecords, en as enRecords } from './i18n-records.ts'

const en = {
  ...enRecords,
  overview: 'Overview',
  settings: 'Settings',
  signOut: 'Sign out',
  sourceCode: 'Source code',
  loading: 'Loading …',
  retry: 'Try again',
  cancel: 'Cancel',
  next: 'Continue',
  remove: 'Remove',
  email: 'Email',
  password: 'Password',
  language: 'Language',
  httpWarning: 'This connection is not encrypted. Use it for testing only.',
  no2faWarning: 'The second factor is switched off. Use this for testing only.',

  setupTitle: 'Set up VintedWatcher',
  setupText: 'Create the account for this installation. You find the setup code in the log of the container.',
  setupCode: 'Setup code',
  setupSubmit: 'Create account',
  passwordHint: 'At least 12 characters',

  signInTitle: 'Sign in',
  signIn: 'Sign in',
  signInPasskey: 'Sign in with passkey',
  or: 'or',
  passkeyNeeded: 'Your account is protected with a passkey. Please sign in with it.',
  passkeyNeedsHttps: 'Passkeys only work over HTTPS. Open the app through its HTTPS address.',
  codeTitle: 'Confirm it is you',
  codeText: 'Enter the 6-digit code from your authenticator app.',
  code: 'Code',
  useRecovery: 'Use a recovery code',
  useApp: 'Use the authenticator app',
  recoveryText: 'Enter one of your recovery codes. Each works only once.',
  recoveryCode: 'Recovery code',
  startOver: 'Start over',

  enrollTitle: 'Protect your account',
  enrollText: 'A password alone is not enough, because this app holds tax records. Choose a second factor.',
  passkey: 'Passkey',
  passkeys: 'Passkeys',
  passkeyText: 'Sign in with Face ID, Touch ID or your device code. The easiest way.',
  passkeyAdd: 'Add passkey',
  passkeyName: 'Name, for example iPhone',
  passkeyNone: 'No passkey yet.',
  passkeyUnnamed: 'Passkey',
  passkeyRemoveConfirm: 'Remove this passkey? You can no longer sign in with it.',
  totp: 'Authenticator app',
  totpText:
    'An app on your phone shows a new code every 30 seconds. Includes recovery codes for emergencies.',
  totpSetup: 'Set up authenticator app',
  totpOn: 'Active',
  totpOff: 'Not set up',
  totpDisable: 'Turn off',
  totpPassword: 'Enter your password to continue.',
  totpScan: 'Scan this code with your authenticator app. Then enter the 6 digits it shows.',
  totpManual: 'Cannot scan? Enter this key instead:',
  recoveryTitle: 'Save your recovery codes',
  recoverySave:
    'With these codes you can sign in if you lose your phone. Each works once. Keep them somewhere safe, they are not shown again.',
  recoverySaved: 'I have saved them',
  recoveryNew: 'New recovery codes',
  copy: 'Copy',
  copied: 'Copied',

  noticeDevice: 'Login from a new device',
  noticeFailed: (n: number) => `${n} failed login attempts since your last check`,
  noticeHint: 'If this was not you, change your password and end all other sessions.',
  noticeOk: 'That is fine',
  noticeCheck: 'Check',

  changePassword: 'Change password',
  currentPassword: 'Current password',
  newPassword: 'New password',
  passwordChanged: 'Password changed. All other sessions have ended.',
  sessions: 'Active sessions',
  thisDevice: 'This device',
  lastSeen: 'Last active',
  endSession: 'End',
  endOthers: 'End all others',
  history: 'Login history',
  historyMore: 'Show more',
  newDevice: 'New device',
  unknownDevice: 'Unknown device',

  loginAgainTitle: 'Please sign in again',
  loginAgainText: 'This change needs a recent login. Sign in again and repeat it within 10 minutes.',

  methods: {
    password: 'Password',
    totp: 'Authenticator app',
    recovery_code: 'Recovery code',
    passkey: 'Passkey',
  },
  events: {
    setup: 'Account created',
    login_success: 'Signed in',
    login_failure: 'Login failed',
    password_accepted: 'Password correct, second factor requested',
    logout: 'Signed out',
    totp_enabled: 'Authenticator app set up',
    totp_disabled: 'Authenticator app turned off',
    recovery_codes_created: 'New recovery codes created',
    passkey_added: 'Passkey added',
    passkey_removed: 'Passkey removed',
    password_changed: 'Password changed',
    session_ended: 'Session ended',
    backup_downloaded: 'Backup downloaded',
    backup_restored: 'Backup restored',
  },
  errors: {
    ...enRecords.recordErrors,
    OFFLINE: 'No connection to the server.',
    INVALID_EMAIL_OR_PASSWORD: 'Email or password is wrong.',
    INVALID_PASSWORD: 'The password is wrong.',
    INVALID_CODE: 'The code is wrong or has expired.',
    INVALID_BACKUP_CODE: 'This recovery code is wrong or was already used.',
    INVALID_TWO_FACTOR_COOKIE: 'The login took too long. Please start over.',
    TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Too many wrong codes. Please start over.',
    ACCOUNT_TEMPORARILY_LOCKED: 'Too many wrong codes. Try again in 15 minutes or use a passkey.',
    INVALID_SETUP_CODE: 'The setup code is wrong.',
    INVALID_INPUT: 'Please check your input.',
    WRONG_ORIGIN: 'The address in the browser does not match PUBLIC_URL of the server.',
    TOO_MANY_ATTEMPTS: 'Too many failed attempts. Please wait a few minutes.',
    TOO_MANY_REQUESTS: 'Too many requests. Please wait a minute.',
    BUSY: 'The server is busy. Please try again.',
    PASSKEY_CANCELLED: 'The passkey was not used. Please try again.',
    PASSKEY_EXISTS: 'This device already has a passkey for the app.',
    OTHER: 'Something went wrong. Please try again.',
  } as Record<string, string>,
}
type Texts = typeof en

const de: Texts = {
  ...deRecords,
  overview: 'Übersicht',
  settings: 'Einstellungen',
  signOut: 'Abmelden',
  sourceCode: 'Quellcode',
  loading: 'Wird geladen …',
  retry: 'Erneut versuchen',
  cancel: 'Abbrechen',
  next: 'Weiter',
  remove: 'Entfernen',
  email: 'E-Mail',
  password: 'Passwort',
  language: 'Sprache',
  httpWarning: 'Diese Verbindung ist nicht verschlüsselt. Nur zum Testen verwenden.',
  no2faWarning: 'Der zweite Faktor ist ausgeschaltet. Nur zum Testen verwenden.',

  setupTitle: 'VintedWatcher einrichten',
  setupText:
    'Lege das Konto für diese Installation an. Den Einrichtungscode findest du im Log des Containers.',
  setupCode: 'Einrichtungscode',
  setupSubmit: 'Konto anlegen',
  passwordHint: 'Mindestens 12 Zeichen',

  signInTitle: 'Anmelden',
  signIn: 'Anmelden',
  signInPasskey: 'Mit Passkey anmelden',
  or: 'oder',
  passkeyNeeded: 'Dein Konto ist mit einem Passkey geschützt. Bitte melde dich damit an.',
  passkeyNeedsHttps: 'Passkeys funktionieren nur über HTTPS. Öffne die App über ihre HTTPS-Adresse.',
  codeTitle: 'Bestätige, dass du es bist',
  codeText: 'Gib den 6-stelligen Code aus deiner Authenticator-App ein.',
  code: 'Code',
  useRecovery: 'Wiederherstellungscode verwenden',
  useApp: 'Authenticator-App verwenden',
  recoveryText: 'Gib einen deiner Wiederherstellungscodes ein. Jeder gilt nur einmal.',
  recoveryCode: 'Wiederherstellungscode',
  startOver: 'Von vorn beginnen',

  enrollTitle: 'Schütze dein Konto',
  enrollText:
    'Ein Passwort allein reicht nicht, weil hier Steuerunterlagen liegen. Wähle einen zweiten Faktor.',
  passkey: 'Passkey',
  passkeys: 'Passkeys',
  passkeyText: 'Anmelden mit Face ID, Touch ID oder Gerätecode. Der einfachste Weg.',
  passkeyAdd: 'Passkey hinzufügen',
  passkeyName: 'Name, zum Beispiel iPhone',
  passkeyNone: 'Noch kein Passkey.',
  passkeyUnnamed: 'Passkey',
  passkeyRemoveConfirm: 'Diesen Passkey entfernen? Du kannst dich dann nicht mehr damit anmelden.',
  totp: 'Authenticator-App',
  totpText:
    'Eine App auf dem Handy zeigt alle 30 Sekunden einen neuen Code. Mit Wiederherstellungscodes für den Notfall.',
  totpSetup: 'Authenticator-App einrichten',
  totpOn: 'Aktiv',
  totpOff: 'Nicht eingerichtet',
  totpDisable: 'Ausschalten',
  totpPassword: 'Gib dein Passwort ein, um fortzufahren.',
  totpScan: 'Scanne diesen Code mit deiner Authenticator-App. Gib dann die 6 Ziffern ein, die sie anzeigt.',
  totpManual: 'Scannen geht nicht? Gib stattdessen diesen Schlüssel ein:',
  recoveryTitle: 'Wiederherstellungscodes sichern',
  recoverySave:
    'Mit diesen Codes kommst du in dein Konto, falls du dein Handy verlierst. Jeder gilt einmal. Bewahre sie sicher auf, sie werden nicht noch einmal angezeigt.',
  recoverySaved: 'Ich habe sie gesichert',
  recoveryNew: 'Neue Wiederherstellungscodes',
  copy: 'Kopieren',
  copied: 'Kopiert',

  noticeDevice: 'Anmeldung von einem neuen Gerät',
  noticeFailed: (n) => `${n} fehlgeschlagene Anmeldungen seit deiner letzten Prüfung`,
  noticeHint: 'Wenn du das nicht warst, ändere dein Passwort und beende alle anderen Sitzungen.',
  noticeOk: 'Das war ich',
  noticeCheck: 'Prüfen',

  changePassword: 'Passwort ändern',
  currentPassword: 'Aktuelles Passwort',
  newPassword: 'Neues Passwort',
  passwordChanged: 'Passwort geändert. Alle anderen Sitzungen wurden beendet.',
  sessions: 'Aktive Sitzungen',
  thisDevice: 'Dieses Gerät',
  lastSeen: 'Zuletzt aktiv',
  endSession: 'Beenden',
  endOthers: 'Alle anderen beenden',
  history: 'Anmeldeverlauf',
  historyMore: 'Mehr anzeigen',
  newDevice: 'Neues Gerät',
  unknownDevice: 'Unbekanntes Gerät',

  loginAgainTitle: 'Bitte melde dich neu an',
  loginAgainText:
    'Für diese Änderung ist eine frische Anmeldung nötig. Melde dich neu an und wiederhole sie innerhalb von 10 Minuten.',

  methods: {
    password: 'Passwort',
    totp: 'Authenticator-App',
    recovery_code: 'Wiederherstellungscode',
    passkey: 'Passkey',
  },
  events: {
    setup: 'Konto angelegt',
    login_success: 'Angemeldet',
    login_failure: 'Anmeldung fehlgeschlagen',
    password_accepted: 'Passwort richtig, zweiter Faktor angefragt',
    logout: 'Abgemeldet',
    totp_enabled: 'Authenticator-App eingerichtet',
    totp_disabled: 'Authenticator-App ausgeschaltet',
    recovery_codes_created: 'Neue Wiederherstellungscodes erstellt',
    passkey_added: 'Passkey hinzugefügt',
    passkey_removed: 'Passkey entfernt',
    password_changed: 'Passwort geändert',
    session_ended: 'Sitzung beendet',
    backup_downloaded: 'Datensicherung heruntergeladen',
    backup_restored: 'Datensicherung wiederhergestellt',
  },
  errors: {
    ...deRecords.recordErrors,
    OFFLINE: 'Keine Verbindung zum Server.',
    INVALID_EMAIL_OR_PASSWORD: 'E-Mail oder Passwort ist falsch.',
    INVALID_PASSWORD: 'Das Passwort ist falsch.',
    INVALID_CODE: 'Der Code ist falsch oder abgelaufen.',
    INVALID_BACKUP_CODE: 'Dieser Wiederherstellungscode ist falsch oder wurde schon benutzt.',
    INVALID_TWO_FACTOR_COOKIE: 'Die Anmeldung hat zu lange gedauert. Bitte beginne von vorn.',
    TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Zu viele falsche Codes. Bitte beginne von vorn.',
    ACCOUNT_TEMPORARILY_LOCKED:
      'Zu viele falsche Codes. Versuche es in 15 Minuten erneut oder nutze einen Passkey.',
    INVALID_SETUP_CODE: 'Der Einrichtungscode ist falsch.',
    INVALID_INPUT: 'Bitte prüfe deine Eingaben.',
    WRONG_ORIGIN: 'Die Adresse im Browser stimmt nicht mit PUBLIC_URL des Servers überein.',
    TOO_MANY_ATTEMPTS: 'Zu viele Fehlversuche. Bitte warte ein paar Minuten.',
    TOO_MANY_REQUESTS: 'Zu viele Anfragen. Bitte warte eine Minute.',
    BUSY: 'Der Server ist ausgelastet. Bitte versuche es erneut.',
    PASSKEY_CANCELLED: 'Der Passkey wurde nicht verwendet. Bitte versuche es erneut.',
    PASSKEY_EXISTS: 'Dieses Gerät hat schon einen Passkey für die App.',
    OTHER: 'Etwas ist schiefgelaufen. Bitte versuche es erneut.',
  },
}

export const languages = { de, en }
export type Language = keyof typeof languages

interface I18n {
  t: Texts
  language: Language
  setLanguage: (language: Language) => void
  dateTime: (iso: string) => string
  /** A plain day such as 2027-01-31. */
  month: (index: number) => string
  day: (date: string) => string
  money: (cents: number) => string
  /** An amount the way it is typed into a field. */
  moneyInput: (cents: number | null) => string
}
const Context = createContext<I18n | null>(null)

const stored = (): Language => (localStorage.getItem('language') === 'en' ? 'en' : 'de')

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(stored)
  useEffect(() => {
    document.documentElement.lang = language
    localStorage.setItem('language', language)
  }, [language])
  const locale = language === 'de' ? 'de-DE' : 'en-GB'
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const moneyFormat = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' })
  const value = {
    t: languages[language],
    language,
    setLanguage,
    dateTime: (iso: string) => format.format(new Date(iso)),
    month: (index: number) =>
      new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, index)),
    day: (date: string) => dayFormat.format(new Date(date)),
    money: (cents: number) => moneyFormat.format(cents / 100),
    moneyInput: (cents: number | null) =>
      cents === null ? '' : (cents / 100).toFixed(2).replace('.', language === 'de' ? ',' : '.'),
  }
  return <Context value={value}>{children}</Context>
}

export function useI18n() {
  const value = useContext(Context)
  if (!value) throw new Error('I18nProvider is missing')
  return value
}
