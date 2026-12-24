import { describe, expect, it } from 'vitest'
import { THEME } from '../../../theme/tokens.js'
import {
  capPills, resolveGlyphPaint, tileAccessibilityLabel, tileStatusLine, TILE_MAX_PILLS, TILE_TRUNCATE,
} from '../tile-model.js'

const c = THEME.dark

describe('resolveGlyphPaint', () => {
  it('paints a solid glyph with the tone fill and its own ink, no ring', () => {
    expect(resolveGlyphPaint(c, 'success', 'solid')).toMatchObject({ background: c.successFill, iconColor: c.successOn, borderWidth: 0 })
    expect(resolveGlyphPaint(c, 'muted', 'solid')).toMatchObject({ background: c.neutralFill, iconColor: c.neutralOn })
  })
  it('paints heat in its own fill and ink, in both themes', () => {
    for (const colors of [THEME.dark, THEME.light]) {
      expect(resolveGlyphPaint(colors, 'heat', 'solid')).toMatchObject({ background: colors.heatFill, iconColor: colors.heatOn })
      expect(resolveGlyphPaint(colors, 'heat', 'outline')).toMatchObject({ borderColor: colors.heat, iconColor: colors.heat })
    }
  })
  it('paints an outline glyph as a tone ring, no fill; muted rings stay subtle', () => {
    const warn = resolveGlyphPaint(c, 'warning', 'outline')
    expect(warn).toMatchObject({ background: 'transparent', borderColor: c.warning, iconColor: c.warning, borderStyle: 'solid' })
    expect(resolveGlyphPaint(c, 'muted', 'outline')).toMatchObject({ borderColor: c.foregroundSubtle, iconColor: c.foregroundMuted })
  })
  it('paints a dashed glyph neutral whatever the tone, so unknown never reads as a status', () => {
    for (const tone of ['success', 'danger', 'info'] as const) {
      expect(resolveGlyphPaint(c, tone, 'dashed')).toMatchObject({ borderStyle: 'dashed', borderColor: c.foregroundSubtle, iconColor: c.foregroundSubtle })
    }
  })
})

describe('tile caps', () => {
  it('draws at most two pills', () => {
    const pills = [{ icon: 'a', text: '1' }, { icon: 'b', text: '2' }, { icon: 'c', text: '3' }]
    expect(TILE_MAX_PILLS).toBe(2)
    expect(capPills(pills).map((p) => p.text)).toEqual(['1', '2'])
    expect(capPills(undefined)).toEqual([])
  })
  it('truncates labels to one line with a tail ellipsis', () => {
    expect(TILE_TRUNCATE).toEqual({ numberOfLines: 1, ellipsizeMode: 'tail' })
  })
  it('speaks the action label when there is one, else the state', () => {
    expect(tileStatusLine('Locked', 'Unlock')).toBe('Unlock')
    expect(tileStatusLine('Locked', undefined)).toBe('Locked')
    expect(tileStatusLine('Locked', '')).toBe('Locked')
  })
  it('labels a tile for a screen reader', () => {
    expect(tileAccessibilityLabel('Gate', 'Closed')).toBe('Gate, Closed')
    expect(tileAccessibilityLabel('Gate', '')).toBe('Gate')
    expect(tileAccessibilityLabel('Front door', 'Locked', 'Unlock')).toBe('Front door, Locked, Unlock')
    expect(tileAccessibilityLabel('Front door', 'Locked', undefined)).toBe('Front door, Locked')
  })
})
