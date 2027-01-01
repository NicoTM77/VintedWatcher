import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The build copies the fonts next to the program. During development they come from the package. */
export function fontFile(name: 'DejaVuSans' | 'DejaVuSans-Bold') {
  const built = fileURLToPath(new URL(`../fonts/${name}.ttf`, import.meta.url))
  return existsSync(built)
    ? built
    : fileURLToPath(new URL(`../node_modules/dejavu-fonts-ttf/ttf/${name}.ttf`, import.meta.url))
}
