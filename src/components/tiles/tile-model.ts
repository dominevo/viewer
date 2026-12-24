/** Pure rules of the device tile: how a tone and a fill become paint, and the caps a tile keeps. */
import type { ColorTokens } from '../../theme/tokens.js'
import type { TileFill, TilePill, TileTone } from './tile-types.js'

/** A tile draws at most this many pills; the rest are dropped, not wrapped. */
export const TILE_MAX_PILLS = 2

/** Text props of every one-line tile label: it ends in an ellipsis, never wraps. */
export const TILE_TRUNCATE = { numberOfLines: 1, ellipsizeMode: 'tail' } as const

/** Glyph geometry as fractions of the glyph size. */
export const GLYPH_ICON_FRACTION = 0.56
export const GLYPH_BADGE_FRACTION = 0.52
export const GLYPH_BORDER_WIDTH = 1.5
/** Icon stroke: heavier on a solid fill, lighter inside a ring. */
export const GLYPH_STROKE_SOLID = 2.4
export const GLYPH_STROKE_RING = 1.8
/** The badge: ring in the page colour around it, its own icon's size and stroke, and its overhang past the glyph. */
export const GLYPH_BADGE_RING = 1.5
export const GLYPH_BADGE_ICON_FRACTION = 0.62
export const GLYPH_BADGE_STROKE = 2.6
export const GLYPH_BADGE_OFFSET_FRACTION = -0.18
/** A pressed small tile dims to this. */
export const TILE_PRESSED_OPACITY = 0.85

export type TileColors = Pick<
  ColorTokens,
  | 'foregroundMuted' | 'foregroundSubtle' | 'success' | 'warning' | 'danger' | 'info' | 'primary' | 'heat'
  | 'successFill' | 'successOn' | 'warningFill' | 'warningOn' | 'dangerFill' | 'dangerOn'
  | 'infoFill' | 'infoOn' | 'primaryToneFill' | 'primaryToneOn' | 'neutralFill' | 'neutralOn'
  | 'heatFill' | 'heatOn'
>

export interface GlyphPaint {
  readonly background: string
  readonly iconColor: string
  /** 0 for a solid glyph. */
  readonly borderWidth: number
  readonly borderColor: string
  readonly borderStyle: 'solid' | 'dashed'
}

interface TonePalette {
  readonly fill: string
  readonly on: string
  readonly ink: string
}

function tonePalette(colors: TileColors, tone: TileTone): TonePalette {
  switch (tone) {
    case 'success': return { fill: colors.successFill, on: colors.successOn, ink: colors.success }
    case 'warning': return { fill: colors.warningFill, on: colors.warningOn, ink: colors.warning }
    case 'danger': return { fill: colors.dangerFill, on: colors.dangerOn, ink: colors.danger }
    case 'info': return { fill: colors.infoFill, on: colors.infoOn, ink: colors.info }
    case 'primary': return { fill: colors.primaryToneFill, on: colors.primaryToneOn, ink: colors.primary }
    case 'heat': return { fill: colors.heatFill, on: colors.heatOn, ink: colors.heat }
    case 'muted': return { fill: colors.neutralFill, on: colors.neutralOn, ink: colors.foregroundMuted }
  }
}

/**
 * solid: the tone's opaque fill with its own ink on it. outline: the tone as a ring and an icon, no fill.
 * dashed (a state nobody knows): a dashed neutral ring whatever the tone, so it never reads as a status.
 */
export function resolveGlyphPaint(colors: TileColors, tone: TileTone, fill: TileFill): GlyphPaint {
  const p = tonePalette(colors, tone)
  switch (fill) {
    case 'solid':
      return { background: p.fill, iconColor: p.on, borderWidth: 0, borderColor: p.fill, borderStyle: 'solid' }
    case 'outline':
      return { background: 'transparent', iconColor: p.ink, borderWidth: GLYPH_BORDER_WIDTH, borderColor: tone === 'muted' ? colors.foregroundSubtle : p.ink, borderStyle: 'solid' }
    case 'dashed':
      return { background: 'transparent', iconColor: colors.foregroundSubtle, borderWidth: GLYPH_BORDER_WIDTH, borderColor: colors.foregroundSubtle, borderStyle: 'dashed' }
  }
}

export function capPills(pills: readonly TilePill[] | undefined): readonly TilePill[] {
  return (pills ?? []).slice(0, TILE_MAX_PILLS)
}

/** One line a tile speaks: the action's label when it has one, else the state text. */
export function tileStatusLine(subtitle: string, actionLabel: string | undefined): string {
  return actionLabel !== undefined && actionLabel.length > 0 ? actionLabel : subtitle
}

/** What a screen reader hears for a tile: the title, then each non-empty part (state, action), comma-separated. */
export function tileAccessibilityLabel(title: string, ...parts: readonly (string | undefined)[]): string {
  return [title, ...parts.filter((p): p is string => p !== undefined && p.length > 0)].join(', ')
}
