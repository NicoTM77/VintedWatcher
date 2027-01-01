import { cp, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { build } from 'esbuild'

// One bundled file, so that Node has less to load into memory. Only sharp has native parts and
// stays a package. It is therefore the only entry under "dependencies" in package.json.
await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: ['src/main.ts'],
  outdir: 'dist/src',
  // Parts that are imported later, such as the one for PDFs, are only loaded when they are needed.
  splitting: true,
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
  plugins: [
    {
      name: 'character-data',
      // The default reads a file next to the package, which is not there after bundling.
      setup(build) {
        build.onResolve({ filter: /^#binary-trie$/ }, (args) => ({
          path: join(args.resolveDir, 'binaryTrie.browser.js'),
        }))
      },
    },
  ],
})
await cp('migrations', 'dist/migrations', { recursive: true })
// Fonts for the PDFs, with their licence.
for (const name of ['ttf/DejaVuSans.ttf', 'ttf/DejaVuSans-Bold.ttf', 'LICENSE'])
  await cp(`node_modules/dejavu-fonts-ttf/${name}`, `dist/fonts/${basename(name)}`)
