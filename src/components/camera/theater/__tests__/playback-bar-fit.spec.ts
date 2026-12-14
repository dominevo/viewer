import { describe, it, expect } from 'vitest'
import {
  playbackBarFit,
  playbackBarTiers,
  playbackBarQualityPlace,
  playbackBarGapSet,
  CAPTURE_BLOCK_UNITS,
  CAPTURE_SEGMENT,
  CAPTURE_SEGMENTS,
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

/**
 * What the bar measured of itself on the web build at the 420pt rail, `medium`
 * (2026-10-07): LIVE + padlock 70, Go-to-live 69, the "1×" speed chip 59.
 */
const RAIL_420_MEASURED = { rate: 59 }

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

  it('the one centred row does not fit there — the wrap is forced, not a choice', () => {
    const host = measuredTheater(420, 'medium')
    expect(estimateWidestBar(FULL, 420, host)).toBeGreaterThan(420)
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

  it('a measured rate chip never prices BELOW the estimate (the leading side holds Go-live + the speed chip)', () => {
    const base = theater(420, 'medium')
    const measured = measuredTheater(420, 'medium')
    expect(estimateWidestBar(FULL, 420, measured)).toBe(estimateWidestBar(FULL, 420, base))
  })
})

describe('the rung does not depend on the state (planning#1216)', () => {
  it('every rung is the equal-weight bar shape: there is no `between` centring any more', () => {
    for (const tier of playbackBarTiers(true)) {
      expect('centring' in tier).toBe(false)
      expect('expandRecord' in tier).toBe(false)
    }
  })

  it('a phone wraps where the one row does not fit, at every state', () => {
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
  it('centred → wrap (sides, gaps, step) → wrap → compressed gaps → one capture button → overflow → shed transport', () => {
    const wrapLadder = playbackBarTiers(true)
    expect(wrapLadder.map((t) => t.wrap)).toEqual([
      false, true, true, true, true, true, true, false, false, false, false, false,
    ])
    const fixed = playbackBarTiers(false)
    // Never a wrap where the host cannot grow.
    expect(fixed.some((t) => t.wrap)).toBe(false)
    expect(fixed.map((t) => [t.reserveSlots, t.gaps, t.capture, t.secondary, t.allowStep, t.allowJog])).toEqual([
      [true, 'normal', 'block', 'inline', true, true],
      [false, 'tight', 'block', 'inline', true, true],
      [false, 'tight', 'menu', 'inline', true, true],
      [false, 'tight', 'menu', 'overflow', true, true],
      [false, 'tight', 'menu', 'overflow', false, true],
      [false, 'tight', 'menu', 'overflow', false, false],
    ])
  })

  it('the capture block is priced as a constant: three 36pt segments, discard + accept the same', () => {
    expect(CAPTURE_SEGMENT * CAPTURE_SEGMENTS).toBe(CAPTURE_BLOCK_UNITS)
    expect(CAPTURE_BLOCK_UNITS).toBe(108)
  })

  it('the block gives way to ONE capture button before any transport control goes', () => {
    const ladder = playbackBarTiers(false)
    const menu = ladder.findIndex((t) => t.capture === 'menu')
    expect(menu).toBeGreaterThan(0)
    for (const tier of ladder.slice(0, menu)) expect(tier.capture).toBe('block')
    expect(ladder[menu]).toMatchObject({ allowJog: true, allowStep: true, secondary: 'inline' })
    // The menu rung never costs more than the block rung it replaces.
    const host = fixedFull(300, 'small')
    expect(estimateWidestBar(ladder[menu], 300, host)).toBeLessThanOrEqual(estimateWidestBar(ladder[menu - 1], 300, host))
  })

  it('a fixed-height host moves record + speed into the overflow before shedding any transport', () => {
    // 260pt at medium density: too narrow for one inline row.
    const fit = playbackBarFit(260, fixedFull(260, 'medium'))
    expect(fit.wrap).toBe(false)
    expect(fit.secondary).toBe('overflow')
    expect(fit.capture).toBe('menu')
  })

  it('the overlay at its narrowest panel keeps the jog and the step (it has no record control)', () => {
    const fit = playbackBarFit(222, overlay(222))
    expect(fit).toMatchObject({ wrap: false, allowJog: true, allowStep: true })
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
        const host: PlaybackBarHost = { ...theater(w, density), measured: { rate: 95 } }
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
   * The row is priced on the BAR: equal-weight sides, each as wide as the
   * wider one (the leading Go-live + speed, or the 108pt capture block), so
   * the play button is the bar's centre in every state.
   */
  it('prices the full single row as 16 + 8 + transport + twice the wider side', () => {
    const host = theater(REFERENCE_WIDTH, 'small')
    const priced = estimateWidestBar(FULL, REFERENCE_WIDTH, host)
    expect(priced).toBe(488)
    // The capture block (108) is not what sets the width: Go-live + the speed chip is wider.
    const menu = playbackBarTiers(false).find((t) => t.capture === 'menu')!
    expect(estimateWidestBar({ ...FULL, capture: 'menu' }, REFERENCE_WIDTH, host)).toBeLessThanOrEqual(priced)
    expect(menu.capture).toBe('menu')
  })

  it('scales with the DENSITY, token by token, rounded the way the tokens round', () => {
    const small = estimateWidestBar(FULL, REFERENCE_WIDTH, theater(REFERENCE_WIDTH, 'small'))
    const medium = estimateWidestBar(FULL, REFERENCE_WIDTH, theater(REFERENCE_WIDTH, 'medium'))
    expect(medium).toBe(588)
    expect(medium).toBeGreaterThan(small)
  })

  it('a measured chip that is WIDER than the estimate replaces it; a smaller or failed one does not', () => {
    const base = theater(REFERENCE_WIDTH, 'medium')
    const wide: PlaybackBarHost = { ...base, measured: { rate: 150 } }
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH, wide)).toBeGreaterThan(588)
    const small: PlaybackBarHost = { ...base, measured: { rate: 59 } }
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH, small)).toBe(588)
    for (const bad of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
      const failed: PlaybackBarHost = { ...base, measured: { rate: bad } }
      expect(estimateWidestBar(FULL, REFERENCE_WIDTH, failed), String(bad)).toBe(588)
    }
  })

  it('an unknown host is priced at the width-only scale with every control', () => {
    expect(estimateWidestBar(FULL, REFERENCE_WIDTH)).toBe(488)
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
  })

  it('the wrap rungs with the sides sit ABOVE the plain wrap rungs, and one-row tiers carry none', () => {
    const ladder = playbackBarTiers(true)
    const firstWrap = ladder.findIndex((t) => t.wrap)
    expect(ladder[firstWrap]).toMatchObject({ sides: true, gaps: 'normal', allowStep: true })
    // Row 1 is shed in order BEFORE it gives the sides up: tight gaps, then no frame-step pair (±10 s stays).
    expect(ladder[firstWrap + 1]).toMatchObject({ sides: true, gaps: 'tight', allowStep: true })
    expect(ladder[firstWrap + 2]).toMatchObject({ sides: true, gaps: 'tight', allowStep: false, allowJog: true })
    expect(ladder[firstWrap + 3]).toMatchObject({ sides: false, allowStep: true })
    for (const tier of ladder.filter((t) => !t.wrap)) expect(tier.sides).toBe(false)
  })

  it('prices the side slots twice (the play button stays centred)', () => {
    const host = withRowOne(theater(phone, 'small'))
    const wrapped = playbackBarTiers(true).filter((t) => t.wrap)
    const sidesOnly = wrapped.find((t) => t.sides)!
    const today = wrapped.find((t) => !t.sides)!
    expect(estimateWidestBar(sidesOnly, phone, host)).toBeGreaterThan(estimateWidestBar(today, phone, host))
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
        if (fit.wrap && fit.sides) {
          expect(estimateWidestBar(fit, width, host), `${density} ${width}`).toBeLessThanOrEqual(width)
        }
      }
    }
  })

  it('a 390pt phone at small density carries the sides with the step pair (tight gaps); 420pt has the full gaps', () => {
    expect(playbackBarFit(phone, withRowOne(theater(phone, 'small')))).toMatchObject({
      wrap: true,
      sides: true,
      gaps: 'tight',
      allowStep: true,
      reserveSlots: true,
      capture: 'block',
    })
    expect(playbackBarFit(420, withRowOne(theater(420, 'small')))).toMatchObject({
      wrap: true,
      sides: true,
      gaps: 'normal',
      allowStep: true,
    })
  })

  it('390pt MEDIUM keeps the quality chip on row 1 and the ±10 s jog; the step pair gives way first', () => {
    for (const measured of [undefined, { rate: 60, quality: 60 }]) {
      const host = { ...withRowOne(theater(phone, 'medium')), measured }
      const fit = playbackBarFit(phone, host)
      expect(fit).toMatchObject({ wrap: true, sides: true, allowJog: true, capture: 'block' })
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

  it('row 1 pays the two gaps of its three rendered children', () => {
    const host = { ...withRowOne(theater(phone, 'medium')), measured: { rate: 50, quality: 100 } }
    const bare = { ...host, quality: false }
    const tier = playbackBarTiers(true).find((t) => t.sides && t.gaps === 'tight')!
    const gap = scaleDimension(playbackBarGapSet('tight').gap, host.scale)
    const added = estimateWidestBar(tier, phone, host) - estimateWidestBar(tier, phone, bare)
    // Both slots held at the chip's width, plus two gaps.
    expect(added).toBe(2 * 100 + 2 * gap)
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
    // The overflow rung keeps the selector in the menu; only the armed pair may draw it.
    const overflow = playbackBarTiers(false).find((t) => t.secondary === 'overflow')!
    expect(estimateWidestBar(overflow, 300, withQuality(host))).toBeGreaterThanOrEqual(
      estimateWidestBar(overflow, 300, host),
    )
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

describe('a non-wrap host with the quality chip prices the armed pair AND the menu button that holds the selector (planning#1216)', () => {
  const host = (width: number, density: ToolbarDensity): PlaybackBarHost => ({
    ...fixedFull(width, density),
    quality: true,
  })

  it('the armed pair is priced WITH the overflow button that holds the selector, and the fit holds at 320, 360 and 390', () => {
    for (const width of [320, 360, 390]) {
      const h = host(width, 'small')
      const fit = playbackBarFit(width, h)
      expect(fit.secondary, String(width)).toBe('overflow')
      expect(estimateWidestBar(fit, width, h), String(width)).toBeLessThanOrEqual(width)
      // The jog gives way before the selector does: that is the price of keeping it reachable armed.
      expect(fit.allowJog, String(width)).toBe(false)
    }
  })

  it('every width from the drawer up picks a rung that fits (or the floor), medium and large too', () => {
    for (const density of DENSITIES) {
      for (const width of [240, 320, 360, 390]) {
        const h = host(width, density)
        const fit = playbackBarFit(width, h)
        if (fit === NARROWEST_TIER) continue
        expect(estimateWidestBar(fit, width, h), `${density} ${width}`).toBeLessThanOrEqual(width)
      }
    }
  })
})

describe('the jog on a non-wrap host, small density, no selector (planning#1216)', () => {
  it('is kept from 320pt up while the frame-step pair goes first (first-paint estimates)', () => {
    for (const width of [320, 360, 390]) {
      const fit = playbackBarFit(width, fixedFull(width, 'small'))
      expect(fit.allowJog, String(width)).toBe(true)
      expect(fit.allowStep, String(width)).toBe(false)
    }
  })

  it('a measured speed chip wider than the estimate moves the edge up: the fit still holds', () => {
    for (const width of [320, 360, 390]) {
      const host: PlaybackBarHost = { ...fixedFull(width, 'small'), measured: { rate: 120 } }
      const fit = playbackBarFit(width, host)
      if (fit !== NARROWEST_TIER) expect(estimateWidestBar(fit, width, host), String(width)).toBeLessThanOrEqual(width)
    }
  })
})
