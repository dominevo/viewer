/** What every node of the designer's preview is drawn with (planning#1617): its paints, the room it has, how its tree is read. Pure. */
import { paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import { withAlpha, type ColorTokens } from '../../theme/tokens.js'
import type { WidgetPlace } from './create-flow.js'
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
    oneHue: true,
  }
}

/** One part of a wholly coloured gauge: `from`...`to` of the range (0...1) in its colour. */
export interface Band {
  readonly from: number
  readonly to: number
  readonly color: string
}

/** The coloured bands of a zones gauge (`WidgetGauge.zones`); empty when it has none or one cannot be placed. */
export function bandsOf(content: PreviewContent, paint: Paint): readonly Band[] {
  if (content.thresholds.length === 0) return []
  const cuts = [0, ...[...content.thresholds].sort((a, b) => a - b), 1]
  return cuts.slice(0, -1).map((from, index) => ({ from, to: cuts[index + 1] ?? 1, color: paint.zones[index] ?? paint.accent }))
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
