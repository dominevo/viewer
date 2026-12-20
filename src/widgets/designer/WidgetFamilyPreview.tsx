import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Path, Rect } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { isRoundFamily, type WidgetFamily } from './create-flow.js'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { ArrowUpDown, Camera } from '../../lib/icons.js'
import { paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import { scaleColor, type GaugeScale } from './gauge-scale.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { visibleRows, type PreviewContent } from './preview-content.js'

export interface WidgetFamilyPreviewProps {
  readonly family: WidgetFamily
  readonly content: PreviewContent
  readonly testID?: string
}

/** The swept angle of the gauge arc, in degrees: `GaugeArc.sweep` in the Swift host (a spec compares them). */
const ARC_SWEEP = 270
/** The sweep of the `full` ring, in degrees. */
const FULL_SWEEP = 360

/** The gradient is drawn as this many short arcs, each in the scale's colour at its middle. */
const GRADIENT_SEGMENTS = 24

/** The arc from `from` to `fraction` of the sweep (0..1), `sweepDeg` wide: 270 for the gauge, 360 for the full ring. */
function arcPath(size: number, stroke: number, fraction: number, from = 0, sweepDeg: number = ARC_SWEEP): string {
  const start = 90 + (360 - sweepDeg) / 2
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

function Gauge({ size, stroke, fraction, track, fill, scale, sweep = ARC_SWEEP, children }: GaugeProps): React.JSX.Element {
  return (
    <View style={[styles.gauge, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={arcPath(size, stroke, 1, 0, sweep)} stroke={track} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        {fraction === null ? null : scale === undefined ? (
          <InkFill size={size} stroke={stroke} sweep={sweep} fraction={fraction} fill={fill} />
        ) : (
          <ScaledFill size={size} stroke={stroke} sweep={sweep} fraction={fraction} scale={scale} />
        )}
      </Svg>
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
}

function Spark({ width, height, style, color }: SparkProps): React.JSX.Element {
  const last = SAMPLE_CURVE.length - 1
  const x = (index: number): number => (index / last) * width
  const y = (v: number): number => height - v * height
  const line = SAMPLE_CURVE.map((v, i) => `${i === 0 ? 'M' : 'L'} ${String(x(i))} ${String(y(v))}`).join(' ')
  const hi = SAMPLE_CURVE.indexOf(Math.max(...SAMPLE_CURVE))
  const lo = SAMPLE_CURVE.indexOf(Math.min(...SAMPLE_CURVE))
  const barWidth = width / SAMPLE_CURVE.length - 2
  return (
    <Svg width={width} height={height} testID="widget-preview-chart">
      {style === 'bars' ? (
        SAMPLE_CURVE.map((v, i) => <Rect key={i} x={(i * width) / SAMPLE_CURVE.length} y={y(v)} width={barWidth} height={v * height} rx={1.5} fill={color} />)
      ) : (
        <>
          {style === 'area' ? <Path d={`${line} L ${String(width)} ${String(height)} L 0 ${String(height)} Z`} fill={color} fillOpacity={0.2} /> : null}
          <Path d={line} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          {style === 'extremes'
            ? [hi, lo].map((i) => <Circle key={i} cx={Math.min(Math.max(x(i), 3), width - 3)} cy={Math.min(Math.max(y(SAMPLE_CURVE[i] ?? 0), 3), height - 3)} r={3} fill={color} />)
            : null}
        </>
      )}
    </Svg>
  )
}

interface StripProps {
  readonly fraction: number | null
  readonly thresholds: readonly number[]
  readonly track: string
  readonly fill: string
  readonly knob: string
  /** The role colours of the zones, one more than the thresholds. */
  readonly zoneColors: readonly string[]
}

/** The bar gauge; with thresholds it is split into zones and a knob marks the value. */
function Strip({ fraction, thresholds, track, fill, knob, zoneColors }: StripProps): React.JSX.Element {
  if (thresholds.length === 0) {
    return (
      <View style={[styles.bar, { backgroundColor: track }]} testID="widget-preview-bar">
        {fraction === null ? null : <View style={[styles.barFill, { backgroundColor: fill, width: `${String(Math.round(fraction * 100))}%` }]} />}
      </View>
    )
  }
  const cuts = [0, ...[...thresholds].sort((a, b) => a - b), 1]
  return (
    <View style={styles.stripWrap} testID="widget-preview-zones">
      <View style={styles.zones}>
        {cuts.slice(0, -1).map((from, index) => (
          <View key={index} style={[styles.zone, { backgroundColor: zoneColors[index] ?? fill, flex: Math.max((cuts[index + 1] ?? 1) - from, 0.01) }]} />
        ))}
      </View>
      {fraction === null ? null : <View style={[styles.knob, { backgroundColor: knob, left: `${String(Math.round(fraction * 100))}%` }]} />}
    </View>
  )
}

/** The roles of the zones the renderer paints: two cuts are info / success / danger, one cut is success / danger. */
function zoneRoles(count: number): readonly PaletteRoleId[] {
  return count >= 2 ? ['info', 'success', 'danger'] : ['success', 'danger']
}

/**
 * WidgetFamilyPreview — the React Native twin of `WidgetViews/WidgetDesignView.swift`: one design drawn in one widget
 * family, from the same {@link PreviewContent} rules. Home families sit on the surface colour; the accessories use the
 * system's translucent look, here a neutral fill with white text, and tint only the icon with the role.
 */
export function WidgetFamilyPreview({ family, content, testID }: WidgetFamilyPreviewProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const accent = paletteRoleColor(colors, content.role)
  const home = family === 'small' || family === 'medium'
  const text = home ? colors.foreground : colors.onPicture
  const muted = home ? colors.foregroundMuted : colors.onPicture
  const round = isRoundFamily(family)
  const shape = !content.isGauge ? null : round ? (content.variant === 'full' ? 'full' : 'ring') : content.variant === 'arc' ? 'ring' : content.variant
  const stripShape = shape === 'bar' || shape === 'zones'
  const sweep = shape === 'full' ? FULL_SWEEP : ARC_SWEEP
  const zoneColors = zoneRoles(content.thresholds.length).map((role) => paletteRoleColor(colors, role))
  const strip = (fill: string): React.JSX.Element => (
    <Strip fraction={content.fraction} thresholds={content.thresholds} track={colors.border} fill={fill} knob={colors.foreground} zoneColors={zoneColors} />
  )
  const chart = (width: number, height: number): React.JSX.Element => (
    <Spark width={width} height={height} style={content.variant === 'area' || content.variant === 'extremes' || content.variant === 'bars' ? content.variant : 'line'} color={accent} />
  )
  const trend = content.variant === 'trend' ? (
    <View style={styles.row} testID="widget-preview-trend">
      <ArrowUpDown size={14} color={accent} />
      <Text style={[styles.small, { color: muted }]}>{content.trendWindow}</Text>
    </View>
  ) : null
  const icon = (side: number, color: string): React.JSX.Element => (
    <CatalogIcon iconKey={content.iconKey} size={side} color={color} />
  )
  const snapshot = (
    <View style={styles.snapshot} testID="widget-preview-snapshot">
      <View style={[styles.snapshotPicture, { backgroundColor: colors.mediaBlack }]}>
        <Camera size={28} color={colors.onPicture} />
      </View>
      <View style={[styles.snapshotCaption, { backgroundColor: colors.scrim }]}>
        <Text numberOfLines={1} style={[styles.caption, { color: colors.onPicture }]}>{content.title}</Text>
        <Text style={[styles.small, { color: colors.onPicture }]}>{t('v2.widgets.preview.snapshotTime')}</Text>
      </View>
    </View>
  )

  let body: React.JSX.Element
  if (family === 'small') {
    body = content.isSnapshot ? snapshot : content.isMulti ? (
      <View style={styles.fill}>
        <View style={styles.row}>
          {icon(18, accent)}
          <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{content.title}</Text>
        </View>
        <View style={styles.grow} />
        {visibleRows(content, 'small').map((row, index) => (
          <Text key={index} numberOfLines={1} style={[styles.rowText, { color: text }]}>
            {row.caption === null ? row.headline : `${row.caption}  ${row.headline}`}
          </Text>
        ))}
      </View>
    ) : stripShape ? (
      <View style={styles.fill}>
        <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{content.title}</Text>
        <View style={styles.grow} />
        <Text numberOfLines={1} style={[styles.bigger, { color: text }]}>{content.headline}</Text>
        {strip(accent)}
      </View>
    ) : content.isChart ? (
      <View style={styles.fill}>
        <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{content.title}</Text>
        <Text numberOfLines={1} style={[styles.bigger, { color: text }]}>{content.headline}</Text>
        <View style={styles.grow} />
        {chart(120, 40)}
      </View>
    ) : content.isGauge ? (
      <Gauge size={110} stroke={10} fraction={content.fraction} track={colors.border} fill={accent} scale={content.scale} sweep={sweep}>
        <Text style={[styles.gaugeNumber, { color: text }]} numberOfLines={1}>{content.number}</Text>
        {content.unit === null ? null : <Text style={[styles.tiny, { color: muted }]}>{content.unit}</Text>}
      </Gauge>
    ) : (
      <View style={styles.fill}>
        <View style={styles.rowBetween}>
          {icon(22, accent)}
          <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{content.title}</Text>
        </View>
        <View style={styles.grow} />
        <View style={styles.valueLine}>
          <Text numberOfLines={1} style={[styles.big, { color: text }]}>{content.number}</Text>
          {content.unit === null ? null : <Text style={[styles.unit, { color: muted }]}>{content.unit}</Text>}
        </View>
        {trend}
      </View>
    )
  } else if (family === 'medium') {
    body = content.isSnapshot ? snapshot : content.isMulti ? (
      <View style={styles.fill}>
        <View style={styles.row}>
          {icon(20, accent)}
          <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{content.title}</Text>
        </View>
        <View style={styles.grid}>
          {visibleRows(content, 'medium').map((row, index) => (
            <View key={index} style={styles.cell}>
              <Text numberOfLines={1} style={[styles.cellValue, { color: text }]}>{row.headline}</Text>
              {row.caption === null ? null : <Text numberOfLines={1} style={[styles.small, { color: muted }]}>{row.caption}</Text>}
            </View>
          ))}
        </View>
      </View>
    ) : stripShape || content.isChart ? (
      <View style={styles.fill}>
        <View style={styles.rowBetween}>
          <Text numberOfLines={1} style={[styles.title, { color: muted }]}>{content.title}</Text>
          <Text numberOfLines={1} style={[styles.headline, { color: text }]}>{content.headline}</Text>
        </View>
        <View style={styles.grow} />
        {stripShape ? strip(accent) : chart(300, 56)}
      </View>
    ) : (
      <View style={styles.rowCenter}>
        {content.isGauge ? (
          <Gauge size={96} stroke={9} fraction={content.fraction} track={colors.border} fill={accent} scale={content.scale} sweep={sweep}>
            <Text style={[styles.gaugeNumber, { color: text }]} numberOfLines={1}>{content.number}</Text>
          </Gauge>
        ) : icon(40, accent)}
        <View style={styles.grow}>
          <Text numberOfLines={2} style={[styles.title, { color: text }]}>{content.title}</Text>
          <Text numberOfLines={1} style={[styles.mediumLine, { color: muted }]}>{content.headline}</Text>
          {trend}
        </View>
      </View>
    )
  } else if (family === 'accessoryCircular') {
    body = content.isGauge ? (
      <Gauge size={64} stroke={5} fraction={content.fraction} track={colors.border} fill={colors.onPicture} scale={content.scale} sweep={sweep}>
        <Text style={[styles.gaugeNumber, { color: text }]} numberOfLines={1}>{content.number}</Text>
      </Gauge>
    ) : content.type === 'control' || content.isSnapshot ? (
      icon(26, text)
    ) : (
      <View style={styles.center}>
        <Text numberOfLines={1} style={[styles.circularNumber, { color: text }]}>{content.number}</Text>
        {content.unit === null ? null : <Text style={[styles.tiny, { color: text }]}>{content.unit}</Text>}
      </View>
    )
  } else if (family === 'accessoryRectangular') {
    body = (
      <View style={styles.fill}>
        <View style={styles.row}>
          {icon(14, accent)}
          <Text numberOfLines={1} style={[styles.headline, { color: text }]}>{content.title}</Text>
        </View>
        {content.isMulti ? visibleRows(content, 'accessoryRectangular').map((row, index) => (
          <View key={index} style={styles.rowBetween}>
            <Text numberOfLines={1} style={[styles.small, { color: text }]}>{row.caption ?? ''}</Text>
            <Text numberOfLines={1} style={[styles.rowText, { color: text }]}>{row.headline}</Text>
          </View>
        )) : content.isSnapshot ? null : (
          <Text numberOfLines={1} style={[styles.big, { color: text }]}>{content.headline}</Text>
        )}
        {content.isChart ? chart(150, 22) : content.fraction === null ? null : strip(colors.onPicture)}
        {trend}
      </View>
    )
  } else {
    const line = content.isMulti
      ? visibleRows(content, family).map((row) => row.headline).join(' · ')
      : content.isSnapshot ? content.title : `${content.title} · ${content.headline}`
    body = family === 'accessoryInline' ? (
      <Text numberOfLines={1} style={[styles.rowText, { color: text }]}>{line}</Text>
    ) : (
      <View style={styles.center}>
        {content.isGauge || content.type === 'value' || content.isMulti ? (
          <Text numberOfLines={1} style={[styles.circularNumber, { color: text }]}>{content.number}</Text>
        ) : icon(22, text)}
        <Text numberOfLines={1} style={[styles.tiny, { color: text }]}>{line}</Text>
      </View>
    )
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={t(`v2.widgets.family.${family}`)}
      style={[
        styles.base,
        family === 'small' && styles.small155,
        family === 'medium' && styles.medium,
        family === 'accessoryCircular' && styles.circular,
        family === 'accessoryCorner' && styles.circular,
        family === 'accessoryRectangular' && styles.rectangular,
        family === 'accessoryInline' && styles.inline,
        home
          ? { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }
          : { backgroundColor: colors.neutralFill },
        content.isSnapshot && home && styles.noPad,
      ]}
    >
      {body}
    </View>
  )
}

const styles = StyleSheet.create({
  base: { overflow: 'hidden', padding: SPACING.lg, justifyContent: 'center' },
  small155: { width: 155, height: 155, borderRadius: RADIUS.xl },
  medium: { width: 358, maxWidth: '100%', height: 155, borderRadius: RADIUS.xl },
  circular: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', padding: SPACING.md },
  rectangular: { width: 172, height: 76, borderRadius: RADIUS.xl, padding: SPACING.md },
  inline: { height: 24, paddingVertical: 0, paddingHorizontal: SPACING.lg, borderRadius: RADIUS.pill },
  noPad: { padding: 0 },
  fill: { flex: 1, alignSelf: 'stretch' },
  grow: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: SPACING['2xl'], flex: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm },
  valueLine: { flexDirection: 'row', alignItems: 'baseline', gap: SPACING.sm },
  gauge: { alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, marginTop: SPACING.md },
  cell: { width: '47%' },
  bar: { height: 4, borderRadius: RADIUS.pill, overflow: 'hidden', marginTop: SPACING.sm },
  barFill: { height: 4, borderRadius: RADIUS.pill },
  snapshot: { flex: 1, alignSelf: 'stretch' },
  snapshotPicture: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  snapshotCaption: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: SPACING.md },
  bigger: { fontSize: 28, fontWeight: TYPOGRAPHY.weight.medium },
  stripWrap: { justifyContent: 'center', marginTop: SPACING.sm },
  zones: { flexDirection: 'row', gap: 2, height: 6, borderRadius: RADIUS.pill, overflow: 'hidden' },
  zone: { height: 6 },
  knob: { position: 'absolute', width: 10, height: 10, borderRadius: 5, marginLeft: -5 },
  big: { fontSize: 34, fontWeight: TYPOGRAPHY.weight.medium },
  unit: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.regular },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  headline: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold, flexShrink: 1 },
  caption: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  small: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  tiny: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.regular },
  rowText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  cellValue: { fontSize: 22, fontWeight: TYPOGRAPHY.weight.medium },
  mediumLine: { fontSize: 20, fontWeight: TYPOGRAPHY.weight.regular },
  gaugeNumber: { fontSize: 22, fontWeight: TYPOGRAPHY.weight.medium },
  circularNumber: { fontSize: 17, fontWeight: TYPOGRAPHY.weight.medium },
})
