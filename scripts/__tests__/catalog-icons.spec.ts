import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ICON_KEYS } from '@dominevo/types/client'
import { CATALOG_FILE, dOf, drift, offVariantsOf, pathOf, readIconNodes } from '../generate-catalog-icons.mjs'

const CONTROL_ICON_SWIFT = path.resolve(__dirname, '../../modules/push-kit/ios/Core/ControlIcon.swift')

/** The keys the generated Swift file has an entry for. */
function catalogKeys(): string[] {
  const source = fs.readFileSync(CATALOG_FILE, 'utf8')
  return [...source.matchAll(/^ {4}"([^"]+)": "/gm)].map((m) => m[1])
}

describe('native icon catalog (planning#1297)', () => {
  it('has a path entry for every key of the @dominevo/types icon catalog', () => {
    const have = new Set(catalogKeys())
    expect(ICON_KEYS.filter((key) => !have.has(key))).toEqual([])
  })

  it('pairs a key with its -off sibling at build time, and only where the sibling exists (planning#1382)', () => {
    const source = fs.readFileSync(CATALOG_FILE, 'utf8')
    const pairs = new Map([...source.matchAll(/^ {4}"([^"]+)": "([^"]+-off)",$/gm)].map((m) => [m[1], m[2]]))
    expect(pairs.get('lightbulb')).toBe('lightbulb-off')
    expect(pairs.get('bell')).toBe('bell-off')
    // `bell-ring` has no `bell-ring-off`, `wifi-off` is itself an off icon with no `wifi-off-off`.
    expect(pairs.has('bell-ring')).toBe(false)
    expect(pairs.has('wifi-off')).toBe(false)
    expect(offVariantsOf(['a', 'a-off', 'b'])).toEqual([['a', 'a-off']])
    for (const [key, off] of pairs) expect(catalogKeys(), key).toContain(off)
  })

  it('is exactly what the generator writes', () => {
    expect(drift()).toBeNull()
  })

  it('carries the three fixed keys ControlIcon.swift draws without a hub key', () => {
    const source = fs.readFileSync(CONTROL_ICON_SWIFT, 'utf8')
    const fixed = [...source.matchAll(/static let (?:actionKey|openAppKey|neutralKey) = "([^"]+)"/g)].map((m) => m[1])
    expect(fixed).toHaveLength(3)
    for (const key of fixed) expect(ICON_KEYS, key).toContain(key)
  })

  it('converts every lucide element to path data a stroke draws the same way', () => {
    expect(pathOf(['line', { x1: 2, y1: 3, x2: 4, y2: 5 }])).toBe('M2 3L4 5')
    expect(pathOf(['polyline', { points: '1 1 2 2 3 1' }])).toBe('M1 1L2 2L3 1')
    expect(pathOf(['polygon', { points: '1 1 2 2 3 1' }])).toBe('M1 1L2 2L3 1z')
    expect(pathOf(['circle', { cx: 12, cy: 12, r: 2 }])).toBe('M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z')
    expect(pathOf(['ellipse', { cx: 12, cy: 12, rx: 3, ry: 2 }])).toBe('M9 12a3 2 0 1 0 6 0a3 2 0 1 0 -6 0z')
    expect(pathOf(['rect', { x: 2, y: 3, width: 10, height: 6 }])).toBe('M2 3h10v6h-10z')
    expect(pathOf(['rect', { x: 2, y: 3, width: 10, height: 6, rx: 1 }])).toBe(
      'M3 3h8a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1z',
    )
    expect(() => pathOf(['text', {}])).toThrow(/unknown icon element/)
  })

  it('keeps a path that opens relative anchored at the origin, not at the previous element', () => {
    expect(dOf([['path', { d: 'M5 5h2' }], ['path', { d: 'm2 2 20 20' }]])).toBe('M5 5h2M0 0m2 2 20 20')
  })

  it('draws every icon of the web catalog from at least one element', () => {
    for (const [key, node] of readIconNodes()) expect(dOf(node).length, key).toBeGreaterThan(0)
  })
})
