/**
 * The system dialogs, held out of the app.
 *
 * `Alert.alert` is `static alert() {}` in react-native-web 0.21 — an empty
 * function body. Any call site that reaches it directly is silent on the
 * browser and the PWA: a confirmation never opens (so the write below it never
 * runs) and a one-button notice never says the download failed. That is not a
 * theoretical risk, it is what this repo shipped: 49 direct calls across 14
 * files, 19 of them gating a write, discovered only when the operator found
 * group assignment completely dead from a browser.
 *
 * A type check cannot see it — `Alert.alert(…)` is perfectly well typed on
 * every platform. Only a source guard can.
 *
 * ## The rule
 *
 * App code calls `useConfirm()` / `useNotice()` / `usePrompt()`
 * (`components/ui/confirm.tsx`), which draw ONE themed dialog on iOS, Android
 * and the web. NO module reaches `Alert`, and none calls `window.alert` /
 * `window.confirm` / `window.prompt` (unthemed in a browser, absent on a
 * phone). There is no allowlist: the native adapter that used to hand off to
 * the system alert (`system-alert.ts`) is gone, and must stay gone.
 *
 * Dialogs the OS itself draws (a permission request, a profile install) are
 * not `Alert` calls and are not this guard's business.
 *
 * ## What this guard does NOT cover
 *
 * It reads text, so it cannot see a call assembled at runtime
 * (`RN['Alert'].alert`). Nothing in this repo does that, and the behavioural
 * gates in `confirm-surface.spec.ts` are what actually prove the surface
 * works; this guard only stops the old shape from being pasted back.
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()

/**
 * Directories the rule does not apply to.
 *
 * `__tests__` — a spec cannot ship a mute button to the operator.
 * `src/testing` — the harness; `native-stubs/react-native.tsx` re-exports
 *   react-native-web wholesale, `Alert` included.
 */
function isExempt(rel: string): boolean {
  return rel.includes('__tests__') || rel.startsWith('src/testing/')
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || entry === 'node_modules') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full))
      continue
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue
    out.push(relative(ROOT, full))
  }
  return out
}

const FILES: readonly string[] = [
  ...sourceFiles(join(ROOT, 'src')),
  ...sourceFiles(join(ROOT, 'app')),
  ...sourceFiles(join(ROOT, 'embed', 'src')),
].filter((rel) => !isExempt(rel))

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8')
}

/** Comments name the banned shapes all the time; only code can call them. */
function code(rel: string): string {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

describe('no source calls a system dialog', () => {
  it('scans a plausible amount of source — an empty walk would pass vacuously', () => {
    expect(FILES.length).toBeGreaterThan(200)
  })

  it('has no `Alert.alert(` / `Alert.prompt(` anywhere', () => {
    const offenders = FILES.filter((rel) => /\bAlert\.(alert|prompt)\s*\(/.test(code(rel)))
    expect(offenders).toEqual([])
  })

  it('imports `Alert` from react-native nowhere', () => {
    // Catches the half-migrated shape too: an import left behind is a call
    // waiting to be re-added, and `TriangleAlert` (an icon) must not trip it.
    const offenders = FILES.filter((rel) => {
      const imports = [...read(rel).matchAll(/import\s*\{([^}]*)\}\s*from\s*'react-native'/g)]
      return imports.some((m) =>
        (m[1] ?? '')
          .split(',')
          .map((name) => name.trim())
          .includes('Alert'),
      )
    })
    expect(offenders).toEqual([])
  })

  it('has no `window.alert(` / `window.confirm(` / `window.prompt(`, nor a bare `alert(`', () => {
    // `confirm(` and `prompt(` are NOT matched bare: `const confirm =
    // useConfirm()` is the sanctioned call shape.
    const offenders = FILES.filter((rel) => {
      const src = code(rel)
      return (
        /\b(?:window|globalThis)\s*\??\.\s*(?:confirm|alert|prompt)\s*\(/.test(src) ||
        /(^|[^.\w$])alert\s*\(/m.test(src)
      )
    })
    expect(offenders).toEqual([])
  })

  it('the native system-alert adapter stays deleted', () => {
    expect(existsSync(join(ROOT, 'src/components/ui/system-alert.ts'))).toBe(false)
    expect(FILES.filter((rel) => read(rel).includes('system-alert.js'))).toEqual([])
  })
})
