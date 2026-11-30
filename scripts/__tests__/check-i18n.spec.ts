/**
 * The translation guard: what it calls user-visible text, what it lets
 * through, and that the live tree is clean (the gate itself runs in
 * `ts-check`; this spec pins the rules so a loosened rule fails here).
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { census, checkDynamicKeys, flatten, localeReport, scanSource } from '../check-i18n.mjs'
import { familyValues } from '../i18n-dynamic-keys.mjs'

interface Finding {
  readonly where: string
  readonly text: string
}

const texts = (src: string, file = 'src/screens/Example.tsx'): readonly string[] =>
  scanSource(file, src).strings.map((f: Finding) => f.text)

const keys = (src: string, file = 'src/screens/Example.tsx'): readonly string[] =>
  [...scanSource(file, src).keys, ...scanSource(file, src).keyLiterals].map((k: { key: string }) => k.key)

describe('hard-coded text', () => {
  it('flags JSX text, UI props, rendered literals and labels chosen in code', () => {
    expect(texts('const A = () => <Text>Assign to person</Text>')).toEqual(['Assign to person'])
    expect(texts('const A = () => <TextInput placeholder="Person name…" />')).toEqual(['Person name…'])
    expect(texts('const A = () => <Pressable accessibilityLabel="Initial audio" />')).toEqual(['Initial audio'])
    expect(texts("const A = (on: boolean) => <Text>{on ? 'Shown' : 'Hidden'}</Text>")).toEqual(['Shown', 'Hidden'])
    expect(texts("const o = { title: 'Delete grid?' }", 'src/data/x.ts')).toEqual(['Delete grid?'])
    expect(texts("function f(k: string) { if (k === 'crop') return 'Crop'; return k }", 'src/x.ts')).toEqual(['Crop'])
    expect(texts("const m = { 'still-busy': 'The recorder is busy. Try again.' }", 'src/x.ts')).toEqual([
      'The recorder is busy. Try again.',
    ])
  })

  it('lets through keys, defaults, logs, errors, comparisons and pinned text', () => {
    expect(texts("const A = () => <Text>{t('v2.common.ok')}</Text>")).toEqual([])
    expect(texts("t('v2.x.y', 'Default English')")).toEqual([])
    expect(texts("const s = { key: 'v2.x', fallback: 'Drawn' }", 'src/x.ts')).toEqual([])
    expect(texts("log.warn('login', 'Sign-in failed hard')", 'src/x.ts')).toEqual([])
    expect(texts("throw new Error('Device certificates need https')", 'src/x.ts')).toEqual([])
    expect(texts("if (m.includes('No procedure found')) {}", 'src/x.ts')).toEqual([])
    expect(texts("const o = { label: 'auto' }", 'src/x.ts')).toEqual([])
    expect(texts('const A = () => <Text>Dominevo</Text>')).toEqual([])
    expect(texts('const A = () => <Text>{n} fps</Text>')).toEqual([])
    expect(texts('const A = () => <Text>· —</Text>')).toEqual([])
  })

  it('needs a reason to pin, on the line or above the enclosing node', () => {
    expect(texts('const A = () => <Text>Debug only</Text>')).toEqual(['Debug only'])
    expect(texts('// i18n-ok: developer screen\nconst A = () => <Text>Debug only</Text>')).toEqual([])
    expect(texts("const o = { label: 'Debug only' } // i18n-ok: never drawn", 'src/x.ts')).toEqual([])
    expect(texts('// i18n-ok:\nconst A = () => <Text>Debug only</Text>')).toEqual(['Debug only'])
    expect(texts("// i18n-ok-file: transport diagnostics\nconst o = { message: 'Unexpected shape' }", 'src/x.ts')).toEqual([])
  })
})

describe('keys', () => {
  it('collects t() keys and key-valued properties, not storage keys', () => {
    expect(keys("t('v2.common.ok'); i18n.t('v2.common.cancel', { n: 1 })")).toEqual(['v2.common.ok', 'v2.common.cancel'])
    expect(keys("const c = { labelKey: 'v2.clips.sourceHksv' }", 'src/x.ts')).toEqual(['v2.clips.sourceHksv'])
    expect(keys("const s = { key: 'v2.language' }", 'src/x.ts')).toEqual([])
  })
})

describe('locale parity', () => {
  const pair = (en: object, it: object): readonly string[] =>
    localeReport({ en: flatten(en), it: flatten(it) }).issues

  it('flags a key on one side, an empty value and a lost placeholder', () => {
    expect(pair({ a: 'A', b: 'B' }, { a: 'A' })).toEqual(['missing in it: b'])
    expect(pair({ a: 'A' }, { a: ' ' })).toEqual(['empty in it: a'])
    expect(pair({ a: 'Hi {{name}}' }, { a: 'Ciao' })).toHaveLength(1)
  })

  it('lets a singular form say "one" instead of printing the count', () => {
    expect(pair({ x_one: 'show the {{count}}' }, { x_one: 'mostra quello' })).toEqual([])
    expect(pair({ x_other: 'show the {{count}}' }, { x_other: 'mostrali' })).toHaveLength(1)
  })
})

describe('the viewer tree', () => {
  it('has no hard-coded text, no missing key and both locales in parity', () => {
    const c = census()
    expect(c.localeIssues).toEqual([])
    expect(c.missingKeys).toEqual([])
    expect(c.strings).toEqual([])
    expect(c.keyCount.en).toBe(c.keyCount.it)
  })

  it('has every computed t() key declared, expanded and present in both locales', () => {
    const c = census()
    expect(c.dynamicProblems).toEqual([])
    expect(c.dynamicFamilies).toBeGreaterThan(0)
  })
})

/** A throwaway root holding only a registry, so a family can be planted. */
function rootWithRegistry(families: string): string {
  const root = mkdtempSync(join(tmpdir(), 'i18n-registry-'))
  mkdirSync(join(root, 'src', 'i18n'), { recursive: true })
  writeFileSync(join(root, 'src', 'i18n', 'dynamic-key-prefixes.ts'), `export const DYNAMIC_KEY_FAMILIES = ${families}\n`)
  return root
}

const localeMaps = (en: Record<string, string>, it: Record<string, string>) => ({
  en: new Map(Object.entries(en)),
  it: new Map(Object.entries(it)),
})

describe('computed keys', () => {
  it('splits a call into literals, patterns and indirect keys', () => {
    const src = [
      "const ZONE = 'v2.zone'",
      'const a = t(`v2.recordMenu.${action}`)',
      'const b = t(`${ZONE}.label`)',
      "const c = t(flag ? 'v2.a.on' : 'v2.a.off')",
      'const d = t(row.labelKey)',
    ].join('\n')
    const r = scanSource('src/x.ts', src)
    expect(r.patterns.map((p: { pattern: string }) => p.pattern)).toEqual(['v2.recordMenu.*'])
    expect(r.keys.map((k: { key: string }) => k.key)).toEqual(['v2.zone.label', 'v2.a.on', 'v2.a.off'])
    expect(r.indirect).toHaveLength(1)
  })

  it('FAILS on a computed key that no registry entry declares', () => {
    const root = rootWithRegistry('[]')
    const planted = scanSource('src/Planted.tsx', 'const x = t(`v2.planted.${kind}`)').patterns
    const out = checkDynamicKeys(root, localeMaps({}, {}), planted)
    expect(out.problems.join('\n')).toContain('computed t() key not declared')
    expect(out.problems.join('\n')).toContain('v2.planted.*')
  })

  it('also catches a key built outside t() (a helper returning a template)', () => {
    const roots = /^(v2)\.[\w-]+(\.[\w-]+)*$/
    const planted = scanSource('src/h.ts', 'export const k = (c: string) => `v2.planted.${c}`', { roots }).patterns
    expect(planted.map((p: { pattern: string }) => p.pattern)).toEqual(['v2.planted.*'])
  })

  it('expands a declared family and fails for a suffix missing in ONE locale', () => {
    const root = rootWithRegistry("[{ pattern: 'v2.m.*', values: ['a', 'b'] }]")
    const used = [{ file: 'src/x.ts', line: 1, pattern: 'v2.m.*' }]
    const ok = checkDynamicKeys(root, localeMaps({ 'v2.m.a': 'A', 'v2.m.b': 'B' }, { 'v2.m.a': 'A', 'v2.m.b': 'B' }), used)
    expect(ok.problems).toEqual([])
    expect(ok.expanded).toBe(2)
    const bad = checkDynamicKeys(root, localeMaps({ 'v2.m.a': 'A', 'v2.m.b': 'B' }, { 'v2.m.a': 'A' }), used)
    expect(bad.problems).toEqual([expect.stringContaining('key missing in it: v2.m.b')])
  })

  it('fails for a declared family that no call builds any more', () => {
    const root = rootWithRegistry("[{ pattern: 'v2.gone.*', values: ['a'] }]")
    const out = checkDynamicKeys(root, localeMaps({}, {}), [])
    expect(out.problems).toEqual([expect.stringContaining('declared but no call builds it')])
  })
})

describe('registry value sources read from viewer code', () => {
  const source = (code: string): string => {
    const root = mkdtempSync(join(tmpdir(), 'i18n-src-'))
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src', 'm.ts'), code)
    return root
  }

  it('reads a z.enum const, and folds a member prefix into one word', () => {
    const root = source("export type S = 'off' | 'armed_a' | 'armed_b'\nexport const Z = z.enum(['x', 'y'])\n")
    expect(familyValues(root, { pattern: 'k.*', values: { file: 'src/m.ts', symbol: 'Z' } }).values).toEqual(['x', 'y'])
    expect(
      familyValues(root, { pattern: 'k.*', values: { file: 'src/m.ts', symbol: 'S', fold: { prefix: 'armed_', to: 'armed' } } })
        .values,
    ).toEqual(['off', 'armed'])
  })
})
