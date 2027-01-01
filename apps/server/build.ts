import { cp, rm } from 'node:fs/promises'
import { build } from 'esbuild'

// One bundled file, so that Node has less to load into memory. Only sharp has native parts and
// stays a package. It is therefore the only entry under "dependencies" in package.json.
await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/src/main.js',
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  minifySyntax: true,
  legalComments: 'linked',
  external: ['pg-native', 'sharp'],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'info',
})
await cp('migrations', 'dist/migrations', { recursive: true })
