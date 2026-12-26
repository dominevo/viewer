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
import { BAR_HEIGHT, GAUGE_FACE, HOME_MARGIN, ICON_SIZE, INK_LEVEL, SPACE_SIZE, TEXT_SIZE, ringGapShare, ringLabelPoints, rowLabelShare, zoneLevel, type PreviewSize, type PreviewSpace } from './preview-metrics.js'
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

/** An end written on a round face. One with no answer keeps the place of the other (`place`), so that one does not move. */
function FaceLabel({ text, place = '', color, fontSize }: { readonly text: string; readonly place?: string; readonly color: string; readonly fontSize: number }): React.JSX.Element {
  if (text === '') return <View style={{ width: place.length * fontSize * 0.6 }} />
  return <Text numberOfLines={1} style={[styles.faceLabel, { color, fontSize, lineHeight: fontSize * 1.2 }]}>{text}</Text>
}

/** Whether a tree is the three rows of a round face, which take the whole of it (`WidgetDraw.faceRows`). */
function isFaceRows(node: TreeNode): boolean {
  const binds = childrenOf(node).map((child) => str(child.bind))
  return node.kind === 'column' && binds.length === 3 && binds[0] === 'main.min' && binds[2] === 'main.max'
}

/** The minimum, the value and the maximum as the whole of a round face, sized from the face. */
function FaceRows({ content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const low = content.low ?? ''
  const high = content.high ?? ''
  const fontSize = side * rowLabelShare(low, high)
  const height = fontSize * 1.2
  const outer = (offset: number): { readonly top: number; readonly height: number } => ({ top: side * (0.5 + offset) - height / 2, height })
  return (
    <View style={[styles.faceRows, { width: side, height: side }]} testID="widget-preview-rows">
      <View style={[styles.faceRow, outer(-GAUGE_FACE.rowOffset)]}><FaceLabel text={low} color={paint.muted} fontSize={fontSize} /></View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={[styles.faceNumber, { color: paint.text, fontSize: side * GAUGE_FACE.rowNumber, width: side * 0.9 }]}>
        {previewText(content, 'main.number')}
      </Text>
      <View style={[styles.faceRow, outer(GAUGE_FACE.rowOffset)]}><FaceLabel text={high} color={paint.muted} fontSize={fontSize} /></View>
    </View>
  )
}

/** Whether a tree is a plain value, alone or with its unit, which takes the whole of a round face (`WidgetDraw.faceValue`). */
function isFaceValue(node: TreeNode): boolean {
  const binds = childrenOf(node).map((child) => str(child.bind))
  return node.kind === 'column' && binds[0]?.endsWith('.number') === true && (binds.length === 1 || (binds.length === 2 && binds[1]?.endsWith('.unit') === true))
}

/** A plain value as the whole of a round face, its unit under it. */
function FaceValue({ node, content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const [number, unitNode] = childrenOf(node)
  const unit = unitNode === undefined ? '' : previewText(content, str(unitNode.bind))
  const fontSize = side * rowLabelShare(unit, '')
  const height = fontSize * 1.2
  return (
    <View style={[styles.faceRows, { width: side, height: side }]} testID="widget-preview-value">
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={[styles.faceNumber, { color: paint.text, fontSize: side * GAUGE_FACE.rowNumber, width: side * 0.9, marginTop: unit === '' ? 0 : -side * GAUGE_FACE.valueRise * 2 }]}>
        {previewText(content, str(number?.bind))}
      </Text>
      {unit === '' ? null : <View style={[styles.faceRow, { top: side * (0.5 + GAUGE_FACE.unitDrop) - height / 2, height }]}><FaceLabel text={unit} color={paint.muted} fontSize={fontSize} /></View>}
    </View>
  )
}

/** The ring that is the whole of a round face, with the range ends at the foot of the open arc (`GaugeFace`). */
function RingFace({ node, content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const stroke = side * GAUGE_FACE.line
  const full = node.style === 'full'
  const low = content.low ?? ''
  const high = content.high ?? ''
  const fontSize = ringLabelPoints(low, high, side)
  return (
    <PreviewRing size={side} stroke={stroke} fraction={content.fraction} track={paint.track} fill={paint.accent} {...ringLook(node, content, paint)}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} style={[styles.faceNumber, { color: paint.text, fontSize: side * GAUGE_FACE.number, width: side - stroke * 3 }]}>
        {previewText(content, 'main.number')}
      </Text>
      {full || fontSize === null ? null : (
        <View style={[styles.faceLabels, { gap: side * ringGapShare(low, high), top: side * GAUGE_FACE.labelCenter - fontSize * 0.6, height: fontSize * 1.2 }]} testID="widget-preview-ends">
          <FaceLabel text={low} place={high} color={paint.muted} fontSize={fontSize} />
          <FaceLabel text={high} place={low} color={paint.muted} fontSize={fontSize} />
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

/** A line of text is this much taller than its size. */
const LINE = 1.2

/** The height a node takes by itself; a ring and a spacer take what is left. */
function heightOf(node: TreeNode, content: PreviewContent): number {
  if (!previewShows(content, node.showIf)) return 0
  switch (node.kind) {
    case 'text':
    case 'value':
      return TEXT_SIZE[sizeOf(node)] * LINE
    case 'icon':
      return ICON_SIZE[sizeOf(node)]
    case 'gauge':
      return node.style === 'bar' || node.style === 'zones' ? BAR_HEIGHT * 2 : 0
    case 'row':
      return Math.max(0, ...childrenOf(node).map((child) => heightOf(child, content)))
    default:
      return 0
  }
}

const isSpacer = (node: TreeNode): boolean => node.kind === 'spacer'
const isDial = (node: TreeNode): boolean => node.kind === 'gauge' && node.style !== 'bar' && node.style !== 'zones'

const CHART_STYLES = ['area', 'extremes', 'bars'] as const

/** One node of a design's tree and what is under it. */
function PreviewNode(props: NodeProps): React.JSX.Element | null {
  const { node, content, paint, room, round, centred = false } = props
  if (!previewShows(content, node.showIf)) return null
  const pad = spaceOf(node.pad)
  const box = { padding: pad, gap: spaceOf(node.space) }
  const children = childrenOf(node)
  // A ring in a column has the height the other rows leave it.
  const taken = node.kind === 'column' && children.some(isDial) ? children.reduce((sum, child) => sum + heightOf(child, content), box.gap * (children.length - 1)) : 0
  const inner = { ...props, centred: false, room: { width: room.width - pad * 2, height: room.height - pad * 2 - taken } }
  if (round && isFaceRows(node)) return <FaceRows {...props} />
  if (round && isFaceValue(node)) return <FaceValue {...props} />
  const nested = children.map((child, index) => <PreviewNode key={index} {...inner} node={child} />)
  switch (node.kind) {
    case 'column': {
      // A chart, a bar or a spacer inside takes the whole width; a column beside something hugs what it holds.
      return <View style={[styles.column, node.align === 'center' && styles.centred, (round || centred) && styles.middled, children.some(isSpacer) && styles.tall, box]}>{nested}</View>
    }
    case 'row':
      return <View style={[styles.row, node.align === 'center' && styles.rowCentred, children.some((child) => childrenOf(child).some(isSpacer)) && styles.filling, box]}>{nested}</View>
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
  const margin = place === 'home' ? HOME_MARGIN * 2 : 0
  const room = size === undefined ? { width: 0, height: 0 } : { width: size.width - margin, height: size.height - margin }
  const tree = content.trees[family]
  const surface = place === 'home' ? [styles.home, { backgroundColor: colors.surface, borderColor: colors.border }] : round ? { borderRadius: RADIUS.pill, backgroundColor: colors.neutralFill } : null
  return (
    <View
      testID={testID}
      accessibilityLabel={t(`v2.widgets.family.${family}`)}
      style={[styles.base, size, (round || family === 'accessoryInline') && styles.middle, surface]}
    >
      {tree === undefined ? null : <PreviewNode node={tree} content={content} paint={paint} round={round} room={room} />}
    </View>
  )
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', justifyContent: 'center' },
  middle: { alignItems: 'center' },
  home: { borderRadius: RADIUS.xl, borderWidth: StyleSheet.hairlineWidth, padding: HOME_MARGIN - StyleSheet.hairlineWidth },
  column: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  centred: { alignItems: 'center' },
  filling: { flexGrow: 1 },
  tall: { alignSelf: 'stretch' },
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
  faceLabels: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  faceRows: { alignItems: 'center', justifyContent: 'center' },
  faceRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  faceLabel: { textAlign: 'center', fontWeight: TYPOGRAPHY.weight.medium },
  snapshot: { flex: 1, alignSelf: 'stretch' },
  snapshotPicture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  snapshotCaption: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: SPACING.md },
  caption: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  time: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
})
