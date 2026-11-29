import { describe, it, expect } from 'vitest'
import { buildTileStacks } from '../tile-stack'
import {
  buildStacks,
  stackBox,
  stackItems,
} from '../../../../src/components/camera/overlay/overlay-stack'
import { OVERLAY_DEFAULTS } from '../../../../src/components/camera/overlay/overlay-config'
import { stackBoxToCss } from '../tile-stack'

/** The tile stacks its indicators with the single view's own module. */
describe('buildTileStacks', () => {
  it('two indicators on one corner share ONE stack instead of overlapping', () => {
    const stacks = buildTileStacks({ audioMeter: 'top-left', occupancy: 'top-left' })
    expect(stacks).toHaveLength(1)
    expect(stacks[0]?.anchor).toBe('top-left')
    expect(stacks[0]?.ids).toEqual(['audioMeter', 'occupancy'])
  })

  it('matches the single view stack for the same document, order included', () => {
    const doc = {
      ...OVERLAY_DEFAULTS,
      cameraName: 'off' as const,
      controlsLeft: 'bottom-left' as const,
      audioMeter: 'bottom-right' as const,
      occupancy: 'bottom-right' as const,
      stats: 'bottom-right' as const,
      viewers: 'top-right' as const,
      motionBadge: 'top-right' as const,
      order: ['viewers' as const, 'stats' as const],
    }
    const single = buildStacks(
      stackItems({ ...doc, readouts: [] }, { hasDoorbell: false, deviceInfo: 'off' }).filter(
        (i) => i.id !== 'controlsLeft' && i.id !== 'controlsRight',
      ),
      doc.order,
    )
    const tile = buildTileStacks({
      audioMeter: 'bottom-right',
      occupancy: 'bottom-right',
      stats: true,
      statsAt: 'bottom-right',
      viewers: 'top-right',
      motionBadge: 'top-right',
      order: ['viewers', 'stats'],
    })
    expect(tile.map((s) => [s.anchor, s.ids])).toEqual(single.map((s) => [s.anchor, s.ids]))
    // stats pulled ahead by the operator's order, then the default order.
    expect(tile.find((s) => s.anchor === 'bottom-right')?.ids).toEqual(['stats', 'audioMeter', 'occupancy'])
  })

  it('grows the bottom stacks upward, like the single view', () => {
    const [stack] = buildTileStacks({ audioMeter: 'bottom-left', occupancy: 'bottom-left' })
    expect(stack?.style.flexDirection).toBe('column-reverse')
    const [top] = buildTileStacks({ audioMeter: 'top-left' })
    expect(top?.style.flexDirection).toBe('column')
  })

  it('takes the box from the shared stackBox (neighbour budgets included)', () => {
    const [left, right] = buildTileStacks({ audioMeter: 'top-left', occupancy: 'top-right' })
    const occupied = new Set(['top-left', 'top-right'] as const)
    const inset = { top: 8, bottom: 8, left: 8, right: 8 }
    expect(left?.style).toEqual(stackBoxToCss(stackBox('top-left', occupied, inset)))
    expect(left?.style.maxWidth).toBe('50%')
    expect(right?.style.maxWidth).toBe('50%')
  })

  it('a stats flag without statsAt keeps its legacy corner, a camera with nothing has no stack', () => {
    expect(buildTileStacks({ stats: true })[0]?.anchor).toBe('top-right')
    expect(buildTileStacks({})).toEqual([])
    expect(buildTileStacks(undefined)).toEqual([])
  })
})

describe('buildTileStacks — reserved slots (the client native chrome)', () => {
  const overlay = { audioMeter: 'top-left' as const, occupancy: 'bottom-left' as const }

  it('an anchor with a reserved slot starts after it; the others do not move', () => {
    const free = buildTileStacks(overlay)
    const pushed = buildTileStacks(overlay, { 'top-left': { width: 80, height: 48 } })
    const top = (s: typeof free) => s.find((x) => x.anchor === 'top-left')?.style
    const bottom = (s: typeof free) => s.find((x) => x.anchor === 'bottom-left')?.style
    expect(Number.parseFloat(String(top(pushed)?.top))).toBe(Number.parseFloat(String(top(free)?.top)) + 48)
    expect(bottom(pushed)).toEqual(bottom(free))
  })

  it('a bottom anchor is pushed up from the bottom edge', () => {
    const free = buildTileStacks(overlay)
    const pushed = buildTileStacks(overlay, { 'bottom-left': { width: 80, height: 30 } })
    const b = (s: typeof free) => Number.parseFloat(String(s.find((x) => x.anchor === 'bottom-left')?.style.bottom))
    expect(b(pushed)).toBe(b(free) + 30)
  })
})
