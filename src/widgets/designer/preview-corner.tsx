/**
 * The corner of a watch face in the designer's preview (planning#1628): what `WidgetCorner.swift` hands to the system, drawn the
 * way the system lays it out, the value along the bezel and the curved gauge or label inside it.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'
import { scaleColor } from './gauge-scale.js'
import { previewText, type PreviewContent } from './preview-content.js'
import { cornerEnds, ems, fittedPoints } from './preview-metrics.js'
import { capPath } from './preview-shapes.js'
import { arcColors, bandsOf, type Band, type Paint } from './preview-paint.js'
import { unitsOfTrees } from './widget-variant-trees.js'

/** The side of the corner drawn, in points, and the radius of the bezel it follows, whose centre is inside it. */
export const CORNER_SIDE = 84
export const CORNER_RADIUS = 72

const VALUE = { radius: 58, points: 20, width: 58, height: 26 } as const
const LABEL = { radius: 40, points: 8, width: 52, height: 11 } as const
const GAUGE = { radius: 40, stroke: 5, from: 203, to: 247 } as const

const radians = (degrees: number): number => (degrees * Math.PI) / 180
const pointAt = (degrees: number, radius: number): { readonly x: number; readonly y: number } => ({
  x: CORNER_RADIUS + radius * Math.cos(radians(degrees)),
  y: CORNER_RADIUS + radius * Math.sin(radians(degrees)),
})
const degreesAt = (fraction: number): number => GAUGE.from + (GAUGE.to - GAUGE.from) * fraction

function curve(from: number, to: number): string {
  const start = pointAt(degreesAt(from), GAUGE.radius)
  const end = pointAt(degreesAt(Math.max(to, from + 0.001)), GAUGE.radius)
  return `M ${String(start.x)} ${String(start.y)} A ${String(GAUGE.radius)} ${String(GAUGE.radius)} 0 0 1 ${String(end.x)} ${String(end.y)}`
}

/** The text of the corner: a symbol stands with the number, a word goes to the label (`WidgetInterpreter.corner`). */
export function cornerTexts(content: PreviewContent): { readonly value: string; readonly label: string } {
  const [key = 'main', value] = [...content.values][0] ?? []
  if (content.type === 'control') return { value: '', label: [previewText(content, `${key}.text`), content.title].filter((word) => word !== '').join(' · ') }
  const unit = unitsOfTrees(content.trees).value ? (value?.unit ?? '') : ''
  const mark = unit.startsWith('°') ? '°' : unit.startsWith('%') ? '%' : ''
  const name = value === undefined || value.label === '' ? content.title : value.label
  return { value: `${previewText(content, `${key}.number`)}${mark}`, label: [mark === '' ? unit : '', name].filter((word) => word !== '').join(' · ') }
}

/** A text laid along the circle, straight: at this size the bend does not show. */
function Along({ degrees, radius, width, height, children }: { readonly degrees: number; readonly radius: number; readonly width: number; readonly height: number; readonly children: React.ReactNode }): React.JSX.Element {
  const { x, y } = pointAt(degrees, radius)
  return <View style={[styles.along, { left: x - width / 2, top: y - height / 2, width, height, transform: [{ rotate: `${String(degrees - 270)}deg` }] }]}>{children}</View>
}

/** An end stands past its extremity of the gauge, half its own width away. */
function End({ text, side, color }: { readonly text: string; readonly side: 'low' | 'high'; readonly color: string }): React.JSX.Element | null {
  if (text === '') return null
  const width = ems(text) * LABEL.points
  const away = ((width / 2 + GAUGE.stroke) / GAUGE.radius) * (180 / Math.PI)
  return (
    <Along degrees={side === 'low' ? GAUGE.from - away : GAUGE.to + away} radius={GAUGE.radius} width={width + 2} height={LABEL.height}>
      <Text numberOfLines={1} style={[styles.end, { color, fontSize: LABEL.points }]}>{text}</Text>
    </Along>
  )
}

function CurvedGauge({ content, paint, fraction, bands }: { readonly content: PreviewContent; readonly paint: Paint; readonly fraction: number; readonly bands: readonly Band[] }): React.JSX.Element {
  const { colors } = useTheme()
  const fill = content.scale !== undefined && !paint.oneHue ? scaleColor(colors, content.scale, fraction) : paint.accent
  const marker = pointAt(degreesAt(fraction), GAUGE.radius)
  const ends = cornerEnds(content)
  const own = arcColors(content, paint, colors)
  const line = (key: string, from: number, to: number, stroke: string, cap: 'round' | 'butt'): React.JSX.Element => (
    <Path key={key} d={curve(from, to)} stroke={stroke} strokeWidth={GAUGE.stroke} strokeLinecap={cap} fill="none" />
  )
  return (
    <>
      <Svg width={CORNER_SIDE} height={CORNER_SIDE} style={StyleSheet.absoluteFill} testID="widget-preview-corner-gauge">
        {bands.length === 0 ? (
          <>
            {line('track', 0, 1, paint.track, 'round')}
            {line('fill', 0, fraction, fill, 'round')}
          </>
        ) : (
          <>
            <Path d={capPath(pointAt(GAUGE.from, GAUGE.radius), GAUGE.from, GAUGE.stroke, 'start')} fill={bands[0]?.color ?? fill} />
            <Path d={capPath(pointAt(GAUGE.to, GAUGE.radius), GAUGE.to, GAUGE.stroke, 'end')} fill={bands.at(-1)?.color ?? fill} />
            {bands.map((band, index) => line(String(index), band.from, band.to, band.color, 'butt'))}
            <Circle cx={marker.x} cy={marker.y} r={GAUGE.stroke * 0.7} fill={own?.marker ?? paint.text} stroke={paint.surface} strokeWidth={1} />
          </>
        )}
      </Svg>
      {ends === null ? null : <End text={ends.low} side="low" color={own?.low ?? paint.muted} />}
      {ends === null ? null : <End text={ends.high} side="high" color={own?.high ?? paint.muted} />}
    </>
  )
}

export function CornerPreview({ content, paint }: { readonly content: PreviewContent; readonly paint: Paint }): React.JSX.Element {
  const { colors } = useTheme()
  const { value, label } = cornerTexts(content)
  return (
    <View style={styles.corner} testID="widget-preview-corner">
      <Along degrees={225} radius={VALUE.radius} width={VALUE.width} height={VALUE.height}>
        {content.type === 'control' ? (
          <CatalogIcon iconKey={content.iconKey} size={VALUE.points} color={paint.accent} />
        ) : (
          <Text numberOfLines={1} style={[styles.value, { color: paint.text, fontSize: fittedPoints(value, VALUE.points, VALUE.width) }]}>{value}</Text>
        )}
      </Along>
      {content.fraction !== null ? (
        <CurvedGauge content={content} paint={paint} fraction={content.fraction} bands={bandsOf(content, paint, colors)} />
      ) : (
        <Along degrees={225} radius={LABEL.radius} width={LABEL.width} height={LABEL.height}>
          <Text numberOfLines={1} style={[styles.end, { color: paint.muted, fontSize: LABEL.points }]}>{label}</Text>
        </Along>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  corner: { width: CORNER_SIDE, height: CORNER_SIDE },
  along: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  value: { fontWeight: TYPOGRAPHY.weight.bold, textAlign: 'center' },
  end: { fontWeight: TYPOGRAPHY.weight.medium, textAlign: 'center' },
})
