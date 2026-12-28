import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import { brokenClasses, unknownPackageClasses } from '../class-border.mjs'

const root = mkdtempSync(join(tmpdir(), 'class-border-'))
mkdirSync(join(root, 'src'))
const put = (name: string, source: string): void => writeFileSync(join(root, 'src', name), source)
afterAll(() => rmSync(root, { recursive: true, force: true }))

put('late.ts', 'export class LateError extends Error {}')
put('makes.ts', "import { LateError } from './late.js'\nexport const f = () => { throw new LateError() }")
put('tests.ts', "import { LateError } from './late.js'\nexport const isLate = (e: unknown) => e instanceof LateError")
put('store.ts', "import { f } from './makes.js'\nexport const run = f")
put('asks.ts', "import { isLate } from './tests.js'\nexport const ask = isLate")
put('typed.ts', "import type { LateError } from './late.js'\nexport type T = LateError")

const of = (shell: readonly string[], copied: readonly string[]): readonly string[] => brokenClasses({ root, shell: shell.map((f) => `src/${f}`), copied: copied.map((f) => `src/${f}`), platform: 'ios' })

describe('a class tested with instanceof across the border', () => {
  it('is refused when the shell makes it and a copy in the bundle tests it', () => {
    expect(of(['store.ts'], ['tests.ts', 'late.ts'])).toEqual([expect.stringContaining('LateError')])
  })

  it('is refused the other way round', () => {
    expect(of(['asks.ts'], ['makes.ts', 'late.ts'])).toEqual([expect.stringContaining('LateError')])
  })

  it('is fine when its module is the shell\'s for both', () => {
    expect(of(['store.ts', 'late.ts'], ['tests.ts'])).toEqual([])
  })

  it('is fine when it never leaves the bundle, and a type is not a use', () => {
    expect(of(['typed.ts'], ['tests.ts', 'makes.ts', 'late.ts'])).toEqual([])
  })
})

describe('a class of a package tested in the bundle', () => {
  it('is named, unless it is the platform\'s or somebody decided about it', () => {
    const text = 'a instanceof Error; b instanceof HTMLElement; c instanceof PackageError2; d instanceof Known'
    expect(unknownPackageClasses(text, new Set(['Known']))).toEqual(['PackageError'])
  })
})
