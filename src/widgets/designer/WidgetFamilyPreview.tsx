import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import type { WidgetFamily } from './widget-templates.js'

import { CatalogIcon } from '../../components/CatalogIcon.js'
import { Camera } from '../../lib/icons.js'
import { paletteRoleColor } from '../../theme/palette-roles.js'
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
const ARC_START = 90 + (360 - ARC_SWEEP) / 2

/** The gradient is drawn as this many short arcs, each in the scale's colour at its middle. */
const GRADIENT_SEGMENTS = 24

function arcPath(size: number, stroke: number, fraction: number, from = 0): string {
  const radius = (size - stroke) / 2
  const center = size / 2
  const point = (deg: number): string => {
    const rad = (deg * Math.PI) / 180
    return `${String(center + radius * Math.cos(rad))} ${String(center + radius * Math.sin(rad))}`
  }
  const end = ARC_START + ARC_SWEEP * Math.min(Math.max(fraction, 0.001), 1)
  const large = ARC_SWEEP * (fraction - from) > 180 ? 1 : 0
  return `M ${point(ARC_START + ARC_SWEEP * from)} A ${String(radius)} ${String(radius)} 0 ${String(large)} 1 ${point(end)}`
}

interface GaugeProps {
  readonly size: number
  readonly stroke: number
  readonly fraction: number | null
  readonly track: string
  readonly fill: string
  /** The colour scale (planning#1412); without one the arc is `fill`. */
  readonly scale?: GaugeScale
  readonly children?: React.ReactNode
}

type GaugeFillProps = Pick<GaugeProps, 'size' | 'stroke'> & { readonly fraction: number; readonly fill: string }

/** The filled arc in the gauge's own ink, the path every gauge without a scale takes. */
function InkFill({ size, stroke, fraction, fill }: GaugeFillProps): React.JSX.Element {
  return <Path d={arcPath(size, stroke, fraction)} stroke={fill} strokeWidth={stroke} strokeLinecap="round" fill="none" />
}

function ScaledFill({ size, stroke, fraction, scale }: Omit<GaugeFillProps, 'fill'> & { readonly scale: GaugeScale }): React.JSX.Element {
  const { colors } = useTheme()
  if (scale.mode === 'value') {
    return <Path d={arcPath(size, stroke, fraction)} stroke={scaleColor(colors, scale, fraction)} strokeWidth={stroke} strokeLinecap="round" fill="none" />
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
            d={arcPath(size, stroke, to, from)}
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

function Gauge({ size, stroke, fraction, track, fill, scale, children }: GaugeProps): React.JSX.Element {
  return (
    <View style={[styles.gauge, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={arcPath(size, stroke, 1)} stroke={track} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        {fraction === null ? null : scale === undefined ? (
          <InkFill size={size} stroke={stroke} fraction={fraction} fill={fill} />
        ) : (
          <ScaledFill size={size} stroke={stroke} fraction={fraction} scale={scale} />
        )}
      </Svg>
      {children}
    </View>
  )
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
    ) : content.isGauge ? (
      <Gauge size={110} stroke={10} fraction={content.fraction} track={colors.border} fill={accent} scale={content.scale}>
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
    ) : (
      <View style={styles.rowCenter}>
        {content.isGauge ? (
          <Gauge size={96} stroke={9} fraction={content.fraction} track={colors.border} fill={accent} scale={content.scale}>
            <Text style={[styles.gaugeNumber, { color: text }]} numberOfLines={1}>{content.number}</Text>
          </Gauge>
        ) : icon(40, accent)}
        <View style={styles.grow}>
          <Text numberOfLines={2} style={[styles.title, { color: text }]}>{content.title}</Text>
          <Text numberOfLines={1} style={[styles.mediumLine, { color: muted }]}>{content.headline}</Text>
        </View>
      </View>
    )
  } else if (family === 'accessoryCircular') {
    body = content.isGauge ? (
      <Gauge size={64} stroke={5} fraction={content.fraction} track={colors.border} fill={colors.onPicture} scale={content.scale}>
        <Text style={[styles.gaugeNumber, { color: text }]} numberOfLines={1}>{content.number}</Text>
      </Gauge>
    ) : content.template === 'device-state' || content.isSnapshot ? (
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
        {content.fraction === null ? null : (
          <View style={[styles.bar, { backgroundColor: colors.border }]}>
            <View style={[styles.barFill, { backgroundColor: colors.onPicture, width: `${String(Math.round(content.fraction * 100))}%` }]} />
          </View>
        )}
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
        {content.isGauge || content.template === 'value' || content.isMulti ? (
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
