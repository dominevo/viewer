import { describe, it, expect } from 'vitest'
import {
  playbackBarFit,
  playbackBarTiers,
  playbackBarSideWidths,
  acceptMeasuredWidth,
  estimateWidestBar,
  isCompactBar,
  NARROWEST_BAR_WIDTH,
  NARROWEST_TIER,
  type PlaybackBarFit,
  type PlaybackBarHost,
} from '../playback-bar-fit.js'
import {
  CHIP_HEIGHT,
  COMPACT_BAR_MAX_WIDTH,
  PLAY_HIT,
  REFERENCE_WIDTH,
  TOUCH_FLOOR,
  TRANSPORT_HIT,
  hitSlopFor,
  scaleForWidth,
  type ToolbarDensity,
} from '../timeline-scale-tokens.js'

/**
 * The playback bar must never paint one control over another, at any width,
 * at any toolbar density.
 *
 * Operator, 2026-10-06, web, timeline on the right (380pt rail, `medium`
 * density — the default): the record dot sat on top of +10s next to the
 * speed chip. Measured in a browser, the bar overlapped at EVERY width at
 * `medium` and `large`: the estimate scaled by width only (density is ×1.2 /
 * ×1.45 on top), and priced the two equal-weight side groups as their sum
 * instead of twice the wider one.
 */

const DENSITIES: readonly ToolbarDensity[] = ['small', 'medium', 'large']

/** The theater: wraps, records, steps. */
function theater(width: number, density: ToolbarDensity): PlaybackBarHost {
  return { scale: scaleForWidth(width, density), canWrap: true, trailingIcon: true, canStep: true }
}

/** The on-demand overlay: fixed chrome height, no record, no step, `small`. */
function overlay(width: number): PlaybackBarHost {
  return { scale: scaleForWidth(width), canWrap: false, trailingIcon: false, canStep: false }
}

/** A fixed-height host that does carry everything — the worst single-row case. */
function fixedFull(width: number, density: ToolbarDensity): PlaybackBarHost {
  return { scale: scaleForWidth(width, density), canWrap: false, trailingIcon: true, canStep: true }
}

const FULL = playbackBarTiers(true)[0]
const FULL_BETWEEN = playbackBarTiers(true)[1]

/**
 * What the bar measured of itself on the web build at the 420pt rail, `medium`
 * (2026-10-07): LIVE + padlock 70, Go-to-live 69, the "1×" speed chip 59.
 */
const RAIL_420_MEASURED = { leading: 70, rate: 59 }

function measuredTheater(width: number, density: ToolbarDensity): PlaybackBarHost {
  return { ...theater(width, density), measured: RAIL_420_MEASURED }
}

/** A host that draws NO armed shape — prices the idle row alone. */
function idleOnly(host: PlaybackBarHost): PlaybackBarHost {
  return { ...host, trailingIcon: false }
}

describe('the 420pt rail, medium (operator case 2026-10-07, redrawn by planning#1197)', () => {
  /**
   * The 44pt transport hits, the 52pt Play and the 32pt chips (planning#1197)
   * price the full row at 460pt unscaled: the 420pt rail no longer fits ONE
   * row at medium density, and neither does the centred-between variant. It
   * wraps, and wrapping drops nothing.
   */
  it('wraps — the single row it used to draw no longer fits', () => {
    const fit = playbackBarFit(420, measuredTheater(420, 'medium'))
    expect(fit.wrap).toBe(true)
    expect(fit).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline', reserveSlots: true })
  })

  it('neither one-row centring fits there — the wrap is forced, not a choice', () => {
    const host = measuredTheater(420, 'medium')
    expect(estimateWidestBar(FULL, 420, host)).toBeGreaterThan(420)
    expect(estimateWidestBar(FULL_BETWEEN, 420, idleOnly(host))).toBeGreaterThan(420)
    expect(estimateWidestBar(FULL_BETWEEN, 420, host)).toBeGreaterThan(420)
  })

  it('the first paint — nothing measured yet — already wraps, so it never jumps', () => {
    expect(playbackBarFit(420, theater(420, 'medium')).wrap).toBe(true)
  })

  it('840pt (the screenshot read as points): one row centred on the bar, idle and armed', () => {
    for (const host of [theater(840, 'medium'), measuredTheater(840, 'medium')]) {
      expect(playbackBarFit(840, host)).toEqual(FULL)
      expect(playbackBarFit(840, idleOnly(host))).toEqual(FULL)
    }
  })

  it('the sides are priced from what the bar measured of itself', () => {
    const host = measuredTheater(420, 'medium')
    const sides = playbackBarSideWidths(FULL_BETWEEN, host)
    // LIVE + padlock as measured; the end group is the 32pt chip scaled, a
    // 12pt gap scaled, and the measured rate chip.
    expect(sides.leading).toBe(70)
    expect(sides.trailing).toBeGreaterThan(RAIL_420_MEASURED.rate)
  })
})

describe('the phone default is TWO rows (planning#1197)', () => {
  it('a compact host starts the ladder on the wrap tiers', () => {
    const compact = playbackBarTiers(true, true)
    expect(compact[0].wrap).toBe(true)
    expect(compact.some((t) => !t.wrap)).toBe(true)
    // A host that cannot wrap never gets one, compact or not.
    expect(playbackBarTiers(false, true).some((t) => t.wrap)).toBe(false)
    // The regular ladder still tries the single row first.
    expect(playbackBarTiers(true)[0].wrap).toBe(false)
  })

  it('a compact host wraps even when the single row would fit', () => {
    const wide = { ...theater(480, 'small'), compact: true }
    expect(estimateWidestBar(FULL, 480, wide)).toBeLessThanOrEqual(480)
    expect(playbackBarFit(480, wide).wrap).toBe(true)
    expect(playbackBarFit(480, { ...wide, compact: false }).wrap).toBe(false)
  })

  it('a phone in portrait (390pt, small) is two rows with every control', () => {
    const fit = playbackBarFit(REFERENCE_WIDTH, { ...theater(REFERENCE_WIDTH, 'small'), compact: true })
    expect(fit.wrap).toBe(true)
    expect(fit).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline' })
  })

  it('compact is a phone-width thing: wider bars keep their single row', () => {
    expect(isCompactBar(390)).toBe(true)
    expect(isCompactBar(COMPACT_BAR_MAX_WIDTH)).toBe(true)
    expect(isCompactBar(COMPACT_BAR_MAX_WIDTH + 1)).toBe(false)
    expect(isCompactBar(840)).toBe(false)
  })
})

describe('the touch floor (planning#1197)', () => {
  it('a transport control is a 44pt hit, Play 52pt, a chip a 32pt box', () => {
    expect(TRANSPORT_HIT).toBeGreaterThanOrEqual(TOUCH_FLOOR)
    expect(PLAY_HIT).toBeGreaterThan(TRANSPORT_HIT)
    expect(CHIP_HEIGHT).toBeLessThan(TOUCH_FLOOR)
  })

  it('hitSlopFor lifts anything drawn under 44 to 44, and leaves the rest alone', () => {
    for (const size of [16, 24, 30, 32, 40, 43]) {
      const slop = hitSlopFor(size)
      expect(size + slop.top + slop.bottom, String(size)).toBeGreaterThanOrEqual(TOUCH_FLOOR)
      expect(size + slop.left + slop.right, String(size)).toBeGreaterThanOrEqual(TOUCH_FLOOR)
    }
    expect(hitSlopFor(44)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
    expect(hitSlopFor(52)).toEqual({ top: 0, bottom: 0, left: 0, right: 0 })
  })
})

describe('the operator case, 2026-10-06: 380pt rail, timeline on the right', () => {
  it('at medium density the bar no longer claims one row that overlaps — it wraps', () => {
    const fit = playbackBarFit(380, theater(380, 'medium'))
    expect(fit.wrap).toBe(true)
    // Nothing is dropped and nothing is hidden: wrapping is the first remedy.
    expect(fit).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline' })
    // The single row it used to draw does NOT fit — the defect, priced.
    expect(estimateWidestBar(FULL, 380, theater(380, 'medium'))).toBeGreaterThan(380)
  })

  it('at small density it wraps too — the 44pt transport no longer fits one row', () => {
    const fit = playbackBarFit(380, theater(380, 'small'))
    expect(fit.wrap).toBe(true)
    expect(fit).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline' })
  })
})

describe('the ladder runs in the operator’s order', () => {
  it('centred → centred between the sides → wrap → compressed gaps → overflow → shed transport', () => {
    const wrapLadder = playbackBarTiers(true)
    expect(wrapLadder.map((t) => t.wrap)).toEqual([false, false, true, true, false, false, false, false])
    expect(wrapLadder.slice(0, 2).map((t) => t.centring)).toEqual(['bar', 'between'])
    const fixed = playbackBarTiers(false)
    // Never a wrap where the host cannot grow.
    expect(fixed.some((t) => t.wrap)).toBe(false)
    expect(fixed.map((t) => [t.centring, t.gaps, t.secondary, t.allowStep, t.allowJog])).toEqual([
      ['bar', 'normal', 'inline', true, true],
      ['between', 'normal', 'inline', true, true],
      ['bar', 'tight', 'inline', true, true],
      ['bar', 'tight', 'overflow', true, true],
      ['bar', 'tight', 'overflow', false, true],
      ['bar', 'tight', 'overflow', false, false],
    ])
  })

  it('a fixed-height host moves record + speed into the overflow before shedding any transport', () => {
    // 260pt at medium density: too narrow for one inline row.
    const fit = playbackBarFit(260, fixedFull(260, 'medium'))
    expect(fit.wrap).toBe(false)
    expect(fit.secondary).toBe('overflow')
    expect(fit.allowJog).toBe(true)
  })

  it('the overlay at its narrowest panel keeps every transport control (it has no record control)', () => {
    const fit = playbackBarFit(222, overlay(222))
    // The 44pt transport no longer fits at the full gaps: it keeps the jog and
    // the step and tightens the gaps rather than shedding either.
    expect(fit).toMatchObject({ wrap: false, allowJog: true, allowStep: true, secondary: 'inline' })
    expect(estimateWidestBar(fit, 222, overlay(222))).toBeLessThanOrEqual(222)
  })
})

describe('the tier it picks actually fits — every width, every density', () => {
  const rank = (f: PlaybackBarFit, ladder: readonly PlaybackBarFit[]): number =>
    ladder.length - ladder.indexOf(f)

  for (const density of DENSITIES) {
    it(`theater, ${density}`, () => {
      for (let w = NARROWEST_BAR_WIDTH; w <= 900; w += 1) {
        const host = theater(w, density)
        const fit = playbackBarFit(w, host)
        // At the very narrowest widths a large floor tier is still wider than
        // the room; the hosts that exist there are the drawer and the overlay.
        if (fit === NARROWEST_TIER) continue
        expect(estimateWidestBar(fit, w, host), `${w}pt`).toBeLessThanOrEqual(w)
      }
    })

    it(`theater with WIDER-than-estimated measured chips, ${density}`, () => {
      // A measurement that comes back wider than the constant (a longer rate
      // label, a translated LIVE) is priced as it is — never the constant.
      for (let w = NARROWEST_BAR_WIDTH; w <= 900; w += 1) {
        const host: PlaybackBarHost = { ...theater(w, density), measured: { leading: 110, rate: 95 } }
        const fit = playbackBarFit(w, host)
        // Chips this wide cannot fit the floor at the narrowest widths; every
        // tier ABOVE the floor that is chosen must.
        if (fit === NARROWEST_TIER) continue
        expect(estimateWidestBar(fit, w, host), `${w}pt`).toBeLessThanOrEqual(w)
      }
    })

    it(`fixed host, ${density}, from the drawer/overlay widths up`, () => {
      // A fixed host at `large` density is the one place the floor can still
      // be wider than the room at very small widths; the hosts that exist at
      // those widths either wrap (the drawer) or are `small` (the overlay).
      const from = density === 'small' ? NARROWEST_BAR_WIDTH : 236
      for (let w = from; w <= 800; w += 1) {
        const host = fixedFull(w, density)
        const fit = playbackBarFit(w, host)
        if (fit === NARROWEST_TIER) continue
        expect(estimateWidestBar(fit, w, host), `${w}pt`).toBeLessThanOrEqual(w)
      }
    })

    it(`is monotone — a wider bar never carries less (${density})`, () => {
      const ladder = playbackBarTiers(true)
      for (let w = NARROWEST_BAR_WIDTH; w < 900; w += 1) {
        const a = playbackBarFit(w, theater(w, density))
        const b = playbackBarFit(w + 1, theater(w + 1, density))
        expect(rank(a, ladder) <= rank(b, ladder), String(w)).toBe(true)
      }
    })
  }

  it('the ladder bottoms out at the narrowest width', () => {
    const host = fixedFull(NARROWEST_BAR_WIDTH, 'small')
    expect(estimateWidestBar(NARROWEST_TIER, NARROWEST_BAR_WIDTH, host)).toBeLessThanOrEqual(
      NARROWEST_BAR_WIDTH,
    )
  })
})

describe('the estimator is anchored to the component', () => {
  /**
   * At scale 1 (the first-paint estimate): LIVE 70, jog/step 44, play 52, chip
   * 32; 8pt row padding a side, 4pt tight gaps, 12pt chip gap. Centred on the
   * BAR the sides are equal-weight, so the row pays twice the wider side:
   * 16 + 8 + (52 + 4·44 + 4·4) + 2·(32 + 12 + 52) = 460.
   * Centred BETWEEN the sides it pays each once: 16 + 8 + 244 + 70 + 96 = 434.
   */
  it('prices the full single row at 460pt unscaled, 434pt centred between the sides', () => {
    const host = theater(REFERENCE_WIDTH, 'small')
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH, host)).toBe(460)
    expect(estimateWidestBar(FULL_BETWEEN, REFERENCE_WIDTH, host)).toBe(434)
  })

  it('scales with the DENSITY, token by token, rounded the way the tokens round', () => {
    const small = estimateWidestBar(FULL, REFERENCE_WIDTH, theater(REFERENCE_WIDTH, 'small'))
    const medium = estimateWidestBar(FULL, REFERENCE_WIDTH, theater(REFERENCE_WIDTH, 'medium'))
    expect(medium).toBe(552)
    expect(medium).toBeGreaterThan(small)
  })

  it('a measured chip replaces the constant; a failed measurement does not', () => {
    const base = theater(REFERENCE_WIDTH, 'medium')
    const measured: PlaybackBarHost = { ...base, measured: { leading: 69, rate: 59 } }
    // The rate chip is priced 62 → 59 on both sides of the centred row.
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH, measured)).toBe(552 - 2 * 3)
    for (const bad of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
      const failed: PlaybackBarHost = { ...base, measured: { leading: bad, rate: bad } }
      expect(estimateWidestBar(FULL, REFERENCE_WIDTH, failed), String(bad)).toBe(552)
    }
  })

  it('an unknown host is priced at the width-only scale with every control', () => {
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH)).toBe(460)
  })

  it('takes a new measurement only when it is usable and moved by half a point', () => {
    expect(acceptMeasuredWidth(undefined, 59)).toBe(true)
    expect(acceptMeasuredWidth(59, 59.3)).toBe(false)
    expect(acceptMeasuredWidth(59, 61)).toBe(true)
    expect(acceptMeasuredWidth(59, 0)).toBe(false)
    expect(acceptMeasuredWidth(undefined, Number.NaN)).toBe(false)
  })

  it('answers a degenerate width with the narrowest tier, never a crash', () => {
    for (const width of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(playbackBarFit(width)).toEqual(NARROWEST_TIER)
    }
  })
})
