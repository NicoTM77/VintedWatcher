import { createHash, randomBytes } from 'node:crypto'
import type { AuthEvent, AuthEventType, AuthMethod, LoginNotices } from '@vw/shared'
import { and, count, desc, eq, isNull, lt, sql } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { authEvent } from '../db/schema.ts'

/** Fewer failures than this are usually typing mistakes and cause no notice. */
const NOTICE_FAILURES = 3
const MAX_USER_AGENT = 300

export interface EventInput {
  type: AuthEventType
  method?: AuthMethod | null
  ip: string
  userAgent: string | undefined
  /** Value of the device cookie, for successful logins. */
  device?: string | undefined
}

export const newDeviceId = () => randomBytes(24).toString('base64url')

const toEvent = (row: typeof authEvent.$inferSelect): AuthEvent => ({
  id: row.id,
  at: row.at.toISOString(),
  type: row.type,
  method: row.method,
  ip: row.ip,
  userAgent: row.userAgent,
  newDevice: row.newDevice,
})

export async function recordEvent(db: Db, input: EventInput) {
  const deviceHash = input.device ? createHash('sha256').update(input.device).digest('hex') : null
  let newDevice = false
  if (input.type === 'login_success') {
    const logins = eq(authEvent.type, 'login_success')
    const [any] = await db.select({ id: authEvent.id }).from(authEvent).where(logins).limit(1)
    const [known] = deviceHash
      ? await db
          .select({ id: authEvent.id })
          .from(authEvent)
          .where(and(logins, eq(authEvent.deviceHash, deviceHash)))
          .limit(1)
      : []
    newDevice = any !== undefined && known === undefined
  }
  await db.insert(authEvent).values({
    type: input.type,
    method: input.method ?? null,
    ip: input.ip,
    userAgent: input.userAgent?.slice(0, MAX_USER_AGENT) ?? null,
    deviceHash,
    newDevice,
  })
}

export async function listEvents(db: Db, limit: number, offset: number) {
  const rows = await db
    .select()
    .from(authEvent)
    .orderBy(desc(authEvent.at), desc(authEvent.id))
    .limit(limit)
    .offset(offset)
  return rows.map(toEvent)
}

export async function loginNotices(db: Db): Promise<LoginNotices> {
  const open = isNull(authEvent.acknowledgedAt)
  const devices = await db
    .select()
    .from(authEvent)
    .where(and(open, eq(authEvent.newDevice, true)))
    .orderBy(desc(authEvent.at))
    .limit(5)
  const [failed] = await db
    .select({ n: count() })
    .from(authEvent)
    .where(and(open, eq(authEvent.type, 'login_failure')))
  const failures = failed?.n ?? 0
  return { newDevices: devices.map(toEvent), failedAttempts: failures >= NOTICE_FAILURES ? failures : 0 }
}

export async function acknowledgeNotices(db: Db) {
  await db.update(authEvent).set({ acknowledgedAt: new Date() }).where(isNull(authEvent.acknowledgedAt))
}

/** Only failed logins can be caused by strangers. Without a limit they could fill the disk. */
const MAX_FAILURES_KEPT = 20_000

export async function deleteOldEvents(db: Db, days: number, maxFailures = MAX_FAILURES_KEPT) {
  await db.execute(sql`delete from auth_event where type = 'login_failure' and at <= (
    select at from auth_event where type = 'login_failure' order by at desc offset ${maxFailures} limit 1)`)
  await db.delete(authEvent).where(lt(authEvent.at, new Date(Date.now() - days * 86_400_000)))
}
