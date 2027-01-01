import { createHash, randomInt } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db } from '../db/index.ts'
import { setupCode, user } from '../db/schema.ts'

// No 0/O, 1/I/L: the code is read from a log and typed in by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const hash = (code: string) =>
  createHash('sha256')
    .update(code.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .digest('hex')

export async function accountExists(db: Db) {
  return (await db.select({ id: user.id }).from(user).limit(1)).length > 0
}

/** Replaces any earlier code and returns the new one. Only its hash is stored. */
export async function createSetupCode(db: Db) {
  const chars = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  await db.transaction(async (tx) => {
    await tx.delete(setupCode)
    await tx.insert(setupCode).values({ hash: hash(chars) })
  })
  return chars.match(/.{4}/g)?.join('-') ?? chars
}

/** Deletes the code if it matches, so that it works exactly once even for parallel requests. */
export async function consumeSetupCode(db: Db, code: string) {
  const rows = await db
    .delete(setupCode)
    .where(eq(setupCode.hash, hash(code)))
    .returning()
  return rows.length === 1
}
