import { type ChildProcess, spawn } from 'node:child_process'

export type Tool = 'pg_dump' | 'pg_restore' | 'psql'
/** Starts a program of PostgreSQL. Tests run them inside the database container. */
export type StartTool = (tool: Tool, args: string[], databaseUrl?: string) => ChildProcess

/** Login details as environment variables, because arguments are visible in the process list. */
export function connectionEnv(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl)
  const ssl = url.searchParams.get('sslmode')
  return {
    PGHOST: decodeURIComponent(url.hostname),
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    ...(ssl ? { PGSSLMODE: ssl } : {}),
  }
}

export const startTool: StartTool = (tool, args, databaseUrl) =>
  spawn(tool, args, {
    env: { PATH: process.env.PATH, ...(databaseUrl ? connectionEnv(databaseUrl) : {}) },
  })

/** Waits for the end and fails with what the program had to say. */
export function finished(tool: Tool, child: ChildProcess): Promise<void> {
  let messages = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    if (messages.length < 2000) messages += chunk.toString()
  })
  const result = new Promise<void>((resolve, reject) => {
    child.once('error', (error) => reject(new ToolError(`${tool} could not be started: ${error.message}`)))
    child.once('close', (code, signal) => {
      if (code === 0) resolve()
      else reject(new ToolError(`${tool} ended with ${code ?? signal}: ${messages.trim()}`))
    })
  })
  // It may fail before anyone waits for it.
  result.catch(() => {})
  return result
}

export class ToolError extends Error {}
