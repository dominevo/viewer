/**
 * What a face draws from a stored tree, the way `WidgetFaces.swift` decides it (planning#1617, planning#1628): the parts that
 * depend on the room of the face, taken from the same tree every app reads.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY, type ColorTokens } from '../../theme/tokens.js'
import { NO_READING, previewText, type PreviewContent } from './preview-content.js'
import { FACE_SWEEP, GAUGE_FACE, ICON_SIZE, LEGIBLE_BESIDE_POINTS, LEGIBLE_POINTS, RING_BESIDE, SPACE_SIZE, TEXT_SIZE, ems, faceEnds, fittedPoints, ringGapShare, rowLabelShare, trendLabelShare, type PreviewSize } from './preview-metrics.js'
import { arcColors, bandsOf, childrenOf, facePaint, markedBands, sizeOf, str, type NodeProps, type Paint } from './preview-paint.js'
import { FULL_SWEEP, PreviewRing, PreviewSpark } from './preview-shapes.js'
import { hasBindEnding, roundFootOf, trendText, unitsOfTrees, type TreeNode } from './widget-variant-trees.js'

/** A label on a round face: `strong` for an end of the range, not for a unit or a trend. An end with no answer keeps the place of the other (`place`), so that one does not move. */
export function FaceLabel({ text, place = '', color, fontSize, strong = false }: { readonly text: string; readonly place?: string; readonly color: string; readonly fontSize: number; readonly strong?: boolean }): React.JSX.Element {
  if (text === '') return <View style={{ width: place.length * fontSize * 0.6 }} />
  return <Text numberOfLines={1} style={[styles.faceLabel, strong && styles.strong, { color, fontSize, lineHeight: fontSize * 1.2 }]}>{text}</Text>
}

/** The number of a face, on one line of `width`: at its share of the face, or smaller when it is long. */
function FaceNumber({ text, points, width, color, lift = 0 }: { readonly text: string; readonly points: number; readonly width: number; readonly color: string; readonly lift?: number }): React.JSX.Element {
  return <Text numberOfLines={1} style={[styles.faceNumber, { color, fontSize: fittedPoints(text, points, width), marginTop: -lift * 2 }]}>{text}</Text>
}

/** Whether a tree is the three rows of a round face, which take the whole of it (`WidgetDraw.faceRows`). */
export function isFaceRows(node: TreeNode): boolean {
  const binds = childrenOf(node).map((child) => str(child.bind))
  return node.kind === 'column' && binds.length === 3 && binds[0] === 'main.min' && binds[2] === 'main.max'
}

/** The minimum, the value and the maximum as the whole of a round face, sized from the face. */
export function FaceRows({ content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const low = content.low ?? ''
  const high = content.high ?? ''
  const fontSize = side * rowLabelShare(low, high)
  const height = fontSize * 1.2
  const outer = (offset: number): { readonly top: number; readonly height: number } => ({ top: side * (0.5 + offset) - height / 2, height })
  return (
    <View style={[styles.faceRows, { width: side, height: side }]} testID="widget-preview-rows">
      <View style={[styles.faceRow, outer(-GAUGE_FACE.rowOffset)]}><FaceLabel strong text={low} color={paint.text} fontSize={fontSize} /></View>
      <FaceNumber text={previewText(content, 'main.number')} points={side * GAUGE_FACE.rowNumber} width={side * 0.9} color={paint.text} />
      <View style={[styles.faceRow, outer(GAUGE_FACE.rowOffset)]}><FaceLabel strong text={high} color={paint.text} fontSize={fontSize} /></View>
    </View>
  )
}

/** Whether a tree is a plain value, alone or with its unit, which takes the whole of a round face (`WidgetDraw.faceValue`). */
export function isFaceValue(node: TreeNode): boolean {
  const binds = childrenOf(node).map((child) => str(child.bind))
  return node.kind === 'column' && binds[0]?.endsWith('.number') === true && (binds.length === 1 || (binds.length === 2 && binds[1]?.endsWith('.unit') === true))
}

/** The preview has no history: an arrow both ways and the window it looks back over stand for the change. */
const TREND_ICON = 'arrow-up-down'

/** The trend under a round face's value (`DrawFaceFoot.trend`): a change too long to be read leaves its place to the arrow. */
function FaceTrend({ change, side, color }: { readonly change: string; readonly side: number; readonly color: string }): React.JSX.Element {
  const asked = side * trendLabelShare(change)
  const fits = asked >= LEGIBLE_POINTS
  const points = fits ? asked : side * GAUGE_FACE.rowLabel
  return (
    <View style={[styles.mark, { gap: points * 0.15 }]} testID="widget-preview-trend">
      <CatalogIcon iconKey={TREND_ICON} size={points * GAUGE_FACE.arrow} color={color} />
      {fits ? <FaceLabel text={change} color={color} fontSize={points} /> : null}
    </View>
  )
}

/** Whether a node is the arrow of a trend with no change beside it: the face adds it (`WidgetInterpreter.trendRow`, `homeTrend`). */
export function isTrendMark(node: TreeNode): boolean {
  const [only, ...others] = childrenOf(node)
  return node.kind === 'row' && others.length === 0 && str(only?.bind).endsWith('.trendIcon')
}

export function TrendMark({ content, paint }: NodeProps): React.JSX.Element {
  return (
    <View style={[styles.mark, { gap: SPACE_SIZE.xs }]} testID="widget-preview-trend">
      <CatalogIcon iconKey={TREND_ICON} size={ICON_SIZE.s} color={paint.accent} />
      <Text numberOfLines={1} style={[styles.strong, { color: paint.accent, fontSize: TEXT_SIZE.s }]}>{content.trendWindow}</Text>
    </View>
  )
}

/** A plain value as the whole of a round face, its unit, its trend or a small line under it (`DrawFaceFoot`). */
export function FaceValue({ node, content, paint, room }: NodeProps): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const [number, unitNode] = childrenOf(node)
  const unit = unitNode === undefined ? '' : previewText(content, str(unitNode.bind))
  const fontSize = side * rowLabelShare(unit, '')
  const height = fontSize * 1.2
  const added = roundFootOf(content.trees)
  const trend = added === 'trend'
  const line = added === 'line'
  const foot = trend || line || unit !== ''
  return (
    <View style={[styles.faceRows, { width: side, height: side }]} testID="widget-preview-value">
      <FaceNumber text={previewText(content, str(number?.bind))} points={side * GAUGE_FACE.rowNumber} width={side * 0.9} color={paint.text} lift={!foot ? 0 : side * GAUGE_FACE.valueRise} />
      {trend ? (
        <View style={[styles.faceRow, { top: side * (0.5 + GAUGE_FACE.unitDrop - 0.15), height: side * 0.3, justifyContent: 'center' }]}><FaceTrend change={content.trendWindow} side={side} color={paint.accent} /></View>
      ) : line ? (
        <View style={[styles.faceRow, { top: side * (0.5 + GAUGE_FACE.chartDrop - GAUGE_FACE.chartHeight / 2) }]}>
          <PreviewSpark width={side * GAUGE_FACE.chartWidth} height={side * GAUGE_FACE.chartHeight} style="line" color={paint.accent} stroke={Math.max(side * GAUGE_FACE.chartLine, 1.5)} />
        </View>
      ) : unit === '' ? null : <View style={[styles.faceRow, { top: side * (0.5 + GAUGE_FACE.unitDrop) - height / 2, height }]}><FaceLabel text={unit} color={paint.muted} fontSize={fontSize} /></View>}
    </View>
  )
}

/** The ring that is the whole of a round face, with the range ends at the foot of the open arc (`GaugeFace`). */
export function RingFace({ node, content, paint: inks, room, smallestEnds }: NodeProps & { readonly smallestEnds?: number }): React.JSX.Element {
  const side = Math.min(room.width, room.height)
  const stroke = side * GAUGE_FACE.line
  const full = node.style === 'full'
  const ends = full ? null : faceEnds(content, side, smallestEnds)
  const { colors } = useTheme()
  const paint = facePaint(inks, !full && node.marker === true && content.fraction !== null)
  const own = arcColors(content, paint, colors)
  const icon = full && content.iconPicked
  // A full ring has no row for a unit: "%" stands with the number it fills.
  const percent = full && unitsOfTrees(content.trees).value && content.values.get('main')?.unit?.startsWith('%') === true ? '%' : ''
  return (
    <PreviewRing size={side} stroke={stroke} fraction={content.fraction} track={paint.track} fill={paint.accent} {...faceLook(node, content, paint, colors)}>
      {icon ? <View style={[styles.faceRow, { top: side * (0.5 - GAUGE_FACE.iconRise - GAUGE_FACE.icon / 2) }]} testID="widget-preview-ring-icon"><CatalogIcon iconKey={content.iconKey} size={side * GAUGE_FACE.icon} color={paint.accent} /></View> : null}
      <FaceNumber text={`${previewText(content, 'main.number')}${percent}`} points={side * (icon ? GAUGE_FACE.iconNumber : GAUGE_FACE.number)} width={side - stroke * 3} color={paint.text} lift={side * (icon ? -GAUGE_FACE.iconDrop : ends === null ? 0 : GAUGE_FACE.numberRise)} />
      {ends === null ? null : (
        <View style={[styles.faceLabels, { gap: side * ringGapShare(ends.low, ends.high), top: side * GAUGE_FACE.labelCenter - ends.points * 0.6, height: ends.points * 1.2 }]} testID="widget-preview-ends">
          <FaceLabel strong text={ends.low} place={ends.high} color={own?.low ?? paint.text} fontSize={ends.points} />
          <FaceLabel strong text={ends.high} place={ends.low} color={own?.high ?? paint.text} fontSize={ends.points} />
        </View>
      )}
    </PreviewRing>
  )
}

/** The width of a line of words in sizes of its text, and what `ems` measures above the proportional figures of a value. */
const LETTER = 0.56
const PROPORTIONAL = 0.88

const VALUE_GAP: TreeNode = { kind: 'spacer' }

/** Three rows with the name at the right of the value where both fit (`WidgetInterpreter.namedRows`); any other tree as it is. */
function namedRows(node: TreeNode, content: PreviewContent, width: number): TreeNode {
  const rows = childrenOf(node)
  const at = rows.findIndex((row) => row.kind === 'value' || str(row.bind).endsWith('.number'))
  const value = rows[at]
  if (node.kind !== 'column' || value === undefined || !(hasBindEnding(node, '.min') || hasBindEnding(node, '.minText')) || hasBindEnding(node, 'design.name')) return node
  const number = previewText(content, value.kind === 'value' ? `${str(value.bind)}.text` : str(value.bind))
  const needed = ems(number) * PROPORTIONAL * TEXT_SIZE[sizeOf(value)] + SPACE_SIZE.m * 2 + content.title.length * LETTER * TEXT_SIZE.s
  if (needed > width) return node
  const named: TreeNode = { kind: 'row', align: 'center', space: 'm', children: [value, VALUE_GAP, { kind: 'text', bind: 'design.name', size: 's', ink: 'muted' }] }
  return { ...node, children: rows.map((row, index) => (index === at ? named : row)) }
}

/** A grid of bare values with their short names, all of them or none (`WidgetInterpreter.namedGrid`); any other tree as it is. */
function namedGrid(node: TreeNode, content: PreviewContent, width: number): TreeNode {
  if (node.kind === 'column') return { ...node, children: childrenOf(node).map((child) => (child.kind === 'grid' ? namedGrid(child, content, width) : child)) }
  if (node.kind !== 'grid' || hasBindEnding(node, '.label')) return node
  const cells = childrenOf(node).map((cell) => {
    const value = cell.kind === 'column' ? childrenOf(cell)[0] : cell
    const key = str(value?.bind).split('.')[0] ?? ''
    return { value, key, name: content.values.get(key)?.label ?? '' }
  })
  if (cells.length < 2 || cells.some(({ name, value }) => name === '' || value === undefined)) return node
  const wide = (size: PreviewSize) => ({ value, key, name }: (typeof cells)[number]): number =>
    name.length * LETTER * TEXT_SIZE.xs + SPACE_SIZE.s + ems(previewText(content, value?.kind === 'value' ? `${key}.text` : `${key}.number`)) * PROPORTIONAL * TEXT_SIZE[size]
  const column = (from: number): typeof cells => cells.filter((_, index) => index % 2 === from)
  const needed = (size: PreviewSize): number => Math.max(...column(0).map(wide(size))) + SPACE_SIZE.s * 2 + Math.max(...column(1).map(wide(size)))
  // As written, else as small as the names, else without them.
  const size = (['s', 'xs'] as const).find((candidate) => needed(candidate) <= width)
  if (size === undefined) return node
  const drawn = (from: number): TreeNode => ({
    kind: 'column',
    space: node.space,
    children: column(from).map(({ key, value }) => ({ kind: 'row', space: 's', align: 'center', children: [{ kind: 'text', bind: `${key}.label`, size: 'xs', ink: 'muted' }, { ...(value ?? VALUE_GAP), size }] })),
  })
  return { kind: 'row', space: 's', children: [drawn(0), VALUE_GAP, drawn(1)] }
}

/** The tree a rectangular face draws, where it depends on the room there is. */
export function wideTree(node: TreeNode, content: PreviewContent, width: number): TreeNode {
  return namedGrid(namedRows(node, content, width), content, width)
}

/** The tree a Home Screen widget draws: the change follows a trend's arrow at any depth (`WidgetInterpreter.homeTrend`). */
export function homeTree(node: TreeNode): TreeNode {
  if (isTrendMark(node)) return { ...node, children: [...childrenOf(node), trendText] }
  const children = childrenOf(node)
  return children.length === 0 ? node : { ...node, children: children.map(homeTree) }
}

type RingLook = Pick<React.ComponentProps<typeof PreviewRing>, 'scale' | 'sweep' | 'marker' | 'bands'>

export function ringLook(node: TreeNode, content: PreviewContent, paint: Paint, colors: ColorTokens): RingLook {
  const bands = node.style === 'ring' ? bandsOf(content, paint, colors) : []
  if (bands.length > 0) return { bands, marker: arcColors(content, paint, colors)?.marker ?? paint.text }
  return {
    ...(content.scale !== undefined && !paint.oneHue ? { scale: content.scale } : {}),
    ...(node.style === 'full' ? { sweep: FULL_SWEEP } : {}),
    ...(node.marker === true && node.style !== 'full' ? { marker: paint.text } : {}),
  }
}

/** The ring that is a whole round face: a wider gap at its foot for the ends, and the marker of a filled arc set apart on it. */
function faceLook(node: TreeNode, content: PreviewContent, paint: Paint, colors: ColorTokens): RingLook {
  const look = ringLook(node, content, paint, colors)
  if (node.style === 'full') return look
  const marked = look.bands === undefined && look.marker !== undefined ? markedBands(content, paint, colors) : []
  return { ...look, sweep: FACE_SWEEP, ...(marked.length > 0 ? { bands: marked } : {}) }
}

/** An open arc beside its name and value, as the whole of a rectangular face (`WidgetDraw.ringRow`). */
export function isRingRow(node: TreeNode, content: PreviewContent): boolean {
  const [ring, beside] = childrenOf(node)
  return node.kind === 'row' && ring?.kind === 'gauge' && ring.style === 'ring' && beside?.kind === 'column' && (content.low !== null || content.high !== null)
}

/** The arc writes its own ends and the value takes the room they leave; ends too small to read there are a text beside it. */
export function RingRow({ node, content, paint, room }: NodeProps): React.JSX.Element | null {
  const [ring, beside] = childrenOf(node)
  if (ring === undefined || beside === undefined) return null
  const side = Math.min(room.width, room.height, RING_BESIDE)
  const written = faceEnds(content, side, LEGIBLE_BESIDE_POINTS) !== null
  const rows = childrenOf(beside)
  const value = rows.find((row) => row.kind === 'value' || str(row.bind).endsWith('.number'))
  const rangeBind = str(childrenOf(rows.at(-1) ?? node)[0]?.bind)
  const range = previewText(content, rangeBind)
  return (
    <View style={styles.beside} testID="widget-preview-ring-row">
      <View style={{ width: side, height: side }}>
        <RingFace node={ring} content={content} paint={paint} round room={{ width: side, height: side }} smallestEnds={LEGIBLE_BESIDE_POINTS} />
      </View>
      <View style={styles.besideText}>
        <Text numberOfLines={1} style={{ color: paint.muted, fontSize: TEXT_SIZE.s }}>{content.title}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.strong, { color: paint.text, fontSize: written ? TEXT_SIZE.xl : TEXT_SIZE.m }]}>
          {previewText(content, value?.kind === 'value' ? `${str(value.bind)}.text` : str(value?.bind))}
        </Text>
        {written ? null : (
          <Text numberOfLines={1} style={{ color: paint.muted, fontSize: TEXT_SIZE.xs }} testID="widget-preview-range">
            {range === '' ? `${content.low ?? NO_READING} – ${content.high ?? NO_READING}` : range}
          </Text>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  faceNumber: { textAlign: 'center', fontWeight: TYPOGRAPHY.weight.bold },
  faceLabels: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  faceRows: { alignItems: 'center', justifyContent: 'center' },
  faceRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  faceLabel: { textAlign: 'center', fontWeight: TYPOGRAPHY.weight.medium },
  mark: { flexDirection: 'row', alignItems: 'center' },
  strong: { fontWeight: TYPOGRAPHY.weight.bold },
  beside: { flexDirection: 'row', alignItems: 'center', gap: SPACE_SIZE.s },
  besideText: { flexShrink: 1, minWidth: 0 },
})
