import { describe, expect, it } from 'vitest'

import { fitBottomNav, slotPillTarget, type BottomNavFitInput } from '../bottom-nav-fit.js'
import { SPACING } from '../../theme/tokens.js'
import { BOTTOM_NAV_COMPACT_ENTRIES, BOTTOM_NAV_COMPACT_SIDE_MARGIN, BOTTOM_NAV_LABEL_SIZE, BOTTOM_NAV_MIN_LABEL_SIZE, BOTTOM_NAV_MIN_SLOT, bottomNavCompact } from '../bottom-nav-metrics.js'

/** Measured in Chromium with the system font at 10 pt: Home, Serie, Film, Video, Catalogo, Impostazioni. */
const ITALIAN = [28.2, 25.4, 20.2, 27.3, 43.2, 61.2]
/** The row inside the capsule of a phone this wide: the compact side margin, the glass border and the compact padding. */
const row = (phone: number): number => phone - 2 * (BOTTOM_NAV_COMPACT_SIDE_MARGIN + 1 + SPACING.xs)
const fit = (over: Partial<BottomNavFitInput> = {}) => fitBottomNav({ rowWidth: row(390), labelWidths: ITALIAN, fontScale: 1, ...over })
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0)

describe('bottomNavCompact', () => {
  it('is for six entries only: every bar of five or fewer is drawn as before', () => {
    expect(BOTTOM_NAV_COMPACT_ENTRIES).toBe(6)
    expect([1, 2, 3, 4, 5, 6].map(bottomNavCompact)).toEqual([false, false, false, false, false, true])
  })
})

describe('fitBottomNav', () => {
  it('keeps the Italian labels at their usual size on every phone at the normal text size', () => {
    for (const phone of [320, 360, 375, 390]) expect(fit({ rowWidth: row(phone) })?.labelSize).toBe(BOTTOM_NAV_LABEL_SIZE)
  })

  it('gives every label its width plus the air the curves take, in a slot of at least 44, and fills the row exactly', () => {
    for (const phone of [320, 360, 375, 390, 520]) {
      for (const fontScale of [0.8, 1, 1.15, 1.3, 2, 3.1]) {
        const r = fit({ rowWidth: row(phone), fontScale })
        if (r === null) throw new Error('measured, so it must fit')
        expect(sum(r.slots)).toBeCloseTo(row(phone), 5)
        r.slots.forEach((slot, i) => {
          expect(slot).toBeGreaterThanOrEqual(BOTTOM_NAV_MIN_SLOT)
          expect(slot).toBeGreaterThanOrEqual((ITALIAN[i] ?? 0) * (r.labelSize / BOTTOM_NAV_LABEL_SIZE) + 11.99)
        })
      }
    }
  })

  it('keeps the slots equal while every label fits an equal share', () => {
    const slots = fit({ rowWidth: 504 })?.slots ?? []
    expect(new Set(slots)).toEqual(new Set([84]))
  })

  it('takes width only for the label that needs more than an equal share; the others stay equal', () => {
    const slots = fit({ rowWidth: row(390) })?.slots ?? []
    expect(slots[5]).toBeCloseTo(73.2, 5)
    expect(new Set(slots.slice(0, 5).map((s) => s.toFixed(3))).size).toBe(1)
    // 320: Catalogo needs more than a share too
    expect(fit({ rowWidth: row(320) })?.slots.map((s) => Math.round(s))).toEqual([44, 44, 44, 44, 55, 73])
  })

  it('follows a larger system text size while there is room, then stops growing instead of cutting a label', () => {
    expect(fit({ fontScale: 1.3 })?.labelSize).toBeCloseTo(13, 5)
    const most = fit({ fontScale: 3.1 })?.labelSize ?? 0
    expect(most).toBeGreaterThan(14)
    expect(most).toBeLessThan(15)
    // on the narrowest phone the row is already full at the normal size
    expect(fit({ rowWidth: row(320), fontScale: 1.3 })?.labelSize).toBeCloseTo(10, 0)
  })

  it('honours a smaller system text size', () => {
    expect(fit({ fontScale: 0.8 })?.labelSize).toBeCloseTo(8, 5)
  })

  it('shrinks all labels together when they do not fit, never below the smallest readable size', () => {
    const long = [50, 50, 50, 50, 50, 50]
    expect(fit({ rowWidth: row(375), labelWidths: long })?.labelSize).toBeLessThan(BOTTOM_NAV_LABEL_SIZE)
    const tooLong = fit({ rowWidth: row(320), labelWidths: [90, 90, 90, 90, 90, 90] })
    expect(tooLong?.labelSize).toBe(BOTTOM_NAV_MIN_LABEL_SIZE)
    expect(sum(tooLong?.slots ?? [])).toBeCloseTo(row(320), 5)
  })

  it('a label taller than the capsule is not drawn, whatever the width', () => {
    expect(fit({ rowWidth: 2000, fontScale: 3.1 })?.labelSize).toBeLessThanOrEqual(22)
  })

  it('answers nothing before the row and every label are measured', () => {
    expect(fit({ rowWidth: 0 })).toBeNull()
    expect(fit({ labelWidths: [10, undefined, 10] })).toBeNull()
    expect(fit({ labelWidths: [] })).toBeNull()
  })
})

describe('the Cameras bar, five entries (planning#1504)', () => {
  /** Measured the same way: Telecamere, Wall, Libreria, Avvisi, Impostazioni. */
  const CAMERAS_APP = [55.4, 20.2, 36.4, 27.8, 61.2]
  /** The Activity button at the right of the pages without a top bar, its padding included. */
  const ACTIVITY = 72
  const bar = (rowWidth: number, fontScale: number) => {
    const fitted = fitBottomNav({ rowWidth, labelWidths: CAMERAS_APP, fontScale })
    if (fitted === null) throw new Error('measured, so it must fit')
    return fitted
  }
  const cut = ({ labelSize, slots }: ReturnType<typeof bar>): boolean =>
    slots.some((slot, i) => slot < ((CAMERAS_APP[i] ?? 0) * labelSize) / BOTTOM_NAV_LABEL_SIZE)

  it('grows with text at 135% on a 390 phone, and keeps its usual size on a 320 one', () => {
    expect(bar(row(390), 1.35).labelSize).toBeCloseTo(13.5, 5)
    expect(cut(bar(row(390), 1.35))).toBe(false)
    expect(bar(row(320), 1).labelSize).toBe(BOTTOM_NAV_LABEL_SIZE)
    expect(cut(bar(row(320), 1))).toBe(false)
  })

  it('cuts no label beside the Activity button either', () => {
    expect(cut(bar(row(390) - ACTIVITY, 1.35))).toBe(false)
    expect(cut(bar(row(320) - ACTIVITY, 1))).toBe(false)
  })
})

describe('slotPillTarget', () => {
  it('sits on the slot of the lit entry, as wide as it', () => {
    expect(slotPillTarget(2, [40, 50, 60])).toEqual({ index: 2, x: 90, width: 60, visible: true })
    expect(slotPillTarget(0, [40, 50, 60])).toEqual({ index: 0, x: 0, width: 40, visible: true })
  })
  it('is hidden with no lit entry', () => {
    expect(slotPillTarget(-1, [40, 50])).toEqual({ index: -1, x: 0, width: 0, visible: false })
  })
})
