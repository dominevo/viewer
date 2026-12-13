import { describe, expect, it } from 'vitest'
import { computeAutoWall } from '../auto-layout'

const W169 = 16 / 9
const area = (tiles: readonly { w: number; h: number }[]): number => tiles.reduce((s, t) => s + t.w * t.h, 0)

describe('computeAutoWall — justified rows, no crop', () => {
  it('three 16:9 cameras in a portrait 390x400 box: a row of two over a row of one', () => {
    const wall = computeAutoWall([W169, W169, W169], 390, 400)
    expect(wall.kind).toBe('justified')
    const [a, b, c] = wall.tiles
    expect(a?.w).toBeCloseTo(195, 6)
    expect(a?.h).toBeCloseTo(195 / W169, 6)
    expect(b?.y).toBeCloseTo(a?.y ?? -1, 6)
    expect(c?.w).toBeCloseTo(390, 6)
    expect(c?.h).toBeCloseTo(390 / W169, 6)
    expect(wall.wallH).toBeCloseTo(195 / W169 + 390 / W169, 6)
    // The old single column of 237x133 tiles shows ~95k; this shows ~128k.
    expect(area(wall.tiles)).toBeGreaterThan(125_000)
    for (const t of wall.tiles) expect(t.w / t.h).toBeCloseTo(W169, 6)
  })

  it('keeps the tiles in the given order, row by row', () => {
    const wall = computeAutoWall([W169, W169, W169, W169, W169], 390, 700)
    const ys = wall.tiles.map((t) => t.y)
    expect([...ys].sort((p, q) => p - q)).toEqual(ys)
  })

  it('keeps the uniform wall for one camera and for two side by side in landscape', () => {
    expect(computeAutoWall([W169], 1440, 900).kind).toBe('uniform')
    expect(computeAutoWall([W169, W169], 1440, 900).kind).toBe('uniform')
  })

  it("uses a camera's real aspect", () => {
    const wall = computeAutoWall([4 / 3, W169, W169], 390, 400)
    const [a] = wall.tiles
    expect(a ? a.w / a.h : 0).toBeCloseTo(4 / 3, 6)
  })

  it('caps the stack to the box height', () => {
    const wall = computeAutoWall([W169, W169, W169, W169], 390, 200)
    expect(wall.wallH).toBeLessThanOrEqual(200 + 1e-6)
    expect(wall.wallW).toBeLessThanOrEqual(390 + 1e-6)
  })

  it('treats an unusable aspect as 16:9', () => {
    const wall = computeAutoWall([Number.NaN, 0, -1], 390, 400)
    for (const t of wall.tiles) expect(t.w / t.h).toBeCloseTo(W169, 6)
  })
})
