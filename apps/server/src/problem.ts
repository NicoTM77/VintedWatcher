import type { z } from 'zod'

/** An expected error. The code is sent to the interface, which translates it. */
export class Problem extends Error {
  readonly statusCode: number
  readonly code: string
  constructor(statusCode: number, code: string) {
    super(code)
    this.statusCode = statusCode
    this.code = code
  }
}
export const notFound = () => new Problem(404, 'NOT_FOUND')

/** Checks input. Rules with their own code in capitals report it, everything else is INVALID_INPUT. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  const codes = result.error.issues.flatMap((i) => [
    i.message,
    ...('errors' in i ? i.errors.flat().map((e) => e.message) : []),
  ])
  throw new Problem(400, codes.find((m) => /^[A-Z_]+$/.test(m)) ?? 'INVALID_INPUT')
}
