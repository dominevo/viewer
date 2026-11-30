/**
 * The shipped language set for the guards, read from the ONE module that owns it
 * (`shared/app-locales.ts`) so a script never spells `['en', 'it']` itself.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

export function loadAppLocales(root = ROOT) {
  const src = readFileSync(join(root, 'shared', 'app-locales.ts'), 'utf8')
  const m = /APP_LOCALES\s*=\s*\[([^\]]*)\]/.exec(src)
  if (m === null) throw new Error('shared/app-locales.ts: APP_LOCALES not found')
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}
