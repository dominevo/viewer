/** Sparkline — a tiny trend line for a series that may have holes (`null` = a gap, never `0`). No axes, no labels; give it an accessible `label`. */
import React, { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { useTheme } from '../../theme/theme-provider.js'
import type { ColorTokens } from '../../theme/tokens.js'
import { sparkFilled, sparkGeometry, type SparkSample } from './sparkline-model.js'

export type SparklineTone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'heat' | 'muted'

export interface SparklineProps {
  readonly samples: readonly SparkSample[]
  readonly label: string
  readonly width?: number
  readonly height?: number
  readonly tone?: SparklineTone
  /** As wide as the box it is in, from edge to edge (`width` is not read), with the area under the line filled. */
  readonly fill?: boolean
}

const STROKE = 1.5
const DOT = 2
/** The line of a filled trend, drawn large. */
const FILL_STROKE = 2.5
const AREA_OPACITY = 0.16

function toneColor(colors: ColorTokens, tone: SparklineTone): string {
  return tone === 'muted' ? colors.foregroundMuted : colors[tone]
}

export function Sparkline({ fill = false, ...props }: SparklineProps): React.JSX.Element {
  return fill ? <FilledSparkline {...props} /> : <SmallSparkline {...props} />
}

function FilledSparkline({ samples, label, height = 28, tone = 'primary' }: SparklineProps): React.JSX.Element {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const color = toneColor(colors, tone)
  const { runs, dots } = useMemo(() => sparkFilled(samples, width, height, FILL_STROKE), [samples, width, height])
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={[styles.filled, { height, minHeight: height }]} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      {width === 0 ? null : (
        <Svg width={width} height={height}>
          {runs.map(({ line, area }) => (
            <React.Fragment key={line}>
              <Path d={area} fill={color} fillOpacity={AREA_OPACITY} />
              <Path d={line} stroke={color} strokeWidth={FILL_STROKE} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </React.Fragment>
          ))}
          {dots.map((p) => (
            <Circle key={`${p.x}:${p.y}`} cx={p.x} cy={p.y} r={DOT} fill={color} />
          ))}
        </Svg>
      )}
    </View>
  )
}

function SmallSparkline({ samples, label, width = 96, height = 28, tone = 'primary' }: SparklineProps): React.JSX.Element {
  const { colors } = useTheme()
  const color = toneColor(colors, tone)
  const geo = useMemo(() => sparkGeometry(samples, width, height, DOT), [samples, width, height])
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height }}>
      <Svg width={width} height={height}>
        {geo.paths.map((d) => (
          <Path key={d} d={d} stroke={color} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        ))}
        {geo.dots.map((p) => (
          <Circle key={`${p.x}:${p.y}`} cx={p.x} cy={p.y} r={DOT} fill={color} />
        ))}
        {geo.last !== null ? <Circle cx={geo.last.x} cy={geo.last.y} r={DOT} fill={color} /> : null}
      </Svg>
    </View>
  )
}

const styles = StyleSheet.create({
  // Of a row too, where stretching is about the height; it gives way there to what is beside it. `minHeight`: not in a column.
  filled: { width: '100%', flexShrink: 1 },
})
