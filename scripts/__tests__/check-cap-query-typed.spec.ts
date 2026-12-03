/**
 * The untyped-call ratchet: grows → fails, shrinks → fails until lowered,
 * equal → passes. Runs the guard against a throwaway tree.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const GUARD = join(__dirname, '..', 'check-cap-query-typed.mjs')

function tree(files: Readonly<Record<string, string>>, baseline: number): { root: string; baselineFile: string } {
  const dir = mkdtempSync(join(tmpdir(), 'cap-typed-'))
  const root = join(dir, 'src')
  for (const [name, text] of Object.entries(files)) {
    const file = join(root, name)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, text)
  }
  const baselineFile = join(dir, 'baseline.json')
  writeFileSync(baselineFile, JSON.stringify({ untyped: baseline }))
  return { root, baselineFile }
}

function run(root: string, baselineFile: string): { status: number | null; out: string } {
  const r = spawnSync('node', [GUARD, '--root', root, '--baseline', baselineFile], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

const TWO_UNTYPED = {
  'a.ts': "await capQueryUntyped(client, cap, 'x')\nawait capMutateOrThrowUntyped(client, cap, 'y', {})\n",
  'b.ts': "await capQuery(client, 'deviceManager', 'listAll', {})\n",
}

describe('check-cap-query-typed', () => {
  it('passes when the count equals the baseline (typed calls and comments are not counted)', () => {
    const { root, baselineFile } = tree({ ...TWO_UNTYPED, 'c.ts': '// capQueryUntyped(x)\n/* capMutateUntyped(y) */\n' }, 2)
    expect(run(root, baselineFile).status).toBe(0)
  })

  it('FAILS when a new untyped call is added', () => {
    const { root, baselineFile } = tree({ ...TWO_UNTYPED, 'new.ts': 'await capMutateUntyped(c, cap, m, {})\n' }, 2)
    const result = run(root, baselineFile)
    expect(result.status).toBe(1)
    expect(result.out).toContain('grew: 3 > baseline 2')
  })

  it('FAILS when the count shrank and the baseline was not lowered', () => {
    const { root, baselineFile } = tree(TWO_UNTYPED, 5)
    const result = run(root, baselineFile)
    expect(result.status).toBe(1)
    expect(result.out).toContain('--update')
  })

  it('counts every call to the typed names inside src/plugins (the kit forwards plain strings)', () => {
    const { root, baselineFile } = tree({ 'plugins/kit.ts': 'return capQuery(client, cap, method, input)\n' }, 0)
    expect(run(root, baselineFile).status).toBe(1)
  })

  it('ignores specs', () => {
    const { root, baselineFile } = tree({ '__tests__/x.spec.ts': 'capQueryUntyped(c, a, b)\n' }, 0)
    expect(run(root, baselineFile).status).toBe(0)
  })
})
