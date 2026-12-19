/**
 * The camera bar with a captioned date chip (planning#965). The caption may not cost a control its
 * place: whatever the bar laid out with the bare day number (the chip it was approved with) is
 * what it lays out with the caption, or the chip falls back to the number.
 */
import { describe, expect, it } from 'vitest'

import { fitBarActions, glassSegmentWidth } from '../../../../shell/bar-fit.js'
import type { ShellActionDecl } from '../../../../shell/shell-frame-types.js'
import { Calendar } from '../../../../lib/icons.js'
import { GLASS_BAR_BADGES, SPACING } from '../../../../theme/tokens.js'
import { compactDateLabel } from '../../../../lib/friendly-date.js'
import { DAY_ARROW_IDS, fitCameraBar } from '../camera-bar-fit.js'

const BADGE_ICON = GLASS_BAR_BADGES.icon
const WIDTH_390 = 390 - 2 * SPACING.lg

const decl = (id: string, priority?: number): ShellActionDecl => ({
  id,
  icon: Calendar,
  label: id,
  onPress: () => undefined,
  ...(priority === undefined ? {} : { priority }),
})
const LEFT = [{ ...decl('date'), appearance: 'pill' as const }]
const CAMERA = decl('camera')
// The camera bar's priorities (use-camera-frame-header): settings leaves first, then quality;
// linked and PTZ are the last to go (planning#1371).
const ACTIONS = [decl('linked', 4), decl('ptz', 3), decl('settings', 1), { ...decl('quality', 2), appearance: 'badge' as const }]
const rightWidthOf = (badges: number): number =>
  badges === 0 ? 0 : badges * BADGE_ICON + (badges - 1) * GLASS_BAR_BADGES.gap

const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const day = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()
const EN = { today: 'Today', yesterday: 'Yday' }
const IT = { today: 'Oggi', yesterday: 'Ieri' }

/** The bar the day number was laid out with: the quality badge is a control, always drawn. */
function baseline(available: number, dayCaption: string, badges: number): readonly string[] {
  const left = LEFT.map((a) => (a.id === 'date' ? { ...a, caption: dayCaption } : a))
  const fit = fitBarActions({
    available,
    left,
    actions: ACTIONS.map((a) => (a.id === 'quality' ? { ...a, caption: 'HD' } : a)),
    rightWidth: rightWidthOf(badges),
  })
  return fit.overflow.map((a) => a.id)
}

const CASES: readonly (readonly [string, number, string, typeof EN])[] = [
  ['en today', day(2026, 11, 8), 'en', EN],
  ['en yesterday', day(2026, 11, 7), 'en', EN],
  ['en weekday', day(2026, 11, 2), 'en', EN],
  ['en older, same year', day(2026, 2, 23), 'en', EN],
  ['en previous year', day(2025, 8, 30), 'en', EN],
  ['it today', day(2026, 11, 8), 'it', IT],
  ['it yesterday', day(2026, 11, 7), 'it', IT],
  ['it weekday', day(2026, 11, 2), 'it', IT],
  ['it older, same year', day(2026, 2, 23), 'it', IT],
  ['it previous year', day(2025, 8, 30), 'it', IT],
]

describe('the date caption never moves a control behind the menu', () => {
  for (const [name, dayMs, locale, labels] of CASES) {
    for (const badges of [0, 1, 3]) {
      for (const available of [WIDTH_390, WIDTH_390 - 30, WIDTH_390 - 90]) {
        it(`${name}, ${badges} badge(s), ${available} pt`, () => {
          const dayCaption = String(new Date(dayMs).getDate())
          const layout = fitCameraBar({
            available,
            left: LEFT,
            actions: ACTIONS,
            qualityLabel: 'HD',
            rightWidth: rightWidthOf(badges),
            compactCaption: compactDateLabel(dayMs, NOW, locale, labels),
            dayCaption,
          })
          expect(layout.fit.overflow.map((a) => a.id)).toEqual(baseline(available, dayCaption, badges))
        })
      }
    }
  }

  it('the caption shows whenever it fits (room to spare: the worst phone case with no badge)', () => {
    const layout = fitCameraBar({
      available: WIDTH_390,
      left: LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: 0,
      compactCaption: 'Yday',
      dayCaption: '7',
    })
    expect(layout.dateCaption).toBe('Yday')
  })

  it('falls back to the day number when the caption would push a control out', () => {
    // Find a width where the number keeps a control that the caption would not.
    let found = false
    for (let available = 200; available < 420 && !found; available += 1) {
      const compact = fitCameraBar({
        available,
        left: LEFT,
        actions: ACTIONS,
        qualityLabel: 'HD',
        rightWidth: rightWidthOf(3),
        compactCaption: '30 Sep',
        dayCaption: '30',
      })
      if (compact.dateCaption === '30') {
        found = true
        expect(compact.fit.overflow.map((a) => a.id)).toEqual(baseline(available, '30', 3))
      }
    }
    expect(found).toBe(true)
  })
})

describe('the camera switch and the quality badge (planning#1197)', () => {
  it('the switch is pinned behind the menu: never an inline glyph, always last in the list', () => {
    for (const badges of [0, 1, 3]) {
      const layout = fitCameraBar({
        available: WIDTH_390,
        left: LEFT,
        actions: ACTIONS,
        qualityLabel: 'HD',
        rightWidth: rightWidthOf(badges),
        compactCaption: 'Today',
        dayCaption: '8',
        pinned: [CAMERA],
      })
      expect(layout.fit.inline.map((a) => a.id)).not.toContain('camera')
      expect(layout.left.map((a) => a.id)).not.toContain('camera')
      expect(layout.fit.overflow.map((a) => a.id).at(-1)).toBe('camera')
    }
  })

  it('PTZ and linked devices are the last to leave the bar; settings goes first, then quality (planning#1371)', () => {
    for (let available = 120; available <= WIDTH_390; available += 6) {
      const layout = fitCameraBar({
        available,
        left: LEFT,
        actions: ACTIONS,
        qualityLabel: 'HD',
        rightWidth: rightWidthOf(1),
        compactCaption: 'Today',
        dayCaption: '8',
        pinned: [CAMERA],
      })
      const overflow = layout.fit.overflow.map((a) => a.id)
      // Shed order: settings, then quality, then (only past that) PTZ / linked.
      if (overflow.includes('quality')) expect(overflow).toContain('settings')
      if (overflow.includes('ptz') || overflow.includes('linked')) {
        expect(overflow).toContain('quality')
        expect(overflow).toContain('settings')
      }
    }
    // 390 pt, two badges: PTZ and linked flat, the view options behind the menu.
    const phone = fitCameraBar({
      available: WIDTH_390,
      left: [...LEFT, CAMERA],
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(2),
      compactCaption: 'Today',
      dayCaption: '8',
      pill: true,
    })
    expect(phone.fit.inline.map((a) => a.id)).toEqual(expect.arrayContaining(['ptz', 'linked']))
    expect(phone.fit.overflow.map((a) => a.id)).toContain('settings')
    const narrow = fitCameraBar({
      available: 280,
      left: LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(1),
      compactCaption: 'Today',
      dayCaption: '8',
    })
    expect(narrow.fit.overflow.map((a) => a.id)).toContain('settings')
  })

  it('the quality badge wears its word when it stays in the bar', () => {
    for (let available = 120; available <= WIDTH_390; available += 6) {
      const layout = fitCameraBar({
        available,
        left: LEFT,
        actions: ACTIONS,
        qualityLabel: 'HD',
        rightWidth: rightWidthOf(1),
        compactCaption: 'Today',
        dayCaption: '8',
        pinned: [CAMERA],
      })
      const quality = layout.fit.inline.find((a) => a.id === 'quality')
      if (quality !== undefined) expect(quality.caption).toBe('HD')
    }
  })
})

describe('the day arrows yield first on a narrow line (planning#1294)', () => {
  const PREV = decl('dayPrev')
  const NEXT = decl('dayNext')
  const FOUR_LEFT = [PREV, LEFT[0] as ShellActionDecl, NEXT, CAMERA]
  const layoutAt = (windowWidth: number, badges: number, dayCaption = '16') =>
    fitCameraBar({
      available: windowWidth - 2 * SPACING.lg,
      left: FOUR_LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(badges),
      compactCaption: 'Yday',
      dayCaption,
      pill: true,
    })

  // 320 pt with all three status badges is below the bar's floor (back, date, camera, ⋯ and the
  // badges alone are 302 against 296): the badges never move, so it is not a case the fit can solve.
  for (const [windowWidth, badgeCases] of [[320, [0, 1, 2]], [360, [0, 2, 3]]] as const) {
    for (const badges of badgeCases) {
      it(`${windowWidth} pt, ${badges} badge(s): no overflow, the date chip and the camera switch stay`, () => {
        const layout = layoutAt(windowWidth, badges)
        expect(layout.fit.used).toBeLessThanOrEqual(windowWidth - 2 * SPACING.lg)
        const ids = layout.left.map((a) => a.id)
        expect(ids).toContain('date')
        expect(ids).toContain('camera')
        // The arrows are the only left items that may be gone.
        expect(ids.filter((id) => !DAY_ARROW_IDS.includes(id))).toEqual(['date', 'camera'])
      })
    }
  }

  it('360 pt with two badges sheds the arrows (four left items plus ⋯ and the pill do not fit)', () => {
    expect(layoutAt(360, 2).left.map((a) => a.id)).toEqual(['date', 'camera'])
  })

  it('keeps the arrows where the line holds them, and never sheds the camera switch', () => {
    const wide = layoutAt(430, 0)
    expect(wide.left.map((a) => a.id)).toEqual(['dayPrev', 'date', 'dayNext', 'camera'])
    for (let w = 280; w <= 430; w += 5) {
      expect(layoutAt(w, 2).left.map((a) => a.id)).toContain('camera')
    }
  })
})

describe('both glass pills never exceed the line (planning#1294)', () => {
  const FOUR_LEFT = [decl('dayPrev'), LEFT[0] as ShellActionDecl, decl('dayNext'), CAMERA]
  const at = (windowWidth: number, badges: number) =>
    fitCameraBar({
      available: windowWidth - 2 * SPACING.lg,
      left: FOUR_LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(badges),
      compactCaption: 'Yday',
      dayCaption: '16',
      pill: true,
      leftPill: true,
    })
  for (const [windowWidth, badgeCases] of [[390, [0, 1, 2, 3]], [320, [0, 1]]] as const) {
    for (const badges of badgeCases) {
      it(`${windowWidth} pt, ${badges} badge(s): fits, the date and camera stay, the right yields behind the menu`, () => {
        const layout = at(windowWidth, badges)
        expect(layout.fit.used).toBeLessThanOrEqual(windowWidth - 2 * SPACING.lg)
        const ids = layout.left.map((a) => a.id)
        expect(ids).toContain('date')
        expect(ids).toContain('camera')
      })
    }
  }

  it('the left pill is priced: at 390 pt the fit differs from the loose-left fit', () => {
    const input = {
      available: 390 - 2 * SPACING.lg,
      left: FOUR_LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(1),
      compactCaption: 'Yday',
      dayCaption: '16',
      pill: true,
    }
    const loose = fitCameraBar(input)
    const glass = fitCameraBar({ ...input, leftPill: true })
    expect(glass.fit.used).not.toBe(loose.fit.used)
  })
})

describe('the compact left pill gives its room to the right-hand actions (planning#1374)', () => {
  const FULL_LEFT = [
    decl('dayPrev'),
    { ...decl('date'), appearance: 'pill' as const },
    decl('dayNext'),
    CAMERA,
  ]
  const run = (width: number, badges: number, leftCompact: boolean) =>
    fitCameraBar({
      available: width - 2 * SPACING.lg,
      left: FULL_LEFT,
      actions: ACTIONS,
      qualityLabel: 'HD',
      rightWidth: rightWidthOf(badges),
      compactCaption: '7',
      dayCaption: '7',
      pill: true,
      leftPill: true,
      ...(leftCompact ? { leftCompact } : {}),
    })
  const leftPillWidth = (leftCompact: boolean): number =>
    FULL_LEFT.reduce((sum, a) => sum + glassSegmentWidth(a.id === 'date' ? { ...a, caption: '7' } : a, leftCompact), 0)

  it('the left pill is 20% narrower at its segments (178 -> 136 pt of segments with the day number)', () => {
    expect(leftPillWidth(false)).toBe(178)
    expect(leftPillWidth(true)).toBe(136)
    expect(leftPillWidth(true) / leftPillWidth(false)).toBeLessThanOrEqual(0.8)
  })

  it('390 pt, two badges: linked AND ptz stay flat (tighter badges, compact left pill)', () => {
    const now = run(390, 2, true)
    expect(now.fit.inline.map((a) => a.id)).toEqual(['linked', 'ptz'])
    expect(now.fit.overflow.map((a) => a.id)).toEqual(['settings', 'quality'])
    expect(now.fit.used).toBeLessThanOrEqual(390 - 2 * SPACING.lg)
  })

  it('375 pt, two badges: linked stays flat, ptz is the next to leave', () => {
    const now = run(375, 2, true)
    expect(now.fit.inline.map((a) => a.id)).toEqual(['linked'])
    expect(now.fit.used).toBeLessThanOrEqual(375 - 2 * SPACING.lg)
  })

  it('390 pt, no badge: linked AND ptz stay flat; the old pill kept only linked', () => {
    expect(run(390, 0, false).fit.inline.map((a) => a.id)).toEqual(['linked'])
    expect(run(390, 0, true).fit.inline.map((a) => a.id)).toEqual(['linked', 'ptz'])
  })

  it('never keeps a lower priority flat while a higher one leaves, at any width', () => {
    const rank: Record<string, number> = { linked: 4, ptz: 3, quality: 2, settings: 1 }
    for (let width = 320; width <= 430; width += 5) {
      for (const badges of [0, 1, 2, 3]) {
        const { fit } = run(width, badges, true)
        const lowestKept = Math.min(...fit.inline.map((a) => rank[a.id] ?? 0), 9)
        for (const gone of fit.overflow) expect(rank[gone.id] ?? 0, `${width}/${badges}`).toBeLessThanOrEqual(lowestKept)
      }
    }
  })
})
