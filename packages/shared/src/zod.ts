import { z } from 'zod'

// Without this, Zod tries to generate code at runtime, which the content security policy blocks.
// It must run before the first schema is created, so every schema file imports Zod from here.
z.config({ jitless: true })

export { z }
