/**
 * The level action icon generator (planning#1417): the Swift table is the hub's `LEVEL_ACTION_ICONS`, and every glyph it names
 * is in the generated catalog. Each branch runs against a drifted input, never by editing node_modules.
 */
import { LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON } from '@dominevo/types/client'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script
import { PAIR_FILE, PAIR_ICONS, STEPPER_FILE, STEPPER_ICONS, catalogGaps, drift, expectedSource, pairGlyphs, pairSource, readCatalogKeys, stepperSource } from '../generate-level-action-icons.mjs'

const catalog: Set<string> = readCatalogKeys()

describe('the level action icon generator', () => {
  it('is in sync with the committed file and the hub table', () => {
    expect(drift(expectedSource(LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON))).toBeNull()
  })

  it('names every action of the hub table, and the fallback', () => {
    const source: string = expectedSource(LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON)
    for (const [action, glyph] of Object.entries(LEVEL_ACTION_ICONS)) expect(source).toContain(`"${action}": "${glyph}",`)
    expect(source).toContain(`static let fallback = "${LEVEL_FALLBACK_ICON}"`)
  })

  it('the hub re-glyphing, adding or dropping an action is drift', () => {
    const regyphed = { ...LEVEL_ACTION_ICONS, turnOn: 'play' }
    const added = { ...LEVEL_ACTION_ICONS, addedByTheHub: 'power' }
    const { turnOff: _dropped, ...dropped } = LEVEL_ACTION_ICONS
    for (const table of [regyphed, added, dropped]) expect(drift(expectedSource(table, LEVEL_FALLBACK_ICON))).toBe('stale')
  })

  it('the real table has no glyph the catalog lacks', () => {
    expect(catalogGaps(LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON, catalog)).toEqual([])
  })

  it('a glyph missing from the catalog is a gap, the fallback included', () => {
    const [action, glyph] = Object.entries(LEVEL_ACTION_ICONS)[0] as [string, string]
    const without = new Set(catalog)
    without.delete(glyph)
    const gaps: string[] = catalogGaps(LEVEL_ACTION_ICONS, LEVEL_FALLBACK_ICON, without)
    expect(gaps.join('\n')).toContain(`${action}: glyph "${glyph}" is not in CatalogIcons.generated.swift`)
    const noFallback = new Set(catalog)
    noFallback.delete(LEVEL_FALLBACK_ICON)
    expect(catalogGaps({}, LEVEL_FALLBACK_ICON, noFallback)).toHaveLength(1)
  })

  it('the stepper glyphs are the committed file, and in the catalog', () => {
    expect(drift(stepperSource(), STEPPER_FILE)).toBeNull()
    expect(drift(stepperSource({ minus: 'minus', plus: 'plus-circle' }), STEPPER_FILE)).toBe('stale')
    expect(catalogGaps(STEPPER_ICONS, LEVEL_FALLBACK_ICON, catalog)).toEqual([])
  })

  it('the pair glyphs are the committed file, and in the catalog', () => {
    expect(drift(pairSource(), PAIR_FILE)).toBeNull()
    expect(drift(pairSource({ turnOff: 'power' }), PAIR_FILE)).toBe('stale')
    expect(catalogGaps(PAIR_ICONS, LEVEL_FALLBACK_ICON, catalog)).toEqual([])
    const without = new Set(catalog)
    without.delete('power-off')
    expect(catalogGaps(PAIR_ICONS, LEVEL_FALLBACK_ICON, without)).toHaveLength(1)
  })

  // The directions the hub offers together while a state is unknown (its look table): no two of one pair share a glyph.
  it.each([
    [['turnOn', 'turnOff']],
    [['open', 'stop', 'close']],
    [['start', 'dock']],
    [['sound', 'silence']],
    [['lock', 'unlock']],
    [['armAway', 'armHome', 'armNight', 'disarm']],
    [['play', 'pause']],
  ])('the pair %j draws a different glyph per direction', (pair: string[]) => {
    const glyphs: Record<string, string> = pairGlyphs(LEVEL_ACTION_ICONS)
    const drawn = pair.map((action) => glyphs[action])
    expect(drawn.every((glyph) => typeof glyph === 'string')).toBe(true)
    expect(new Set(drawn).size).toBe(pair.length)
    // Without the pair's own glyphs the power pair is one glyph twice: the single toggle button keeps that.
    if (pair[0] === 'turnOn') expect(new Set(pair.map((action) => pairGlyphs(LEVEL_ACTION_ICONS, {})[action])).size).toBe(1)
  })
})
