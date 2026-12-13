import { describe, expect, it } from 'vitest'

import { Calendar, Gauge, Lightbulb, Move, Settings, Video } from '../../lib/icons.js'
import {
  actionWidth,
  BAR_BACK_HIT,
  BAR_BADGE_MIN_WIDTH,
  BAR_CHIP_HEIGHT,
  BAR_CHIP_ICON,
  BAR_HIT,
  BAR_ICON,
  fitBarActions,
  type BarFitInput,
} from '../bar-fit.js'
import type { ShellActionDecl } from '../shell-frame-types.js'

const act = (id: string, priority: number, caption?: string): ShellActionDecl => ({
  id,
  icon: Gauge,
  label: id,
  priority,
  onPress: () => undefined,
  ...(caption === undefined ? {} : { caption }),
})

const LEFT = [{ ...act('date', 0, 'Today'), icon: Calendar, appearance: 'pill' as const }]
const CAMERA = { ...act('camera', 0), icon: Video }
const RIGHT = [
  { ...act('linked', 1), icon: Lightbulb },
  { ...act('ptz', 3), icon: Move },
  { ...act('settings', 2), icon: Settings },
  { ...act('quality', 4, 'HD'), appearance: 'badge' as const },
]
// 390 pt window, 12 pt side paddings; the battery and link badges at the 16 pt status size.
const PHONE: Omit<BarFitInput, 'actions'> = {
  available: 390 - 24,
  left: LEFT,
  rightWidth: 2 * 16 + 8,
}

describe('the bar\'s scale (planning#1197)', () => {
  it('every bar button is a 44 pt hit and the glyph is 20, 16 inside a chip', () => {
    expect(BAR_HIT).toBe(44)
    expect(BAR_BACK_HIT).toBe(44)
    expect(BAR_ICON).toBe(20)
    expect(BAR_CHIP_ICON).toBe(16)
    // The chips are drawn 32 tall and reach the 44 floor through their slop.
    expect(BAR_CHIP_HEIGHT + 2 * ((BAR_HIT - BAR_CHIP_HEIGHT) / 2)).toBe(BAR_HIT)
  })

  it('a plain action is the hit wide; a pill grows to its word; a badge is a chip, never under its floor width', () => {
    expect(actionWidth(act('ptz', 0))).toBe(BAR_HIT)
    expect(actionWidth({ ...act('date', 0, 'Today'), appearance: 'pill' })).toBeGreaterThan(BAR_HIT)
    expect(actionWidth({ ...act('quality', 0, 'HD'), appearance: 'badge' })).toBe(BAR_BADGE_MIN_WIDTH)
  })
})

describe('fitBarActions', () => {
  it('keeps everything inline when it fits', () => {
    const fit = fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0 })
    expect(fit.overflow).toEqual([])
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })

  it('the worst case at 390 pt (date pill, four controls, the HD badge, two status badges) fits on one line in 44 pt hits', () => {
    const fit = fitBarActions({ ...PHONE, actions: RIGHT })
    expect(fit.overflow).toEqual([])
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })

  it('a pinned action is behind the menu whatever the room, after what the fit moved, and the menu is paid for', () => {
    const roomy = fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0, pinned: [CAMERA] })
    expect(roomy.overflow.map((a) => a.id)).toEqual(['camera'])
    const tight = fitBarActions({ ...PHONE, actions: RIGHT, pinned: [CAMERA] })
    expect(tight.overflow.map((a) => a.id)).toEqual(['linked', 'camera'])
    expect(tight.used).toBeLessThanOrEqual(PHONE.available)
    // The menu button costs a slot even when nothing the fit moved is in it.
    expect(roomy.used).toBeGreaterThan(
      fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0 }).used,
    )
  })

  it('on a 340 pt line the lowest priorities go behind the menu, in declared order', () => {
    const fit = fitBarActions({ ...PHONE, available: 340 - 24, actions: RIGHT })
    expect(fit.overflow.map((a) => a.id)).toEqual(['linked', 'settings'])
    expect(fit.inline.map((a) => a.id)).toEqual(['ptz', 'quality'])
    expect(fit.used).toBeLessThanOrEqual(340 - 24)
  })

  it('a narrower line moves more, never fewer', () => {
    const wide = fitBarActions({ ...PHONE, actions: RIGHT })
    const narrow = fitBarActions({ ...PHONE, available: 320, actions: RIGHT })
    expect(narrow.overflow.length).toBeGreaterThanOrEqual(wide.overflow.length)
    expect(narrow.used).toBeLessThanOrEqual(320)
  })
})
