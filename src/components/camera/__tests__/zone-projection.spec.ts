import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CHIP_EDGE_MARGIN, NO_ZOOM, clampChip, projectPoint, zoneChipPosition } from '../zone-projection.js'

const BOX = { width: 400, height: 225 }
const CHIP = { width: 60, height: 16 }

describe('projectPoint — a zone point follows the picture transform', () => {
  it('is the plain pixel position at rest', () => {
    expect(projectPoint({ x: 0.25, y: 0.5 }, BOX, NO_ZOOM)).toEqual({ x: 100, y: 112.5 })
  })

  it('scales about the box centre, which does not move', () => {
    expect(projectPoint({ x: 0.5, y: 0.5 }, BOX, { scale: 3, tx: 0, ty: 0 })).toEqual({ x: 200, y: 112.5 })
    // 100px left of centre at 1x is 300px left of centre at 3x.
    expect(projectPoint({ x: 0.25, y: 0.5 }, BOX, { scale: 3, tx: 0, ty: 0 }).x).toBe(-100)
  })

  it('applies the pan after the scale, like the wrapper transform', () => {
    expect(projectPoint({ x: 0.5, y: 0.5 }, BOX, { scale: 2, tx: -30, ty: 12 })).toEqual({ x: 170, y: 124.5 })
  })
})

describe('clampChip — the name stays inside the visible box', () => {
  it('leaves a chip that fits where it is', () => {
    expect(clampChip({ x: 50, y: 40 }, CHIP, BOX)).toEqual({ x: 50, y: 40 })
  })

  it('pulls a chip off the left/top edge back to the margin', () => {
    expect(clampChip({ x: -120, y: -9 }, CHIP, BOX)).toEqual({ x: CHIP_EDGE_MARGIN, y: CHIP_EDGE_MARGIN })
  })

  it('pulls a chip off the right/bottom edge back inside', () => {
    const p = clampChip({ x: 900, y: 900 }, CHIP, BOX)
    expect(p.x + CHIP.width).toBe(BOX.width - CHIP_EDGE_MARGIN)
    expect(p.y + CHIP.height).toBe(BOX.height - CHIP_EDGE_MARGIN)
  })

  it('pins a chip larger than the box to the top-left margin', () => {
    expect(clampChip({ x: 10, y: 10 }, { width: 900, height: 900 }, BOX)).toEqual({
      x: CHIP_EDGE_MARGIN,
      y: CHIP_EDGE_MARGIN,
    })
  })
})

describe('zoneChipPosition', () => {
  it('has a constant on-screen size: the chip size never enters the zoom', () => {
    const at1 = zoneChipPosition({ x: 0.5, y: 0.5 }, CHIP, BOX, NO_ZOOM)
    const at4 = zoneChipPosition({ x: 0.5, y: 0.5 }, CHIP, BOX, { scale: 4, tx: 0, ty: 0 })
    // The centre stays put under zoom, and only the anchor is projected.
    expect(at4).toEqual(at1)
  })

  it('keeps the name in view when its zone is panned off screen', () => {
    const p = zoneChipPosition({ x: 0.05, y: 0.05 }, CHIP, BOX, { scale: 4, tx: 0, ty: 0 })
    expect(p.x).toBeGreaterThanOrEqual(CHIP_EDGE_MARGIN)
    expect(p.y).toBeGreaterThanOrEqual(CHIP_EDGE_MARGIN)
  })
})

describe('wiring', () => {
  const read = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8')

  it('the stream passes the zoom transform to the zones layer', () => {
    expect(read('../../../screens/CameraDetailScreen.tsx')).toContain('transform={zoom.renderTransform}')
  })

  it('the name is a solid chip of theme tokens, not a blend over the picture', () => {
    const layer = read('../ZoneOverlayLayer.tsx')
    expect(layer).toContain('backgroundColor: colors.surface')
    expect(layer).toContain('color: colors.foreground')
    expect(layer).toContain('non-scaling-stroke')
  })
})
