/**
 * The drawing of one series over a period: a line (with the period before behind it), bars, or the states as a lane. A finger
 * on it reads the value there; scrolling still wins.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import Svg, { Line, Path, Rect } from 'react-native-svg'

import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, type ColorTokens } from '../../../theme/tokens.js'
import type { Drawing, LinePoint } from './chart-data.js'
import { linePaths, scaleOf, type Box } from './chart-geometry.js'
import { ticksOf, type TimeWindow } from './chart-window.js'

const PLOT_HEIGHT = 72
const LANE_HEIGHT = 28
const STROKE = 2
const PAD = 3
const BAR_SHARE = 0.7
const TICK_WIDTH = 56

export interface ChartPlotProps {
  readonly drawing: Drawing
  /** The period before, moved over this one; drawn behind a line only. */
  readonly behind: readonly LinePoint[] | null
  readonly window: TimeWindow
  readonly ink: string
  /** The colour of a state of a lane; `null` = the bare track. */
  readonly inkOf: (state: string) => string | null
  readonly language: string
  /** Under the finger: an instant of the window, or nowhere. */
  readonly at: number | null
  readonly onAt: (at: number | null) => void
  readonly ticks: boolean
  readonly label: string
  readonly testID?: string
}

export function ChartPlot({ drawing, behind, window, ink, inkOf, language, at, onAt, ticks, label, testID }: ChartPlotProps): React.JSX.Element {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const span = window.to - window.from
  const height = drawing.kind === 'states' ? LANE_HEIGHT : PLOT_HEIGHT
  const read = ({ nativeEvent }: GestureResponderEvent): void => {
    if (width > 0) onAt(window.from + Math.min(1, Math.max(0, nativeEvent.locationX / width)) * span)
  }
  const cursor = at === null ? null : ((at - window.from) / span) * width
  return (
    <View style={styles.plot}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        testID={testID}
        style={[{ height }, drawing.kind === 'states' ? [styles.lane, { backgroundColor: colors.surfaceHover }] : null]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={read}
        onResponderMove={read}
        onResponderRelease={() => onAt(null)}
        onResponderTerminate={() => onAt(null)}
      >
        {/* The finger is measured on the box, not on whichever shape is under it. */}
        <View pointerEvents="none">
          <Svg width={width} height={height}>
            <Shapes drawing={drawing} behind={behind} window={window} ink={ink} inkOf={inkOf} box={{ width, height, pad: PAD }} colors={colors} />
            {cursor === null ? null : <Line x1={cursor} x2={cursor} y1={0} y2={height} stroke={colors.foreground} strokeWidth={1} />}
          </Svg>
        </View>
      </View>
      {ticks ? <Ticks window={window} width={width} language={language} /> : null}
    </View>
  )
}

function Shapes({ drawing, behind, window, ink, inkOf, box, colors }: Pick<ChartPlotProps, 'drawing' | 'behind' | 'window' | 'ink' | 'inkOf'> & { readonly box: Box; readonly colors: ColorTokens }): React.JSX.Element {
  const x = (t: number): number => ((t - window.from) / (window.to - window.from)) * box.width
  if (drawing.kind === 'states') {
    return (
      <>
        {drawing.segments.map((s) => {
          const fill = inkOf(s.state)
          return fill === null ? null : <Rect key={s.from} x={x(s.from)} y={0} width={Math.max(1, x(s.to) - x(s.from))} height={box.height} fill={fill} />
        })}
      </>
    )
  }
  if (drawing.kind === 'bars') {
    const top = Math.max(0, ...drawing.bars.map((b) => b.v ?? 0))
    return (
      <>
        {drawing.bars.map((b) => {
          if (b.v === null) return null
          const tall = top === 0 ? 1 : Math.max(1, (b.v / top) * (box.height - PAD))
          const wide = (x(b.to) - x(b.from)) * BAR_SHARE
          return <Rect key={b.from} x={x(b.from) + (wide * (1 - BAR_SHARE)) / 2} y={box.height - tall} width={wide} height={tall} rx={1} fill={ink} />
        })}
      </>
    )
  }
  const scale = scaleOf(drawing.points, behind ?? [])
  if (scale === null) return <></>
  const path = (d: string, stroke: string): React.JSX.Element => <Path key={`${stroke}${d}`} d={d} stroke={stroke} strokeWidth={STROKE} strokeLinecap="round" strokeLinejoin="round" fill="none" />
  return (
    <>
      {behind === null ? null : linePaths(behind, window, scale, box).map((d) => path(d, colors.foregroundSubtle))}
      {linePaths(drawing.points, window, scale, box).map((d) => path(d, ink))}
    </>
  )
}

function Ticks({ window, width, language }: { readonly window: TimeWindow; readonly width: number; readonly language: string }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.ticks} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {width === 0
        ? null
        : ticksOf(window, language).map((tick) => {
            // A label at an edge stays inside the card.
            const left = Math.min(width - TICK_WIDTH, Math.max(0, tick.at * width - TICK_WIDTH / 2))
            const edge = left === 0 ? 'left' : left === width - TICK_WIDTH ? 'right' : 'center'
            return (
              <Text key={tick.at} numberOfLines={1} style={[styles.tick, TABULAR, { left, textAlign: edge, color: colors.foregroundMuted }]}>
                {tick.label}
              </Text>
            )
          })}
    </View>
  )
}

const styles = StyleSheet.create({
  plot: { gap: SPACING.md },
  lane: { borderRadius: RADIUS.md, overflow: 'hidden' },
  ticks: { height: 18 },
  tick: { position: 'absolute', width: TICK_WIDTH, fontSize: TYPOGRAPHY.size.sm },
})
