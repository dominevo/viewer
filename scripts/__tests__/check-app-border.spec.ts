/** The border ratchet, run against a small app of its own; the one exception it makes, also against ours. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { importGraph } from '../app-border/graph.mjs'
import { APP_ENTRY, CAMERA_CONTRIBUTIONS } from '../app-border/line.mjs'
import { valueImports } from '../lib/value-imports.mjs'

const GUARD = join(__dirname, '..', 'check-app-border.mjs')
const KNOWN = 'src/lib/shared.ts -> src/clips/known.ts'

type Files = Readonly<Record<string, string>>
interface Outcome { readonly status: number | null; readonly out: string; readonly baseline: readonly string[] }

const APP: Files = {
  'app/(app)/(active-app)/(viewer)/camera/[id].tsx': "import { Page } from '../../../../../src/screens/CameraDetailScreen'\nexport default Page",
  'app/(app)/account.tsx': "import { Account } from '../../src/account/Account'\nexport default Account",
  'app/dev/gallery.tsx': "import { page } from '../../src/clips/page.js'\nexport default page",
  'src/screens/CameraDetailScreen.tsx': "import { page } from '../clips/page.js'\nimport { shared } from '../lib/shared.js'\nexport const Page = [page, shared]",
  'src/account/Account.tsx': "import { shared } from '../lib/shared.js'\nimport { held } from '../clips/held.js'\nexport const Account = [shared, held]",
  'src/lib/shared.ts': "import { known } from '../clips/known.js'\nexport const shared = known",
  'src/clips/page.ts': 'export const page = 1',
  'src/clips/page.web.ts': 'export const page = 2',
  'src/clips/known.ts': 'export const known = 1',
  'src/clips/held.ts': 'export const held = new Map()',
  'src/camera-proof/shell-core.ts': "export const SHELL_MODULES = { 'clips/held': () => require('../clips/held.js') }",
}

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function run(changed: Files, baseline: readonly string[], ...flags: readonly string[]): Outcome {
  const root = mkdtempSync(join(tmpdir(), 'app-border-'))
  roots.push(root)
  for (const [name, text] of Object.entries({ ...APP, ...changed })) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  const file = join(root, 'baseline.json')
  writeFileSync(file, JSON.stringify({ shellToCameras: baseline }))
  const r = spawnSync('node', [GUARD, '--root', root, '--baseline', file, ...flags], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}`, baseline: JSON.parse(readFileSync(file, 'utf8')).shellToCameras }
}

const account = (line: string): Files => ({ 'src/account/Account.tsx': `${line}\n${APP['src/account/Account.tsx']}` })

describe('check-app-border', () => {
  it('passes on the crossings of the baseline; a module of the shell in a camera folder and a dev route are none', () => {
    const { status, out } = run({}, [KNOWN])
    expect(out).toContain('1 import(s)')
    expect(status).toBe(0)
  })

  it.each([
    ['an import', "import { page } from '../clips/page.js'"],
    ['a re-export', "export { page } from '../clips/page.js'"],
    ['a dynamic import', "export const later = () => import('../clips/page.js')"],
    ['a require', "export const now = require('../clips/page.js')"],
    ['an import with one value among types', "import { type Page, page } from '../clips/page.js'"],
  ])('FAILS on %s added in the Shell, naming the file of each platform', (_, line) => {
    const { status, out } = run(account(line), [KNOWN])
    expect(status).toBe(1)
    expect(out).toContain('src/account/Account.tsx -> src/clips/page.ts\n')
    expect(out).toContain('src/account/Account.tsx -> src/clips/page.web.ts')
  })

  it('FAILS when the Shell takes a whole camera screen', () => {
    const { status, out } = run(account("import { Page } from '../screens/CameraDetailScreen.js'"), [KNOWN])
    expect(status).toBe(1)
    expect(out).toContain('src/account/Account.tsx -> src/screens/CameraDetailScreen.tsx')
  })

  it.each(["import type { Page } from '../clips/page.js'", "import { type Page } from '../clips/page.js'", "export type { Page } from '../clips/page.js'"])('lets a type through: %s', (line) => {
    expect(run(account(line), [KNOWN]).status).toBe(0)
  })

  it('FAILS on a baseline line whose import is gone, and --update takes it out', () => {
    const gone: Files = { 'src/lib/shared.ts': 'export const shared = 1' }
    const failed = run(gone, [KNOWN])
    expect(failed.status).toBe(1)
    expect(failed.out).toContain(KNOWN)
    const updated = run(gone, [KNOWN], '--update')
    expect(updated.status).toBe(0)
    expect(updated.baseline).toEqual([])
  })

  it('--update never adds a crossing', () => {
    const { status, baseline } = run(account("import { page } from '../clips/page.js'"), [KNOWN], '--update')
    expect(status).toBe(1)
    expect(baseline).toEqual([KNOWN])
  })

  describe('the one import the Shell may make: what Cameras contributes, from the app entry', () => {
    const contributions: Files = {
      'src/cameras/contributions.ts': "import { helper } from '../lib/only-cameras.js'\nexport const registerCameraContributions = () => [helper, import('../clips/page.js')]",
      'src/lib/only-cameras.ts': "import { page } from '../clips/page.js'\nexport const helper = page",
    }
    const entry = (...lines: readonly string[]): Files => ({ ...contributions, 'index.js': lines.join('\n') })
    const REGISTER = "require('./src/cameras/contributions').registerCameraContributions()"

    it('passes, and what the file reaches stays on the side of Cameras', () => {
      const { status, out } = run(entry(REGISTER), [KNOWN])
      expect(out).toContain('1 import(s)')
      expect(status).toBe(0)
    })

    it('FAILS on the same file from anywhere else in the Shell', () => {
      const { status, out } = run({ ...entry(REGISTER), ...account("import '../cameras/contributions.js'") }, [KNOWN])
      expect(status).toBe(1)
      expect(out).toContain('src/account/Account.tsx -> src/cameras/contributions.ts')
    })

    it('FAILS on another file of Cameras from the app entry', () => {
      const { status, out } = run(entry(REGISTER, "require('./src/clips/known')"), [KNOWN])
      expect(status).toBe(1)
      expect(out).toContain('index.js -> src/clips/known.ts')
    })

    it('in this app it is one file, asked for once, after the router', () => {
      const root = join(__dirname, '..', '..')
      const asked = valueImports(APP_ENTRY, readFileSync(join(root, APP_ENTRY), 'utf8'))
      const file = `./${CAMERA_CONTRIBUTIONS.replace(/\.ts$/, '')}`
      expect(asked.filter((s) => s === file)).toHaveLength(1)
      expect(asked.indexOf(file)).toBeGreaterThan(asked.indexOf('expo-router/entry'))
      const importers = [...importGraph(root)].filter(([, targets]) => targets.includes(CAMERA_CONTRIBUTIONS)).map(([from]) => from)
      expect(importers).toEqual([APP_ENTRY])
    })
  })

  it('--report counts the three sets and both directions', () => {
    const { out } = run({}, [KNOWN], '--report')
    expect(out).toContain('files: 4 only Cameras, 2 both, 3 only the Shell')
    expect(out).toContain('imports: 1 Shell to Cameras, 1 Cameras to Shell')
  })
})
