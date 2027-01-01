import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'
import * as schema from './schema.ts'

const MIGRATION_LOCK = 72_616_001

export function connect(url: string) {
  const pool = new pg.Pool({ connectionString: url, max: 5 })
  return { pool, db: drizzle(pool, { schema }) }
}

export type Db = ReturnType<typeof connect>['db']

/** Applies pending migrations. The lock stops two starting containers from doing so at once. */
export async function runMigrations(pool: pg.Pool, folder: string) {
  const client = await pool.connect()
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK])
    await migrate(drizzle(client), { migrationsFolder: folder })
  } finally {
    await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]).catch(() => {})
    client.release()
  }
}
