/** Sparkline — a tiny trend line for a series that may have holes (`null` = a gap, never `0`). No axes, no labels; give it an accessible `label`. */
import React, { useMemo } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { useTheme } from '../../theme/theme-provider.js'
import type { ColorTokens } from '../../theme/tokens.js'
import { sparkGeometry, type SparkSample } from './sparkline-model.js'

export type SparklineTone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'muted'

export interface SparklineProps {
  readonly samples: readonly SparkSample[]
  readonly label: string
  readonly width?: number
  readonly height?: number
  readonly tone?: SparklineTone
}

const STROKE = 1.5
const DOT = 2

function toneColor(colors: ColorTokens, tone: SparklineTone): string {
  return tone === 'muted' ? colors.foregroundMuted : colors[tone]
}

export function Sparkline({ samples, label, width = 96, height = 28, tone = 'primary' }: SparklineProps): React.JSX.Element {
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
