/** What every node of the designer's preview is drawn with (planning#1617): its paints, the room it has, how its tree is read. Pure. */
import { paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import { withAlpha, type ColorTokens } from '../../theme/tokens.js'
import type { WidgetPlace } from './create-flow.js'
import { scaleColor } from './gauge-scale.js'
import type { PreviewContent } from './preview-content.js'
import { INK_LEVEL, SPACE_SIZE, TEXT_SIZE, zoneLevel, type PreviewSize, type PreviewSpace } from './preview-metrics.js'
import type { TreeNode } from './widget-variant-trees.js'

/** How the system paints the widget: its own colours, or one hue in steps of opacity (a tinted or night face). */
export type PreviewLook = 'colour' | 'oneHue'

/** The roles of the zones the renderer paints: two cuts are info / success / danger, one cut is success / danger. */
export function zoneRoles(count: number): readonly PaletteRoleId[] {
  return count >= 2 ? ['info', 'success', 'danger'] : ['success', 'danger']
}

export interface Paint {
  readonly text: string
  readonly muted: string
  readonly accent: string
  readonly track: string
  readonly surface: string
  readonly zones: readonly string[]
  /** The dots and the numbers of a chart's extremes. */
  readonly lowest: string
  readonly highest: string
  readonly oneHue: boolean
}

export function paintOf(colors: ColorTokens, content: PreviewContent, place: WidgetPlace, look: PreviewLook): Paint {
  const zones = zoneRoles(content.thresholds.length)
  if (look === 'colour') {
    return {
      text: colors.foreground,
      muted: colors.foregroundMuted,
      accent: paletteRoleColor(colors, content.role),
      track: colors.border,
      surface: colors.surface,
      zones: zones.map((role) => paletteRoleColor(colors, role)),
      lowest: paletteRoleColor(colors, 'info'),
      highest: paletteRoleColor(colors, 'danger'),
      oneHue: false,
    }
  }
  // The lock screen paints in white, a night face in red, a tinted Home Screen in the hue the person chose.
  const hue = place === 'watch' ? colors.danger : place === 'home' ? colors.primary : colors.onPicture
  return {
    text: hue,
    muted: withAlpha(hue, INK_LEVEL.muted),
    accent: hue,
    track: withAlpha(hue, INK_LEVEL.track),
    surface: colors.surface,
    zones: zones.map((_, index) => withAlpha(hue, zoneLevel(index, zones.length))),
    lowest: hue,
    highest: hue,
    oneHue: true,
  }
}

/** One part of a wholly coloured gauge: `from`...`to` of the range (0...1) in its colour. */
export interface Band {
  readonly from: number
  readonly to: number
  readonly color: string
}

/** A gradient along a coloured arc is drawn as this many bands. */
const SHADES = 24

/** The colour of a gauge at a share of its range, `fraction` being where its value is. */
function shadeAt(content: PreviewContent, paint: Paint, colors: ColorTokens, at: number, fraction: number): string {
  if (content.scale === undefined) return paint.accent
  if (content.scale.mode === 'value') return paint.oneHue ? paint.accent : scaleColor(colors, content.scale, fraction)
  return paint.oneHue ? withAlpha(paint.accent, 0.5 + 0.5 * at) : scaleColor(colors, content.scale, at)
}

/** The bands of a gauge coloured all along: its zones (`WidgetGauge.zones`), or its colour or scale; empty for one filled up to the value. */
export function bandsOf(content: PreviewContent, paint: Paint, colors: ColorTokens): readonly Band[] {
  const { fraction } = content
  if (content.coloured && fraction !== null) {
    const count = content.scale?.mode === 'gradient' ? SHADES : 1
    return Array.from({ length: count }, (_, index) => ({ from: index / count, to: (index + 1) / count, color: shadeAt(content, paint, colors, count === 1 ? 0 : index / (count - 1), fraction) }))
  }
  if (content.thresholds.length === 0) return []
  const cuts = [0, ...[...content.thresholds].sort((a, b) => a - b), 1]
  return cuts.slice(0, -1).map((from, index) => ({ from, to: cuts[index + 1] ?? 1, color: paint.zones[index] ?? paint.accent }))
}

/** What the marker and the two ends of a coloured arc are painted with: the arc's own colour where they stand. */
export function arcColors(content: PreviewContent, paint: Paint, colors: ColorTokens): { readonly low: string; readonly high: string; readonly marker: string } | null {
  if (!content.coloured) return null
  const { fraction } = content
  // Like the native side: in one hue, and for a single colour, the ends and the marker are the full ink.
  const own = (at: number): string => (paint.oneHue ? paint.accent : content.scale?.mode === 'gradient' ? scaleColor(colors, content.scale, at) : paint.accent)
  return { low: own(0), high: own(1), marker: content.scale === undefined || paint.oneHue ? paint.accent : scaleColor(colors, content.scale, fraction ?? 0) }
}

export interface NodeProps {
  readonly node: TreeNode
  readonly content: PreviewContent
  readonly paint: Paint
  /** The room inside the family, for what fills it: a chart's width, a round face's ring. */
  readonly room: { readonly width: number; readonly height: number }
  readonly round: boolean
  /** The root of a rectangular face. */
  readonly wide?: boolean
  /** Anywhere in a rectangular face, where the change after a trend's arrow is as large and as bright as the arrow (`trendRow`). */
  readonly marksTrend?: boolean
  /** Inside a ring: what it holds stands in the middle of it. */
  readonly centred?: boolean
}

export const str = (value: unknown): string => (typeof value === 'string' ? value : '')
export const isSize = (value: unknown): value is PreviewSize => typeof value === 'string' && value in TEXT_SIZE
export const isSpace = (value: unknown): value is PreviewSpace => typeof value === 'string' && value in SPACE_SIZE
export const isNode = (value: unknown): value is TreeNode => typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'string'
export const childrenOf = (node: TreeNode): readonly TreeNode[] => (Array.isArray(node.children) ? node.children.filter(isNode) : [])
export const sizeOf = (node: TreeNode): PreviewSize => (isSize(node.size) ? node.size : 'm')
export const spaceOf = (value: unknown): number => (isSpace(value) ? SPACE_SIZE[value] : 0)

export function inkOf(node: TreeNode, paint: Paint): string {
  return node.ink === 'muted' ? paint.muted : node.ink === 'accent' || typeof node.inkBind === 'string' ? paint.accent : paint.text
}
