import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Camera } from '../../lib/icons.js'
import { paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, THEME, TYPOGRAPHY, withAlpha, type ColorTokens } from '../../theme/tokens.js'
import { isRoundFamily, type WidgetFamily, type WidgetPlace } from './create-flow.js'
import { previewShows, previewText, type PreviewContent } from './preview-content.js'
import { GAUGE_FACE, ICON_SIZE, INK_LEVEL, SPACE_SIZE, TEXT_SIZE, zoneLevel, type PreviewSize, type PreviewSpace } from './preview-metrics.js'
import { FULL_SWEEP, PreviewRing, PreviewSpark, PreviewStrip } from './preview-shapes.js'
import type { TreeNode } from './widget-variant-trees.js'

/** How the system paints the widget: its own colours, or one hue in steps of opacity (a tinted or night face). */
export type PreviewLook = 'colour' | 'oneHue'

export interface WidgetFamilyPreviewProps {
  readonly place: WidgetPlace
  readonly family: WidgetFamily
  readonly content: PreviewContent
  readonly look?: PreviewLook
  readonly testID?: string
}

/** The points a format gets on the device; the inline line is as wide as its text. */
const FAMILY_SIZE: Readonly<Record<WidgetPlace, Partial<Record<WidgetFamily, { readonly width: number; readonly height: number }>>>> = {
  home: { small: { width: 155, height: 155 }, medium: { width: 329, height: 155 } },
  lock: { accessoryCircular: { width: 76, height: 76 }, accessoryRectangular: { width: 172, height: 76 } },
  watch: {
    accessoryCircular: { width: 50, height: 50 },
    accessoryCorner: { width: 50, height: 50 },
    accessoryRectangular: { width: 178, height: 56 },
  },
}

/** The size a preview is drawn at, before any scaling; `undefined` for the inline line. */
export function previewSize(place: WidgetPlace, family: WidgetFamily): { readonly width: number; readonly height: number } | undefined {
  return FAMILY_SIZE[place][family]
}

/** The roles of the zones the renderer paints: two cuts are info / success / danger, one cut is success / danger. */
function zoneRoles(count: number): readonly PaletteRoleId[] {
  return count >= 2 ? ['info', 'success', 'danger'] : ['success', 'danger']
}

interface Paint {
  readonly text: string
  readonly muted: string
  readonly accent: string
  readonly track: string
  readonly surface: string
  readonly zones: readonly string[]
  readonly oneHue: boolean
}

function paintOf(colors: ColorTokens, content: PreviewContent, place: WidgetPlace, look: PreviewLook): Paint {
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

interface NodeProps {
  readonly node: TreeNode
  readonly content: PreviewContent
  readonly paint: Paint
  /** The room inside the family, for what fills it: a chart's width, a round face's ring. */
  readonly room: { readonly width: number; readonly height: number }
  readonly round: boolean
  /** Inside a ring: what it holds stands in the middle of it. */
  readonly centred?: boolean
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const isSize = (value: unknown): value is PreviewSize => typeof value === 'string' && value in TEXT_SIZE
const isSpace = (value: unknown): value is PreviewSpace => typeof value === 'string' && value in SPACE_SIZE
const isNode = (value: unknown): value is TreeNode => typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'string'
const childrenOf = (node: TreeNode): readonly TreeNode[] => (Array.isArray(node.children) ? node.children.filter(isNode) : [])
const sizeOf = (node: TreeNode): PreviewSize => (isSize(node.size) ? node.size : 'm')
const spaceOf = (value: unknown): number => (isSpace(value) ? SPACE_SIZE[value] : 0)

function inkOf(node: TreeNode, paint: Paint): string {
  return node.ink === 'muted' ? paint.muted : node.ink === 'accent' || typeof node.inkBind === 'string' ? paint.accent : paint.text
}

function TextNode({ node, content, paint }: NodeProps): React.JSX.Element | null {
  const bind = str(node.bind)
  const shown = typeof node.text === 'string' ? node.text : previewText(content, node.kind === 'value' ? `${bind}.text` : bind)
  if (shown === '') return null
  return (
    <Text
      numberOfLines={typeof node.lines === 'number' ? node.lines : 1}
      adjustsFontSizeToFit={node.shrink === true || node.kind === 'value'}
      minimumFontScale={0.5}
      style={[styles.text, node.weight === 'semibold' && styles.strong, { color: inkOf(node, paint), fontSize: TEXT_SIZE[sizeOf(node)] }]}
    >
      {shown}
    </Text>
  )
}

function IconNode({ node, content, paint }: NodeProps): React.JSX.Element {
  const key = typeof node.key === 'string' ? node.key : node.bind === 'design.icon' ? content.iconKey : 'arrow-up-down'
  return <CatalogIcon iconKey={key} size={ICON_SIZE[sizeOf(node)]} color={inkOf(node, paint)} />
}

/** The ring that is the whole of a round face, with the range ends at the foot of the open arc (`GaugeFace`). */
function RingFace({ node, content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const stroke = side * GAUGE_FACE.line
  const full = node.style === 'full'
  const label = (text: string | null): React.JSX.Element => (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.faceLabel, { color: paint.muted, fontSize: side * GAUGE_FACE.label, lineHeight: side * GAUGE_FACE.label * 1.2 }]}>
      {text ?? ''}
    </Text>
  )
  return (
    <PreviewRing size={side} stroke={stroke} fraction={content.fraction} track={paint.track} fill={paint.accent} {...ringLook(node, content, paint)}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={[styles.faceNumber, { color: paint.text, fontSize: side * GAUGE_FACE.number, width: side - stroke * 3 }]}>
        {previewText(content, 'main.number')}
      </Text>
      {full ? null : (
        <View style={[styles.faceLabels, { width: side * GAUGE_FACE.labels, gap: side * 0.04 }]} testID="widget-preview-ends">
          {label(content.low)}
          {label(content.high)}
        </View>
      )}
    </PreviewRing>
  )
}

type RingLook = Pick<React.ComponentProps<typeof PreviewRing>, 'scale' | 'sweep' | 'marker'>

function ringLook(node: TreeNode, content: PreviewContent, paint: Paint): RingLook {
  return {
    ...(content.scale !== undefined && !paint.oneHue ? { scale: content.scale } : {}),
    ...(node.style === 'full' ? { sweep: FULL_SWEEP } : {}),
    ...(node.marker === true && node.style !== 'full' ? { marker: paint.text } : {}),
  }
}

function GaugeNode(props: NodeProps): React.JSX.Element {
  const { node, content, paint, room, round } = props
  if (node.style === 'bar' || node.style === 'zones') {
    return (
      <View style={styles.strip}>
        <PreviewStrip
          fraction={content.fraction}
          thresholds={node.style === 'zones' ? content.thresholds : []}
          track={paint.track}
          fill={paint.accent}
          knob={paint.text}
          knobRing={paint.surface}
          zoneColors={paint.zones}
          {...(content.scale !== undefined && !paint.oneHue ? { scale: content.scale } : {})}
        />
      </View>
    )
  }
  if (round) return <RingFace {...props} />
  const size = Math.min(ICON_SIZE[sizeOf(node)] * 2, room.height)
  return (
    <PreviewRing size={size} stroke={Math.max(size * 0.1, 3)} fraction={content.fraction} track={paint.track} fill={paint.accent} {...ringLook(node, content, paint)}>
      {isNode(node.center) ? <PreviewNode {...props} centred node={node.center} /> : null}
    </PreviewRing>
  )
}

function Snapshot({ content }: Pick<NodeProps, 'content'>): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View style={styles.snapshot} testID="widget-preview-snapshot">
      <View style={[styles.snapshotPicture, { backgroundColor: colors.mediaBlack }]}>
        <Camera size={28} color={colors.onPicture} />
      </View>
      <View style={[styles.snapshotCaption, { backgroundColor: colors.scrim }]}>
        <Text numberOfLines={1} style={[styles.caption, { color: colors.onPicture }]}>{content.title}</Text>
        <Text style={[styles.time, { color: colors.onPicture }]}>{t('v2.widgets.preview.snapshotTime')}</Text>
      </View>
    </View>
  )
}

const CHART_STYLES = ['area', 'extremes', 'bars'] as const

/** One node of a design's tree and what is under it. */
function PreviewNode(props: NodeProps): React.JSX.Element | null {
  const { node, content, paint, room, round, centred = false } = props
  if (!previewShows(content, node.showIf)) return null
  const pad = spaceOf(node.pad)
  const box = { padding: pad, gap: spaceOf(node.space) }
  const inner = { ...props, centred: false, room: { width: room.width - pad * 2, height: room.height - pad * 2 } }
  const nested = childrenOf(node).map((child, index) => <PreviewNode key={index} {...inner} node={child} />)
  switch (node.kind) {
    case 'column': {
      // A chart, a bar or a spacer inside takes the whole width; a column beside something hugs what it holds.
      return <View style={[styles.column, node.align === 'center' && styles.centred, (round || centred) && styles.middled, box]}>{nested}</View>
    }
    case 'row':
      return <View style={[styles.row, node.align === 'center' && styles.rowCentred, box]}>{nested}</View>
    case 'grid':
      return (
        <View style={[styles.grid, { padding: pad, rowGap: box.gap }]}>
          {nested.map((cell, index) => <View key={index} style={styles.cell}>{cell}</View>)}
        </View>
      )
    case 'spacer':
      return <View style={styles.spacer} />
    case 'text':
    case 'value':
      return <TextNode {...props} />
    case 'icon':
      return <IconNode {...props} />
    case 'gauge':
      return <GaugeNode {...props} />
    case 'sparkline':
      return <PreviewSpark width={room.width} height={ICON_SIZE[sizeOf(node)]} style={CHART_STYLES.find((style) => style === node.style) ?? 'line'} color={paint.accent} />
    case 'image':
      return <Snapshot content={content} />
    default:
      return null
  }
}

/**
 * WidgetFamilyPreview — one format of a design as the device draws it: the design's own tree, read the way
 * `WidgetDesignView.swift` reads it, at the size the device gives the format. The Watch and the lock screen are always
 * dark; the lock screen always paints in one hue.
 */
export function WidgetFamilyPreview({ place, family, content, look = 'colour', testID }: WidgetFamilyPreviewProps): React.JSX.Element {
  const theme = useTheme()
  const { t } = useTranslation()
  const shownLook = place === 'lock' ? 'oneHue' : look
  const colors = place === 'home' && shownLook === 'colour' ? theme.colors : THEME.dark
  const paint = paintOf(colors, content, place, shownLook)
  const round = isRoundFamily(family)
  const size = previewSize(place, family)
  const tree = content.trees[family]
  const surface = place === 'home' ? [styles.home, { backgroundColor: colors.surface, borderColor: colors.border }] : round ? { borderRadius: RADIUS.pill, backgroundColor: colors.neutralFill } : null
  return (
    <View
      testID={testID}
      accessibilityLabel={t(`v2.widgets.family.${family}`)}
      style={[styles.base, size, (round || family === 'accessoryInline') && styles.middle, surface]}
    >
      {tree === undefined ? null : <PreviewNode node={tree} content={content} paint={paint} round={round} room={size ?? { width: 0, height: 0 }} />}
    </View>
  )
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', justifyContent: 'center' },
  middle: { alignItems: 'center' },
  home: { borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'flex-start' },
  column: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  centred: { alignItems: 'center' },
  middled: { justifyContent: 'center' },
  row: { flexDirection: 'row', minWidth: 0 },
  rowCentred: { alignItems: 'center' },
  spacer: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '50%' },
  strip: { flexGrow: 1 },
  text: { flexShrink: 1, fontWeight: TYPOGRAPHY.weight.regular },
  strong: { fontWeight: TYPOGRAPHY.weight.bold },
  faceNumber: { textAlign: 'center', fontWeight: TYPOGRAPHY.weight.bold },
  faceLabels: { position: 'absolute', bottom: 0, flexDirection: 'row' },
  faceLabel: { flex: 1, textAlign: 'center', fontWeight: TYPOGRAPHY.weight.medium },
  snapshot: { flex: 1, alignSelf: 'stretch' },
  snapshotPicture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  snapshotCaption: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: SPACING.md },
  caption: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  time: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
})
