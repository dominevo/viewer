import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Camera } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, THEME, TYPOGRAPHY } from '../../theme/tokens.js'
import { isRoundFamily, type WidgetFamily, type WidgetPlace } from './create-flow.js'
import { CORNER_RADIUS, CORNER_SIDE, CornerPreview } from './preview-corner.js'
import { previewShows, previewText, type PreviewContent } from './preview-content.js'
import { FaceRows, FaceValue, RingFace, RingRow, TrendMark, isFaceRows, isFaceValue, isRingRow, isTrendMark, homeTree, ringLook, wideTree } from './preview-faces.js'
import { BAR_HEIGHT, HOME_MARGIN, ICON_SIZE, TEXT_SIZE } from './preview-metrics.js'
import { childrenOf, inkOf, isNode, paintOf, sizeOf, spaceOf, str, type NodeProps, type PreviewLook } from './preview-paint.js'
import { PreviewRing, PreviewSpark, PreviewStrip } from './preview-shapes.js'
import type { TreeNode } from './widget-variant-trees.js'

export interface WidgetFamilyPreviewProps {
  readonly place: WidgetPlace
  readonly family: WidgetFamily
  readonly content: PreviewContent
  readonly look?: PreviewLook
  readonly testID?: string
}

/** The points a format gets on the device; the inline line is as wide as its text. The large square is the system widgets' (`system-widget.ts`). */
const FAMILY_SIZE: Readonly<Record<WidgetPlace, Partial<Record<WidgetFamily | 'large', { readonly width: number; readonly height: number }>>>> = {
  home: { small: { width: 155, height: 155 }, medium: { width: 329, height: 155 }, large: { width: 329, height: 345 } },
  lock: { accessoryCircular: { width: 76, height: 76 }, accessoryRectangular: { width: 172, height: 76 } },
  watch: {
    accessoryCircular: { width: 50, height: 50 },
    accessoryCorner: { width: CORNER_SIDE, height: CORNER_SIDE },
    accessoryRectangular: { width: 178, height: 56 },
  },
}

/** The size a preview is drawn at, before any scaling; `undefined` for the inline line. */
export function previewSize(place: WidgetPlace, family: WidgetFamily | 'large'): { readonly width: number; readonly height: number } | undefined {
  return FAMILY_SIZE[place][family]
}

function TextNode({ node, content, paint }: NodeProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const bind = str(node.bind)
  const shown = typeof node.text === 'string' ? node.text : bind === 'main.todayMissing' ? t('native.widget.todayMissing') : previewText(content, node.kind === 'value' ? `${bind}.text` : bind)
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

function GaugeNode(props: NodeProps): React.JSX.Element {
  const { node, content, paint, room, round } = props
  const { colors } = useTheme()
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
    <PreviewRing size={size} stroke={Math.max(size * 0.1, 3)} fraction={content.fraction} track={paint.track} fill={paint.accent} {...ringLook(node, content, paint, colors)}>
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

function ChartNode({ node, paint, room }: NodeProps): React.JSX.Element {
  const { t } = useTranslation()
  const style = CHART_STYLES.find((candidate) => candidate === node.style) ?? 'line'
  const marks = { low: { color: paint.lowest, text: t('v2.widgets.preview.lowest') }, high: { color: paint.highest, text: t('v2.widgets.preview.highest') } }
  return <PreviewSpark width={room.width} height={ICON_SIZE[sizeOf(node)]} style={style} color={paint.accent} marks={marks} />
}

/** One node of a design's tree and what is under it. */
function PreviewNode(props: NodeProps): React.JSX.Element | null {
  const { node, content, paint, room, round, centred = false } = props
  if (!previewShows(content, node.showIf)) return null
  const pad = spaceOf(node.pad)
  const box = { padding: pad, gap: spaceOf(node.space) }
  const children = childrenOf(node)
  // A ring in a column has the height the other rows leave it.
  const taken = node.kind === 'column' && children.some(isDial) ? children.reduce((sum, child) => sum + heightOf(child, content), box.gap * (children.length - 1)) : 0
  const inner = { ...props, centred: false, wide: false, room: { width: room.width - pad * 2, height: room.height - pad * 2 - taken } }
  if (round && isFaceRows(node)) return <FaceRows {...props} />
  if (round && isFaceValue(node)) return <FaceValue {...props} />
  if (props.wide === true && isRingRow(node, content)) return <RingRow {...props} />
  if (props.marksTrend === true && isTrendMark(node)) return <TrendMark {...props} />
  const nested = children.map((child, index) => <PreviewNode key={index} {...inner} node={child} />)
  switch (node.kind) {
    case 'column': {
      // A chart, a bar or a spacer inside takes the whole width; a column beside something hugs what it holds.
      return <View style={[styles.column, node.align === 'center' && styles.centred, (round || centred || props.wide === true) && styles.middled, children.some(isSpacer) && styles.tall, box]}>{nested}</View>
    }
    case 'row':
      return <View style={[styles.row, node.align === 'center' && styles.rowCentred, children.some((child) => childrenOf(child).some(isSpacer)) && styles.filling, box]}>{nested}</View>
    case 'grid':
      return (
        <View style={[styles.grid, { padding: pad, rowGap: box.gap }]}>
          {nested.map((cell, index) => <View key={index} style={[styles.cell, children[index]?.grow !== true && styles.centred]}>{cell}</View>)}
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
      return <ChartNode {...props} />
    case 'image':
      return <Snapshot content={content} />
    default:
      return null
  }
}

/** What a screen reader says of a preview: its name and its values, always with their unit, drawn or not. */
function spokenOf(content: PreviewContent): readonly string[] {
  return [content.title, ...(content.type === 'camera' ? [] : [...content.values.keys()].map((key) => [previewText(content, `${key}.label`), previewText(content, `${key}.text`)].filter((word) => word !== '').join(' ')))]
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
  const stored = content.trees[family]
  const tree = stored === undefined ? undefined : family === 'accessoryRectangular' ? wideTree(stored, content, room.width) : place === 'home' ? homeTree(stored) : stored
  const corner = family === 'accessoryCorner'
  const surface = corner ? { borderTopLeftRadius: CORNER_RADIUS, backgroundColor: colors.neutralFill } : place === 'home' ? [styles.home, { backgroundColor: colors.surface, borderColor: colors.border }] : round ? { borderRadius: RADIUS.pill, backgroundColor: colors.neutralFill } : null
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={[t(`v2.widgets.family.${family}`), ...spokenOf(content)].join(', ')}
      style={[styles.base, size, (round || family === 'accessoryInline') && styles.middle, surface]}
    >
      {tree === undefined ? null : corner ? <CornerPreview content={content} paint={paint} /> : <PreviewNode node={tree} content={content} paint={paint} round={round} wide={family === 'accessoryRectangular'} marksTrend={family === 'accessoryRectangular'} room={room} />}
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
  snapshot: { flex: 1, alignSelf: 'stretch' },
  snapshotPicture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  snapshotCaption: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: SPACING.md },
  caption: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  time: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
})
