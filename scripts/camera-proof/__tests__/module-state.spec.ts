import { describe, expect, it } from 'vitest'

import { moduleState } from '../module-state.mjs'

const kinds = (source: string): readonly string[] => moduleState(source, 'x.tsx').map((r: { kind: string }) => r.kind)

describe('a module that holds state', () => {
  it.each([
    ['a context', "import { createContext } from 'react'\nexport const C = createContext(null)", 'context'],
    ['a store', "import { create } from 'zustand'\nexport const useS = create<S>()((set) => ({ n: 0 }))", 'store'],
    ['a binding assigned again', 'let last = 0\nexport function bump() { last += 1 }', 'reassigned'],
    ['a map the file writes', 'const held = new Map<string, number>()\nexport const put = (k: string) => { held.set(k, 1) }', 'mutated'],
    ['an object whose field is written', 'const box = { at: 0 }\nexport const move = () => { box.at = 1 }', 'mutated'],
    ['an instance', 'export const view = new ReadyView()', 'instance'],
    ['a value a call made', 'export const owners = createAudioOwners()', 'call'],
    ['a call for its effect', "onServerScopeChange(() => undefined)", 'effect'],
  ])('%s', (_name, source, kind) => expect(kinds(source)).toContain(kind))

  it.each([
    ['constants and functions', "export const SIZES = [1, 2] as const\nexport const f = (n: number) => n + 1"],
    ['styles', "import { StyleSheet } from 'react-native'\nconst styles = StyleSheet.create({ a: { flex: 1 } })"],
    ['a set only read', "const KNOWN = new Set(['a'])\nexport const has = (k: string) => KNOWN.has(k)"],
    ['a schema', "import { z } from 'zod'\nexport const S = z.object({ a: z.string().optional() })"],
    ['a memo component', "import { memo } from 'react'\nexport const Row = memo(function Row() { return null })\nRow.displayName = 'Row'"],
  ])('not %s', (_name, source) => expect(kinds(source)).toEqual([]))
})
