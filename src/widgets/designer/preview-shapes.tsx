/** The drawn parts of the designer's preview: the ring, the bar, the chart. Each takes its colours ready made. */
import React, { useId } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, ClipPath, Path, Rect } from 'react-native-svg'

import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, TYPOGRAPHY } from '../../theme/tokens.js'
import { scaleColor, type GaugeScale } from './gauge-scale.js'
import { BAR_HEIGHT, MARKER_GAP, TEXT_SIZE, arcStretches } from './preview-metrics.js'
import type { Band } from './preview-paint.js'
import { SPARK_DOT, sparkLabels } from './spark-labels.js'

/** The swept angle of the gauge arc, in degrees: `GaugeArc.sweep` in the Swift host (a spec compares them). */
const ARC_SWEEP = 270
/** The sweep of the `full` ring, in degrees. */
export const FULL_SWEEP = 360

/** The gradient is drawn as this many short arcs, each in the scale's colour at its middle. */
const GRADIENT_SEGMENTS = 24

/** Where the arc stands `fraction` of the way round. */
function arcEnd(size: number, stroke: number, fraction: number, sweepDeg: number): { readonly x: number; readonly y: number } {
  const rad = ((90 + (360 - sweepDeg) / 2 + sweepDeg * fraction) * Math.PI) / 180
  const radius = (size - stroke) / 2
  return { x: size / 2 + radius * Math.cos(rad), y: size / 2 + radius * Math.sin(rad) }
}

/** The arc from `from` to `fraction` of the sweep (0..1), `sweepDeg` wide: 270 for a gauge, 235 for one that is a whole round face, 360 for the full ring. */
function arcPath(size: number, stroke: number, fraction: number, from = 0, sweepDeg: number = ARC_SWEEP): string {
  // An open arc is centred on the foot of the face; a full circle starts at its top, like the device's.
  const start = sweepDeg === FULL_SWEEP ? 270 : 90 + (360 - sweepDeg) / 2
  const radius = (size - stroke) / 2
  const center = size / 2
  const point = (deg: number): string => {
    const rad = (deg * Math.PI) / 180
    return `${String(center + radius * Math.cos(rad))} ${String(center + radius * Math.sin(rad))}`
  }
  const shown = Math.min(Math.max(fraction, 0.001), sweepDeg === FULL_SWEEP ? 0.999 : 1)
  const end = start + sweepDeg * shown
  const large = sweepDeg * (shown - from) > 180 ? 1 : 0
  return `M ${point(start + sweepDeg * from)} A ${String(radius)} ${String(radius)} 0 ${String(large)} 1 ${point(end)}`
}

/** The rounding of one extremity (`GaugeCap`): half a disc past it, so a see-through band is not painted twice under its cap. */
export function capPath(end: { readonly x: number; readonly y: number }, degrees: number, stroke: number, side: 'start' | 'end'): string {
  const dx = (stroke / 2) * Math.cos((degrees * Math.PI) / 180)
  const dy = (stroke / 2) * Math.sin((degrees * Math.PI) / 180)
  return `M ${String(end.x + dx)} ${String(end.y + dy)} A ${String(stroke / 2)} ${String(stroke / 2)} 0 0 ${side === 'start' ? '0' : '1'} ${String(end.x - dx)} ${String(end.y - dy)} Z`
}

interface GaugeProps {
  readonly size: number
  readonly stroke: number
  readonly fraction: number | null
  readonly track: string
  readonly fill: string
  /** The colour scale (planning#1412); without one the arc is `fill`. */
  readonly scale?: GaugeScale
  /** The swept angle in degrees; the full ring is 360. */
  readonly sweep?: number
  /** The colour of the dot at the end of the arc; none without one. */
  readonly marker?: string
  /** The arc in bands, cut open around the marker; none for one filled up to the value under its marker. */
  readonly bands?: readonly Band[]
  readonly children?: React.ReactNode
}

type GaugeFillProps = Pick<GaugeProps, 'size' | 'stroke' | 'sweep'> & { readonly fraction: number; readonly fill: string }

/** The filled arc in the gauge's own ink, the path every gauge without a scale takes. */
function InkFill({ size, stroke, sweep, fraction, fill }: GaugeFillProps): React.JSX.Element {
  return <Path d={arcPath(size, stroke, fraction, 0, sweep)} stroke={fill} strokeWidth={stroke} strokeLinecap="round" fill="none" />
}

function ScaledFill({ size, stroke, sweep, fraction, scale }: Omit<GaugeFillProps, 'fill'> & { readonly scale: GaugeScale }): React.JSX.Element {
  const { colors } = useTheme()
  if (scale.mode === 'value') {
    return <Path d={arcPath(size, stroke, fraction, 0, sweep)} stroke={scaleColor(colors, scale, fraction)} strokeWidth={stroke} strokeLinecap="round" fill="none" />
  }
  // The shading spans the whole range; only the filled part of it shows, so the segments stop at the fraction.
  const count = Math.max(1, Math.ceil(GRADIENT_SEGMENTS * fraction))
  return (
    <>
      {Array.from({ length: count }, (_, index) => {
        const from = (fraction * index) / count
        const to = (fraction * (index + 1)) / count
        return (
          <Path
            key={index}
            d={arcPath(size, stroke, to, from, sweep)}
            stroke={scaleColor(colors, scale, (from + to) / 2)}
            strokeWidth={stroke}
            strokeLinecap={index === 0 || index === count - 1 ? 'round' : 'butt'}
            fill="none"
          />
        )
      })}
    </>
  )
}

/**
 * An arc in bands, coloured all along (`WidgetDrawView.colouredArc`) or filled up to its marker (`markedArc`): round at the two
 * extremities, and the marker set apart.
 */
function BandedArc({ size, stroke, fraction, sweep, bands, marker }: Pick<GaugeProps, 'size' | 'stroke' | 'fraction' | 'marker'> & { readonly sweep: number; readonly bands: readonly Band[] }): React.JSX.Element {
  const reach = (stroke * (1 + MARKER_GAP)) / ((size - stroke) / 2) / ((sweep * Math.PI) / 180)
  const start = 90 + (360 - sweep) / 2
  const at = fraction === null ? null : arcEnd(size, stroke, fraction, sweep)
  return (
    <>
      {arcStretches(bands, fraction, reach).map(({ band, from, to }) => {
        const color = bands[band]?.color ?? ''
        return (
          <React.Fragment key={`${String(band)}-${String(from)}`}>
            <Path d={arcPath(size, stroke, to, from, sweep)} stroke={color} strokeWidth={stroke} strokeLinecap="butt" fill="none" />
            {from === 0 ? <Path d={capPath(arcEnd(size, stroke, 0, sweep), start, stroke, 'start')} fill={color} /> : null}
            {to === 1 ? <Path d={capPath(arcEnd(size, stroke, 1, sweep), start + sweep, stroke, 'end')} fill={color} /> : null}
          </React.Fragment>
        )
      })}
      {marker === undefined || at === null ? null : <Circle cx={at.x} cy={at.y} r={stroke / 2} fill={marker} testID="widget-preview-arc-marker" />}
    </>
  )
}

export function PreviewRing({ size, stroke, fraction, track, fill, scale, sweep = ARC_SWEEP, marker, bands = [], children }: GaugeProps): React.JSX.Element {
  return (
    <View style={[styles.ring, { width: size, height: size }]}>
      {bands.length > 0 ? <Svg width={size} height={size} style={StyleSheet.absoluteFill} testID="widget-preview-coloured-arc"><BandedArc size={size} stroke={stroke} fraction={fraction} sweep={sweep} bands={bands} {...(marker !== undefined ? { marker } : {})} /></Svg> : null}
      {bands.length > 0 ? null : <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={arcPath(size, stroke, 1, 0, sweep)} stroke={track} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        {fraction === null ? null : scale === undefined ? (
          <InkFill size={size} stroke={stroke} sweep={sweep} fraction={fraction} fill={fill} />
        ) : (
          <ScaledFill size={size} stroke={stroke} sweep={sweep} fraction={fraction} scale={scale} />
        )}
        {marker === undefined || fraction === null ? null : (
          <Circle cx={arcEnd(size, stroke, fraction, sweep).x} cy={arcEnd(size, stroke, fraction, sweep).y} r={stroke * 0.55} fill={marker} />
        )}
      </Svg>}
      {children}
    </View>
  )
}

/** The curve a chart draws: an illustration of the shape, never the device's history. */
const SAMPLE_CURVE: readonly number[] = [0.55, 0.5, 0.6, 0.45, 0.4, 0.55, 0.7, 0.62, 0.8, 0.72]

interface SparkProps {
  readonly width: number
  readonly height: number
  readonly style: 'line' | 'area' | 'extremes' | 'bars'
  readonly color: string
  /** The thickness of the line. */
  readonly stroke?: number
  /** The colours and the words of the lowest and the highest point; the preview has no history to take a number from. */
  readonly marks?: Readonly<Record<'low' | 'high', { readonly color: string; readonly text: string }>>
}

/** A word is about this wide, in sizes of its text. */
const WORD_EM = 0.7

export function PreviewSpark({ width, height, style, color, stroke = 2, marks }: SparkProps): React.JSX.Element {
  const clip = useId()
  const last = SAMPLE_CURVE.length - 1
  const extremes = style === 'extremes' && marks !== undefined
  const hi = SAMPLE_CURVE.indexOf(Math.max(...SAMPLE_CURVE))
  const lo = SAMPLE_CURVE.indexOf(Math.min(...SAMPLE_CURVE))
  const bottom = SAMPLE_CURVE[lo] ?? 0
  const top = SAMPLE_CURVE[hi] ?? 1
  // The line spans the height, less the room of its own thickness, or of the dots on its edges.
  const inset = extremes ? SPARK_DOT : stroke / 2
  const points = SAMPLE_CURVE.map((v, i) => ({ x: inset + (i / last) * (width - inset * 2), y: height - inset - ((v - bottom) / (top - bottom)) * (height - inset * 2) }))
  const line = points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'} ${String(x)} ${String(y)}`).join(' ')
  const barWidth = width / SAMPLE_CURVE.length - 2
  const own = (word: string): number => word.length * WORD_EM * TEXT_SIZE.xxs
  const places = extremes ? sparkLabels({ line: points, width, height, low: lo, high: hi, lowWidth: own(marks.low.text), highWidth: own(marks.high.text), text: TEXT_SIZE.xxs }) : null
  const words = places === null || marks === undefined ? [] : (['low', 'high'] as const).flatMap((end) => {
    const place = places[end]
    return place === null ? [] : [{ end, ...marks[end], left: place.x - own(marks[end].text) / 2 - 1, top: place.y - TEXT_SIZE.xxs / 2, width: own(marks[end].text) + 2 }]
  })
  const holes = words.map((word) => `M ${String(word.left)} ${String(word.top)} h ${String(word.width)} v ${String(TEXT_SIZE.xxs)} h ${String(-word.width)} Z`).join(' ')
  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} testID="widget-preview-chart">
        {style === 'bars' ? (
          SAMPLE_CURVE.map((v, i) => <Rect key={i} x={(i * width) / SAMPLE_CURVE.length} y={height - v * height} width={barWidth} height={v * height} rx={1.5} fill={color} />)
        ) : (
          <>
            {style === 'area' ? <Path d={`${line} L ${String(width)} ${String(height)} L 0 ${String(height)} Z`} fill={color} fillOpacity={0.2} /> : null}
            {/* The line is open behind a word, so it reads in one hue too. */}
            {holes === '' ? null : <ClipPath id={clip}><Path d={`M -2 -2 H ${String(width + 2)} V ${String(height + 2)} H -2 Z ${holes}`} clipRule="evenodd" /></ClipPath>}
            <Path d={line} stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" {...(holes === '' ? {} : { clipPath: `url(#${clip})` })} />
            {marks !== undefined && extremes
              ? ([['low', lo], ['high', hi]] as const).map(([end, at]) => <Circle key={end} cx={points[at]?.x ?? 0} cy={points[at]?.y ?? 0} r={SPARK_DOT} fill={marks[end].color} />)
              : null}
          </>
        )}
      </Svg>
      {words.map(({ end, text, color: ink, left, top, width: room }) => (
        <Text key={end} numberOfLines={1} style={[styles.mark, { color: ink, left, top: top - TEXT_SIZE.xxs * 0.1, width: room }]}>{text}</Text>
      ))}
    </View>
  )
}

interface StripProps {
  readonly fraction: number | null
  readonly thresholds: readonly number[]
  readonly track: string
  readonly fill: string
  readonly scale?: GaugeScale
  readonly knob: string
  readonly knobRing: string
  /** The colours of the zones, one more than the thresholds. */
  readonly zoneColors: readonly string[]
}

const percent = (part: number): `${number}%` => `${Math.round(part * 1000) / 10}%`

/** The filled part of a bar: one colour, or the scale's (the shading spans the whole track, only the filled part shows). */
function StripFill({ fraction, fill, scale }: Pick<StripProps, 'fill' | 'scale'> & { readonly fraction: number }): React.JSX.Element {
  const { colors } = useTheme()
  if (scale?.mode !== 'gradient') {
    return <View style={[styles.barFill, { backgroundColor: scale === undefined ? fill : scaleColor(colors, scale, fraction), width: percent(fraction) }]} />
  }
  return (
    <View style={[styles.barFill, styles.zones, { width: percent(fraction) }]}>
      {Array.from({ length: GRADIENT_SEGMENTS }, (_, index) => (
        <View key={index} style={[styles.zone, { flex: 1, backgroundColor: scaleColor(colors, scale, (fraction * (index + 0.5)) / GRADIENT_SEGMENTS) }]} />
      ))}
    </View>
  )
}

/** The bar gauge; with thresholds it is split into zones and a knob marks the value. */
export function PreviewStrip({ fraction, thresholds, track, fill, scale, knob, knobRing, zoneColors }: StripProps): React.JSX.Element {
  if (thresholds.length === 0) {
    return (
      <View style={styles.stripWrap} testID="widget-preview-bar">
        <View style={[styles.bar, { backgroundColor: track }]}>
          {fraction === null ? null : <StripFill fraction={fraction} fill={fill} {...(scale !== undefined ? { scale } : {})} />}
        </View>
      </View>
    )
  }
  const cuts = [0, ...[...thresholds].sort((a, b) => a - b), 1]
  return (
    <View style={styles.stripWrap} testID="widget-preview-zones">
      <View style={[styles.bar, styles.zones]}>
        {cuts.slice(0, -1).map((from, index) => (
          <View key={index} style={[styles.zone, { backgroundColor: zoneColors[index] ?? fill, flex: Math.max((cuts[index + 1] ?? 1) - from, 0.01) }]} />
        ))}
      </View>
      {fraction === null ? null : <View style={[styles.knob, { backgroundColor: knob, borderColor: knobRing, left: percent(fraction) }]} />}
    </View>
  )
}

const styles = StyleSheet.create({
  ring: { alignItems: 'center', justifyContent: 'center' },
  stripWrap: { height: BAR_HEIGHT * 2, justifyContent: 'center', alignSelf: 'stretch' },
  bar: { height: BAR_HEIGHT, borderRadius: RADIUS.pill, overflow: 'hidden' },
  barFill: { height: BAR_HEIGHT, borderRadius: RADIUS.pill, overflow: 'hidden' },
  mark: { position: 'absolute', fontSize: TEXT_SIZE.xxs, lineHeight: TEXT_SIZE.xxs * 1.2, fontWeight: TYPOGRAPHY.weight.bold, textAlign: 'center' },
  zones: { flexDirection: 'row' },
  zone: { height: BAR_HEIGHT },
  knob: { position: 'absolute', width: BAR_HEIGHT * 2, height: BAR_HEIGHT * 2, borderRadius: BAR_HEIGHT, borderWidth: 2, marginLeft: -BAR_HEIGHT },
})
