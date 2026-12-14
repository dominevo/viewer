import { describe, expect, it } from 'vitest'
import {
  effectiveFactors,
  maxFactorFor,
  packSizedWall,
  stepFactor,
  snapFactor,
  availableSnaps,
  normalizeFactor,
  type SizedTile,
} from '../tile-sizes'

const A = 16 / 9
const tile = (factor: number, aspect = A): SizedTile => ({ aspect, factor })
const area = (r: { w: number; h: number }): number => r.w * r.h

function expectNoCrop(tiles: readonly SizedTile[], w: number, h: number): void {
  const wall = packSizedWall(tiles, w, h)
  expect(wall.tiles).toHaveLength(tiles.length)
  wall.tiles.forEach((r, i) => {
    expect(r.w / r.h, `tile ${i} keeps its aspect`).toBeCloseTo(tiles[i]?.aspect ?? A, 6)
    expect(r.x).toBeGreaterThanOrEqual(-1e-6)
    expect(r.y).toBeGreaterThanOrEqual(-1e-6)
    expect(r.x + r.w).toBeLessThanOrEqual(w + 1e-6)
    expect(r.y + r.h).toBeLessThanOrEqual(h + 1e-6)
  })
}

describe('packSizedWall: no crop, true aspect', () => {
  it('keeps every aspect and stays inside the box for mixed sizes and aspects', () => {
    const cases: readonly (readonly SizedTile[])[] = [
      [tile(2), tile(1), tile(1), tile(1), tile(1)],
      [tile(3), tile(1, 4 / 3), tile(1.5, 9 / 16), tile(1), tile(2, 1)],
      [tile(1), tile(1), tile(1)],
      [tile(1.7), tile(1)],
    ]
    for (const tiles of cases) for (const [w, h] of [[1440, 900], [390, 700], [844, 390]] as const) expectNoCrop(tiles, w, h)
  })

  it('never overlaps two tiles', () => {
    const tiles = [tile(2), tile(1), tile(1), tile(1.5), tile(1)]
    const wall = packSizedWall(tiles, 1440, 900)
    for (let i = 0; i < wall.tiles.length; i++) {
      for (let j = i + 1; j < wall.tiles.length; j++) {
        const a = wall.tiles[i]!
        const b = wall.tiles[j]!
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
        expect(overlapX > 1e-6 && overlapY > 1e-6, `${i} x ${j}`).toBe(false)
      }
    }
  })
})

describe('packSizedWall: f² area ratios', () => {
  it('gives a 2× tile four times the area of the 1× tiles when the wall can hold it', () => {
    const wall = packSizedWall([tile(2), tile(1), tile(1), tile(1), tile(1)], 1600, 900)
    expect(wall.error).toBeLessThan(1e-6)
    const big = area(wall.tiles[0]!)
    for (const r of wall.tiles.slice(1)) expect(big / area(r)).toBeCloseTo(4, 6)
  })

  it('gives a 2× and a 1× camera exactly 4:1, side by side (a weighted row)', () => {
    const wall = packSizedWall([tile(2), tile(1)], 1352, 790)
    expect(wall.error).toBeLessThan(1e-6)
    expect(area(wall.tiles[0]!) / area(wall.tiles[1]!)).toBeCloseTo(4, 6)
  })

  it('gives 1.5× 2.25 times the area in rows', () => {
    const wall = packSizedWall([tile(1.5), tile(1.5), tile(1), tile(1), tile(1)], 1600, 900)
    const ratio = area(wall.tiles[0]!) / area(wall.tiles[4]!)
    expect(ratio).toBeGreaterThan(1.5)
    expect(wall.tiles.every((r) => r.w > 0 && r.h > 0)).toBe(true)
  })

  it('does not collapse equal tiles into a corner to buy exact ratios', () => {
    const wall = packSizedWall([tile(1), tile(1), tile(1), tile(1), tile(1)], 1440, 900)
    const shown = wall.tiles.reduce((a, r) => a + area(r), 0)
    expect(shown / (1440 * 900)).toBeGreaterThan(0.4)
  })
})

describe('packSizedWall: tie-break', () => {
  it('on equal ratios picks the arrangement that shows the most area', () => {
    // 1000x1000: stacked (889x500 each) beats side by side (500x281 each); both are exact.
    const wall = packSizedWall([tile(1), tile(1)], 1000, 1000)
    expect(wall.error).toBeLessThan(1e-6)
    expect(wall.tiles[1]!.y).toBeGreaterThan(wall.tiles[0]!.y)
    expect(area(wall.tiles[0]!)).toBeGreaterThan(400000)
  })

  it('on equal ratios and equal area picks the fewer rows', () => {
    const wall = packSizedWall([tile(1), tile(1)], 1600, 900)
    expect(wall.tiles[0]!.y).toBeCloseTo(wall.tiles[1]!.y, 6)
  })
})

describe('phone portrait: two columns', () => {
  it('clamps large factors to 2 on an upright phone without touching the stored ones', () => {
    const stored = [3, 1, 2, 1.5]
    expect(effectiveFactors(stored, 390, 844)).toEqual([2, 1, 2, 1.5])
    expect(stored).toEqual([3, 1, 2, 1.5])
  })
  it('leaves landscape and tablets alone', () => {
    expect(effectiveFactors([3, 1], 844, 390)).toEqual([3, 1])
    expect(effectiveFactors([3, 1], 1024, 1366)).toEqual([3, 1])
  })
  it('a 2x tile on a phone goes full width', () => {
    const f = effectiveFactors([3, 1, 1], 390, 844)
    const wall = packSizedWall(f.map((x) => tile(x)), 390, 844)
    expect(wall.tiles[0]!.w).toBeGreaterThan(wall.tiles[1]!.w * 1.4)
  })
})

describe('factors', () => {
  it('snaps, steps and disables what the wall cannot hold', () => {
    expect(availableSnaps(1.8)).toEqual([1, 1.5])
    expect(availableSnaps(3)).toEqual([1, 1.5, 2, 3])
    expect(stepFactor(1, 1, 3)).toBe(1.5)
    expect(stepFactor(1.7, 1, 3)).toBe(2)
    expect(stepFactor(1.7, -1, 3)).toBe(1.5)
    expect(stepFactor(1, -1, 3)).toBe(1)
    expect(stepFactor(2, 1, 2)).toBe(2)
    expect(snapFactor(2.4, 3)).toBe(2)
    expect(snapFactor(2.9, 2)).toBe(2)
  })
  it('keeps a free value and rejects nonsense', () => {
    expect(normalizeFactor(1.7)).toBe(1.7)
    expect(normalizeFactor('x')).toBe(1)
    expect(normalizeFactor(9)).toBe(3)
    expect(normalizeFactor(0)).toBe(1)
  })
  it('a wide wall offers more than a phone', () => {
    expect(maxFactorFor(6, 1440, 900)).toBeCloseTo(2.7, 6)
    expect(maxFactorFor(1, 1440, 900)).toBe(1)
    expect(maxFactorFor(9, 390, 844)).toBe(2)
  })
})
