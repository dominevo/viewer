import { describe, expect, it } from 'vitest'

import { Calendar, Gauge, Lightbulb, Move, Settings, Video } from '../../lib/icons.js'
import {
  actionWidth,
  glassSegmentWidth,
  BAR_BACK_HIT,
  BAR_BADGE_MIN_WIDTH,
  BAR_CHIP_HEIGHT,
  BAR_CHIP_ICON,
  BAR_HIT,
  barWidth,
  BAR_TIGHT_GAP,
  BAR_ICON,
  fitBarActions,
  type BarFitInput,
} from '../bar-fit.js'
import {
  CARD_ACTION_GLYPH,
  CARD_ACTION_WIDTH,
  GLASS_ACTION_BAR_PADDING,
  GLASS_BAR_EDGE,
  GLASS_CAPTIONED_GAP,
  GLASS_CAPTIONED_PADDING,
} from '../../components/camera-card-metrics.js'
import { GLASS_BAR, SPACING } from '../../theme/tokens.js'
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

  it('prices every gap at what ShellBar draws between its children (SPACING.md)', () => {
    expect(BAR_TIGHT_GAP).toBe(SPACING.md)
  })

  it('the worst case at 390 pt (date pill, four controls, the HD badge, two status badges) fits on one line in 44 pt hits', () => {
    // The phone draws the right controls in one glass pill whose edge is priced too (planning#1294):
    // the lowest priority yields behind ⋯ rather than the pill running past the screen's edge.
    const fit = fitBarActions({ ...PHONE, actions: RIGHT, pill: true })
    expect(fit.overflow.map((a) => a.id)).toEqual(['linked', 'settings'])
    expect(fit.used).toBeLessThanOrEqual(PHONE.available)
  })
  it('a pinned action is behind the menu whatever the room, after what the fit moved, and the menu is paid for', () => {
    const roomy = fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0, pinned: [CAMERA], pill: true })
    expect(roomy.overflow.map((a) => a.id)).toEqual(['camera'])
    const tight = fitBarActions({ ...PHONE, actions: RIGHT, pinned: [CAMERA], pill: true })
    expect(tight.overflow.map((a) => a.id)).toEqual(['linked', 'settings', 'camera'])
    expect(tight.used).toBeLessThanOrEqual(PHONE.available)
    // The menu button costs a slot even when nothing the fit moved is in it.
    expect(roomy.used).toBeGreaterThan(
      fitBarActions({ ...PHONE, actions: RIGHT, rightWidth: 0, pill: true }).used,
    )
  })

  it('on a 340 pt line the lowest priorities go behind the menu, in declared order', () => {
    const fit = fitBarActions({ ...PHONE, available: 340 - 24, actions: RIGHT })
    // At the true 8 pt gap only the quality badge (the highest priority) still fits beside the date.
    expect(fit.overflow.map((a) => a.id)).toEqual(['linked', 'ptz', 'settings'])
    expect(fit.inline.map((a) => a.id)).toEqual(['quality'])
    expect(fit.used).toBeLessThanOrEqual(340 - 24)
  })

  it('a narrower line moves more, never fewer', () => {
    const wide = fitBarActions({ ...PHONE, actions: RIGHT })
    const narrow = fitBarActions({ ...PHONE, available: 320, actions: RIGHT })
    expect(narrow.overflow.length).toBeGreaterThanOrEqual(wide.overflow.length)
    expect(narrow.used).toBeLessThanOrEqual(320)
  })
})

describe('pill mode (planning#1219): actions, ⋯ and badges share one glass pill', () => {
  it('costs the pill padding once and no gaps inside it', () => {
    const plain = fitBarActions({ ...PHONE, available: 1000, actions: RIGHT.slice(0, 3), rightWidth: 0 })
    const pill = fitBarActions({ ...PHONE, available: 1000, actions: RIGHT.slice(0, 3), rightWidth: 0, pill: true })
    // 3 actions: 2 inner gaps vanish, 2 * SPACING.sm of padding is added.
    expect(pill.used).toBe(plain.used - 2 * BAR_TIGHT_GAP + 2 * GLASS_ACTION_BAR_PADDING + GLASS_BAR_EDGE)
  })

  it('still moves the lowest priorities behind ⋯ and never overflows the line', () => {
    const fit = fitBarActions({ ...PHONE, available: 340 - 24, actions: RIGHT, pill: true })
    expect(fit.overflow.length).toBeGreaterThan(0)
    expect(fit.used).toBeLessThanOrEqual(340 - 24)
  })

  it('a word-only badge costs the segment floor (44) in the pill, not the loose chip\'s 36', () => {
    // A one-glyph word: narrower than the pill segment floor, so the floor is what binds.
    const badge = [{ ...act('quality', 4, ''), appearance: 'badge' as const }]
    const base = { ...PHONE, available: 1000, rightWidth: 0 }
    const loose = fitBarActions({ ...base, actions: badge })
    const pill = fitBarActions({ ...base, actions: badge, pill: true })
    // loose: the chip is 36 wide; pill: 44 + the pill padding (its padding and edge), and no gap inside the pill.
    expect(pill.used - loose.used).toBe(BAR_HIT - BAR_BADGE_MIN_WIDTH + 2 * GLASS_ACTION_BAR_PADDING + GLASS_BAR_EDGE)
  })
})

describe('left glass pill (planning#1294): ‹ date › camera share one pill', () => {
  const FOUR = [act('dayPrev', 0), LEFT[0] as ShellActionDecl, act('dayNext', 0), CAMERA]

  it('prices the pill chrome once and drops the gaps between the left items', () => {
    const base = { ...PHONE, available: 1000, left: FOUR, actions: RIGHT.slice(0, 1), rightWidth: 0, pill: true }
    const loose = fitBarActions(base)
    const glass = fitBarActions({ ...base, leftPill: true })
    const segments = FOUR.map((a) => glassSegmentWidth(a)).reduce((a, b) => a + b, 0)
    const looseSegments = FOUR.map(actionWidth).reduce((a, b) => a + b, 0)
    expect(glass.used - loose.used).toBe(
      segments - looseSegments - 3 * BAR_TIGHT_GAP + 2 * GLASS_ACTION_BAR_PADDING + GLASS_BAR_EDGE,
    )
  })

  it('a captioned left segment costs its glyph, gap, padding and word', () => {
    expect(glassSegmentWidth(act('x', 0))).toBe(CARD_ACTION_WIDTH)
    expect(glassSegmentWidth(LEFT[0] as ShellActionDecl)).toBe(
      2 * GLASS_CAPTIONED_PADDING + CARD_ACTION_GLYPH + GLASS_CAPTIONED_GAP + 'Today'.length * 8,
    )
  })
})

describe('the bar prices Back and the pill from the glass standard', () => {
  it('Back alone is the GLASS_BAR disc, whatever BAR_BACK_HIT and its pull say', () => {
    expect(barWidth([], [], false, 0)).toBe(GLASS_BAR.height)
  })

  it('a pill adds exactly the standard pill chrome, once, plus the gap', () => {
    const one = [act('a', 0)]
    const loose = barWidth([], one, false, 0, false)
    const pill = barWidth([], one, false, 0, true)
    expect(pill - loose).toBe(2 * GLASS_BAR.padX + GLASS_BAR.edge + (Math.max(BAR_HIT, actionWidth(one[0]!)) - actionWidth(one[0]!)))
  })
})
