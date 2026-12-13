import { describe, it, expect } from 'vitest'
import {
  playbackBarFit,
  playbackBarTiers,
  playbackBarSideWidths,
  playbackBarQualityPlace,
  playbackBarGapSet,
  QUALITY_LINE_HEIGHT_RATIO,
  acceptMeasuredWidth,
  estimateWidestBar,
  NARROWEST_BAR_WIDTH,
  NARROWEST_TIER,
  type PlaybackBarFit,
  type PlaybackBarHost,
} from '../playback-bar-fit.js'
import {
  CHIP_HEIGHT,
  PLAY_HIT,
  REFERENCE_WIDTH,
  TOUCH_FLOOR,
  TRANSPORT_HIT,
  hitSlopFor,
  scaleDimension,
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

describe('one row whenever the controls fit (planning#1197)', () => {
  /** At the live edge no jog / step is offered, so nothing is priced or reserved for them. */
  const live = (host: PlaybackBarHost): PlaybackBarHost => ({ ...host, transport: false })

  it('LIVE is ONE row on the 420pt rail, medium, where the transport does not fit', () => {
    const fit = playbackBarFit(420, live(measuredTheater(420, 'medium')))
    expect(fit.wrap).toBe(false)
  })

  it('LIVE is ONE row on a 390pt phone, small and medium density', () => {
    for (const density of ['small', 'medium'] as const) {
      expect(playbackBarFit(REFERENCE_WIDTH, live(theater(REFERENCE_WIDTH, density))).wrap, density).toBe(false)
    }
  })

  it('a host that shows the transport still wraps where it does not fit — phone playback', () => {
    const fit = playbackBarFit(REFERENCE_WIDTH, theater(REFERENCE_WIDTH, 'small'))
    expect(fit.wrap).toBe(true)
    expect(fit).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline' })
  })

  it('a host that cannot wrap never gets a wrap tier', () => {
    expect(playbackBarTiers(false).some((t) => t.wrap)).toBe(false)
    expect(playbackBarTiers(true)[0].wrap).toBe(false)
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
    expect(wrapLadder.map((t) => t.wrap)).toEqual([
      false, false, true, true, true, true, true, true, true, false, false, false, false,
    ])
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

describe('the wrapped bar draws its first row and the record actions out (planning#1197)', () => {
  const phone = 390
  const withRowOne = (host: PlaybackBarHost): PlaybackBarHost => ({
    ...host,
    quality: true,
    recordActions: 3,
  })

  it('the new rungs sit ABOVE today’s wrap rungs, and one-row tiers carry neither', () => {
    const ladder = playbackBarTiers(true)
    const firstWrap = ladder.findIndex((t) => t.wrap)
    expect(ladder[firstWrap]).toMatchObject({ sides: true, expandRecord: true })
    expect(ladder[firstWrap + 1]).toMatchObject({ sides: true, expandRecord: false })
    // Row 1 is shed in the operator's order BEFORE it gives the sides up: tight
    // gaps, then `between` centring, then no frame-step pair (±10 s stays).
    expect(ladder[firstWrap + 2]).toMatchObject({ sides: true, gaps: 'tight', centring: 'bar', allowStep: true })
    expect(ladder[firstWrap + 3]).toMatchObject({ sides: true, gaps: 'tight', centring: 'between', allowStep: true })
    expect(ladder[firstWrap + 4]).toMatchObject({
      sides: true,
      gaps: 'tight',
      centring: 'between',
      allowStep: false,
      allowJog: true,
    })
    expect(ladder[firstWrap + 5]).toMatchObject({ sides: false, expandRecord: false })
    for (const tier of ladder.filter((t) => !t.wrap)) {
      expect(tier.sides).toBe(false)
      expect(tier.expandRecord).toBe(false)
    }
  })

  it('prices the side slots twice (the play button stays centred) and the actions as chips', () => {
    const host = withRowOne(theater(phone, 'small'))
    const wrapped = playbackBarTiers(true).filter((t) => t.wrap)
    const [rich, sidesOnly] = wrapped
    const today = wrapped.find((t) => !t.sides)!
    const base = estimateWidestBar(today, phone, host)
    expect(estimateWidestBar(sidesOnly, phone, host)).toBeGreaterThan(base)
    expect(estimateWidestBar(rich, phone, host)).toBeGreaterThanOrEqual(estimateWidestBar(sidesOnly, phone, host))
    // A host with nothing for row 1 pays nothing for it.
    expect(estimateWidestBar(sidesOnly, phone, theater(phone, 'small'))).toBe(
      estimateWidestBar(today, phone, theater(phone, 'small')),
    )
  })

  it('is chosen only when its price fits, at every width and density', () => {
    for (const density of DENSITIES) {
      for (let width = 300; width <= 700; width += 5) {
        const host = withRowOne(theater(width, density))
        const fit = playbackBarFit(width, host)
        if (fit.wrap && (fit.sides || fit.expandRecord)) {
          expect(estimateWidestBar(fit, width, host), `${density} ${width}`).toBeLessThanOrEqual(width)
        }
      }
    }
  })

  it('a 390pt phone at small density carries the sides with the step pair (tight gaps); 420pt has the full gaps', () => {
    expect(playbackBarFit(phone, withRowOne(theater(phone, 'small')))).toMatchObject({
      wrap: true,
      sides: true,
      allowStep: true,
      reserveSlots: true,
    })
    expect(playbackBarFit(420, withRowOne(theater(420, 'small')))).toMatchObject({
      wrap: true,
      sides: true,
      gaps: 'normal',
      centring: 'bar',
      allowStep: true,
    })
  })

  it('390pt MEDIUM in playback keeps the quality chip on row 1 AND the frame-step pair (no audio slot to pay for)', () => {
    for (const measured of [undefined, { leading: 80, rate: 60, quality: 60 }]) {
      const host = { ...withRowOne(theater(phone, 'medium')), measured }
      const fit = playbackBarFit(phone, host)
      expect(fit).toMatchObject({
        wrap: true,
        sides: true,
        gaps: 'tight',
        centring: 'between',
        allowStep: true,
        allowJog: true,
        reserveSlots: true,
      })
      expect(playbackBarQualityPlace(fit)).toBe('row1')
      expect(estimateWidestBar(fit, phone, host)).toBeLessThanOrEqual(phone)
      // The rungs above it were each priced and refused.
      const above = playbackBarTiers(true).filter((t) => t.wrap && t.sides)
      const index = above.findIndex((t) => JSON.stringify(t) === JSON.stringify(fit))
      expect(index).toBeGreaterThan(0)
      for (const tier of above.slice(0, index)) {
        expect(estimateWidestBar(tier, phone, host)).toBeGreaterThan(phone)
      }
    }
  })

  it('`between` row 1 pays each side at its own width, not twice the wider one', () => {
    const host = withRowOne(theater(phone, 'medium'))
    const tight = playbackBarTiers(true).filter((t) => t.wrap && t.sides && t.gaps === 'tight' && t.allowStep)
    const [bar, between] = tight
    expect(bar.centring).toBe('bar')
    expect(between.centring).toBe('between')
    expect(estimateWidestBar(between, phone, host)).toBeLessThan(estimateWidestBar(bar, phone, host))
  })

  it('row 1 pays the two gaps of its three rendered children, on either centring', () => {
    const host = { ...withRowOne(theater(phone, 'medium')), measured: { leading: 70, rate: 50, quality: 100 } }
    const bare = { ...host, quality: false }
    for (const centring of ['bar', 'between'] as const) {
      const tier = playbackBarTiers(true).find((t) => t.sides && t.centring === centring && t.gaps === 'tight')!
      const gap = scaleDimension(playbackBarGapSet('tight').gap, host.scale)
      const added = estimateWidestBar(tier, phone, host) - estimateWidestBar(tier, phone, bare)
      // `bar`: both slots held at the chip's width; `between`: the chip alone. Two gaps either way.
      expect(added).toBe((centring === 'bar' ? 2 : 1) * 100 + 2 * gap)
    }
  })

  it('expands the record actions only where they fit, and collapses to the dot otherwise', () => {
    const rich = playbackBarTiers(true).find((t) => t.expandRecord)!
    const host = { ...theater(phone, 'small'), recordActions: 3 }
    const needed = estimateWidestBar(rich, phone, host)
    expect(playbackBarFit(needed, { ...host, scale: scaleForWidth(needed, 'small') }).expandRecord).toBe(true)
    const many = { ...host, recordActions: 12 }
    expect(playbackBarFit(phone, many).expandRecord).toBe(false)
  })

  it('the first-paint estimate covers the widest label of either language, and two lines fit the chip', () => {
    const rich = playbackBarTiers(true).find((t) => t.sides)!
    const host = withRowOne(theater(phone, 'medium'))
    // A chip measured at 6 characters of 11 pt bold + padding, chevron, gap, border (the widest "Medium"/"Bassa").
    const scale = host.scale
    const measuredWidest = scaleDimension(6 * 7 + 2 * 4 + 13 + 2 + 2, scale)
    const withMeasured = estimateWidestBar(rich, phone, { ...host, measured: { quality: measuredWidest } })
    expect(estimateWidestBar(rich, phone, host)).toBeGreaterThanOrEqual(withMeasured)
    // Two lines of the chip's text, at the line height the bar sets, inside the fixed chip height less its border.
    for (const density of DENSITIES) {
      for (const width of [240, 320, 390, 480, 840]) {
        const s = scaleForWidth(width, density)
        const line = Math.round(scaleDimension(11, s) * QUALITY_LINE_HEIGHT_RATIO)
        expect(2 * line, `${density} ${width}`).toBeLessThanOrEqual(scaleDimension(CHIP_HEIGHT, s) - 2)
      }
    }
  })

  it('a measured quality chip replaces the estimate', () => {
    const rich = playbackBarTiers(true).find((t) => t.sides)!
    const host = withRowOne(theater(phone, 'small'))
    const wide = estimateWidestBar(rich, phone, { ...host, measured: { quality: 120 } })
    expect(wide).toBeGreaterThan(estimateWidestBar(rich, phone, host))
  })
})

describe('the quality selector is priced on every rung (planning#1197)', () => {
  const withQuality = (host: PlaybackBarHost): PlaybackBarHost => ({ ...host, quality: true })

  it('knows where it lives: row 1, the trailing side, or the overflow menu', () => {
    for (const tier of playbackBarTiers(true)) {
      const place = playbackBarQualityPlace(tier)
      if (tier.wrap && tier.sides) expect(place).toBe('row1')
      else if (tier.secondary === 'overflow') expect(place).toBe('overflow')
      else expect(place).toBe('trailing')
    }
  })

  it('a one-row rung pays for it on the trailing side, an overflow rung does not', () => {
    const host = fixedFull(840, 'small')
    const [full] = playbackBarTiers(false)
    expect(estimateWidestBar(full, 840, withQuality(host))).toBeGreaterThan(estimateWidestBar(full, 840, host))
    const overflow = playbackBarTiers(false).find((t) => t.secondary === 'overflow')!
    expect(estimateWidestBar(overflow, 300, withQuality(host))).toBe(estimateWidestBar(overflow, 300, host))
  })

  it('a wrapped rung without sides pays for it on the second row', () => {
    const host = theater(420, 'small')
    const today = playbackBarTiers(true).find((t) => t.wrap && !t.sides)!
    expect(estimateWidestBar(today, 420, withQuality(host))).toBeGreaterThanOrEqual(
      estimateWidestBar(today, 420, host),
    )
  })

  it('the tier it picks fits with the selector, every width and density, wrap or not', () => {
    for (const density of DENSITIES) {
      for (const canWrap of [true, false]) {
        for (let width = NARROWEST_BAR_WIDTH + 40; width <= 1500; width += 7) {
          const host = withQuality({ ...theater(width, density), canWrap })
          const fit = playbackBarFit(width, host)
          if (fit === NARROWEST_TIER) continue
          expect(estimateWidestBar(fit, width, host), `${density} ${canWrap} ${width}`).toBeLessThanOrEqual(width)
        }
      }
    }
  })

  it('is monotone with the selector too — a wider bar never carries less', () => {
    const rank = (f: PlaybackBarFit): number =>
      playbackBarTiers(true).findIndex((t) => JSON.stringify(t) === JSON.stringify(f))
    for (const density of DENSITIES) {
      let last = Number.POSITIVE_INFINITY
      for (let width = 260; width <= 1100; width += 10) {
        const r = rank(playbackBarFit(width, withQuality({ ...theater(width, density) })))
        // A richer rung has a LOWER index; the index may only fall as the width grows.
        if (r >= 0) {
          expect(r, `${density} ${width}`).toBeLessThanOrEqual(last)
          last = r
        }
      }
    }
  })

  it('a measured selector replaces the first-paint estimate on a trailing rung', () => {
    const [full] = playbackBarTiers(false)
    const host = withQuality(fixedFull(840, 'small'))
    expect(estimateWidestBar(full, 840, { ...host, measured: { quality: 180 } })).toBeGreaterThan(
      estimateWidestBar(full, 840, host),
    )
  })
})
