/**
 * Where backups go.
 * - `off`: no directory is set, as during development
 * - `unmounted`: nothing is mounted at the directory, so backups would vanish with the container
 * - `unwritable`: the app may not write there
 * - `new`: ready to be set up
 * - `missing`: was set up, but the marker is gone. Usually a network share that is not connected
 * - `foreign`: holds backups of another installation
 */
export type BackupStore = 'off' | 'unmounted' | 'unwritable' | 'new' | 'missing' | 'foreign' | 'ready'

export type BackupError =
  'STORE_UNAVAILABLE' | 'STORAGE_FULL' | 'DATABASE_FAILED' | 'FILES_DAMAGED' | 'INTERRUPTED' | 'FAILED'

export interface BackupRun {
  id: string
  startedAt: string
  finishedAt: string | null
  manual: boolean
  error: BackupError | null
  /** Size of the saved database. */
  sizeBytes: number | null
  filesTotal: number | null
  filesCopied: number | null
  /** Receipts that are missing or no longer match their checksum. */
  filesDamaged: number | null
}

export interface BackupStatus {
  store: BackupStore
  /** Time of day of the nightly backup, in Germany. */
  time: string
  /** What is being done right now. Files are counted, the database is one step. */
  running: { step: 'database' | 'files'; done: number; total: number } | null
  lastSuccess: string | null
  /** The newest runs first. */
  runs: BackupRun[]
  /** Saved states that can be restored, the newest first. */
  copies: string[]
  /** What needs attention, for the notice on the overview. */
  warning: 'setup' | 'store' | 'failed' | 'late' | null
}

export type RestoreError =
  /** The current state could not be saved first. */
  | 'SAFETY_FAILED'
  | 'DAMAGED'
  | 'NEWER_VERSION'
  | 'INTERRUPTED'
  | 'FAILED'
  /** The database is restored, but something after it went wrong. */
  | 'INCOMPLETE'

export interface RestoreStatus {
  /** The saved state that is brought back. */
  copy: string
  active: boolean
  step: 'safety' | 'database' | 'files'
  done: number
  total: number
  error: RestoreError | null
  /** Receipts that the backup does not contain or only damaged. */
  filesLost: number
}
