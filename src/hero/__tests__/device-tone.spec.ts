/**
 * The device tone at the boundary (planning#1422): `heat` is drawn in its own colour, and a tone this build does not
 * know is `primary` on a lit tile and `muted` on any other. The hub's value is a plain string here, so these cases stay
 * valid whether or not the installed hub types already list `heat`.
 */
import type { DeviceTile } from '@dominevo/types/client'
import { describe, expect, it } from 'vitest'

import { resolveGlyphPaint } from '../../components/tiles/tile-model.js'
import { tilePaint } from '../../device-levels/row-paint.js'
import { THEME } from '../../theme/tokens.js'
import { tileOf } from '../../widgets/grid-presets/fixtures/fixture-tiles.js'
import { deviceTone, modelLit, rowTone, tileTone } from '../device-tone.js'
import { parseHeroRowModels } from '../hero-parse.js'
import { rowView, toneColor } from '../hero-view.js'
import { tileTint } from '../tile-quick-action.js'

const HEAT = {
  dark: { ink: '#f06ac0', fill: '#f06ac0', on: '#0c0a09' },
  light: { ink: '#c01a78', fill: '#c01a78', on: '#ffffff' },
} as const

/** WCAG contrast of two `#rrggbb` colours. */
function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const channel = (shift: number): number => {
      const c = ((Number.parseInt(hex.slice(1), 16) >> shift) & 255) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
  }
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** A tile as the wire carries it: `tone` is whatever word the hub sent. */
function wireTile(over: { readonly tone?: string; readonly state?: string; readonly lit?: boolean }): DeviceTile {
  return Object.assign(tileOf(1, 'Living room'), over)
}

function heroRow(tone: string | undefined, state: string, trailingTone?: string): ReturnType<typeof rowView> {
  const [model] = parseHeroRowModels([
    {
      deviceId: 1,
      name: 'Living room',
      type: 'climate',
      state,
      look: { icon: 'thermometer', tone, background: 'plain', animation: 'none' },
      scene: { id: 'climate', mode: null, level: null },
      statusLine: [],
      primary: null,
      timedRun: null,
      trailing: trailingTone === undefined ? null : { id: 'f', icon: 'flame', text: { en: '21', it: '21' }, tone: trailingTone },
    },
  ])
  if (model === null || model === undefined) throw new Error('the fixture is not a row model')
  return rowView(model, 'en')
}

describe('heat', () => {
  for (const mode of ['dark', 'light'] as const) {
    const colors = THEME[mode]
    it(`${mode}: is drawn in its own ink, fill and glyph colour`, () => {
      const tone = deviceTone('heat', true)
      expect(toneColor(tone, colors)).toBe(HEAT[mode].ink)
      expect(tilePaint({ tone, lit: true, offline: false }, colors)).toEqual({ background: HEAT[mode].fill, foreground: HEAT[mode].on })
      expect(tilePaint({ tone, lit: false, offline: false }, colors)).toEqual({ background: colors.surfaceHover, foreground: HEAT[mode].ink })
    })
  }

  it('survives the hero row, its trailing fact and the quick action', () => {
    const view = heroRow('heat', 'on', 'heat')
    expect(view.tone).toBe('heat')
    expect(view.trailing?.tone).toBe('heat')
    expect(tileTint({ online: true, state: 'on', failed: false, activeTone: view.tone, restingTone: view.tone }).tone).toBe('heat')
  })
})

describe('a lit device in the primary tone', () => {
  const LIT = { dark: { background: '#f59e42', foreground: '#0c0a09' }, light: { background: '#e67e22', foreground: '#0c0a09' } } as const
  for (const mode of ['dark', 'light'] as const) {
    const colors = THEME[mode]
    it(`${mode}: is the amber with a dark glyph, on the row and on the tile`, () => {
      expect(tilePaint({ tone: 'primary', lit: true, offline: false }, colors)).toEqual(LIT[mode])
      expect(resolveGlyphPaint(colors, 'primary', 'solid')).toMatchObject({ background: LIT[mode].background, iconColor: LIT[mode].foreground })
    })
    it(`${mode}: every solid device tone carries its glyph at 4.5:1`, () => {
      for (const tone of ['success', 'warning', 'danger', 'primary', 'info', 'heat'] as const) {
        const { background, foreground } = tilePaint({ tone, lit: true, offline: false }, colors)
        expect(contrastRatio(foreground, background), tone).toBeGreaterThanOrEqual(4.5)
      }
    })
  }
})

describe('a tone this build does not know', () => {
  it('is primary when lit and muted when not', () => {
    expect(deviceTone('sparkly', true)).toBe('primary')
    expect(deviceTone('sparkly', false)).toBe('muted')
  })

  it('follows the hub`s own `lit` on a tile, and the state when the hub does not say', () => {
    expect(tileTone(wireTile({ tone: 'sparkly', lit: true, state: 'heat' }))).toBe('primary')
    expect(tileTone(wireTile({ tone: 'sparkly', lit: false, state: 'on' }))).toBe('muted')
    expect(tileTone(wireTile({ tone: 'sparkly', state: 'on' }))).toBe('primary')
    expect(tileTone(wireTile({ tone: 'sparkly', state: 'off' }))).toBe('muted')
  })

  it('follows the state of a hero row, for its trailing fact too', () => {
    for (const state of ['on', 'running', 'alert']) expect(heroRow('sparkly', state).tone, state).toBe('primary')
    for (const state of ['off', 'idle', 'standby', 'offline', 'unknown']) expect(heroRow('sparkly', state).tone, state).toBe('muted')
    expect(heroRow('success', 'on', 'sparkly').trailing?.tone).toBe('primary')
    expect(heroRow('muted', 'off', 'sparkly').trailing?.tone).toBe('muted')
  })
})

describe('a missing tone', () => {
  it('is muted, lit or not', () => {
    for (const raw of [undefined, null, '']) {
      expect(deviceTone(raw, true)).toBe('muted')
      expect(deviceTone(raw, false)).toBe('muted')
    }
  })
})

describe('whether a device model is drawn lit (planning#1639)', () => {
  it('a climate device follows the hub: waiting is not lit, working is', () => {
    expect(modelLit({ type: 'climate', state: 'on', lit: false })).toBe(false)
    expect(modelLit({ type: 'climate', state: 'idle', lit: true })).toBe(true)
  })

  it('a climate device of a hub that does not say, and every other kind, follow the state', () => {
    expect(modelLit({ type: 'climate', state: 'on' })).toBe(true)
    expect(modelLit({ type: 'light', state: 'on', lit: false })).toBe(true)
    expect(modelLit({ type: 'light', state: 'off', lit: true })).toBe(false)
  })
})

describe('every known tone', () => {
  it('reads as itself, lit or not', () => {
    for (const tone of ['success', 'warning', 'danger', 'primary', 'info', 'muted', 'heat']) {
      expect(deviceTone(tone, true)).toBe(tone)
      expect(deviceTone(tone, false)).toBe(tone)
    }
    expect(rowTone('info', 'off')).toBe('info')
  })
})
