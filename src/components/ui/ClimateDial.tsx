/**
 * ClimateDial — the round control of a thermostat, as the hub's web card draws it (planning#1639, D1275): the track is always
 * grey, only the stretch from the room to the target has the colour, filled while the device works and an outline while it
 * waits; dry and fan-only are a thin line; a low and a high setpoint are a band with two handles.
 *
 * Only a finger put down on a handle moves it, so a scroll that starts on the dial sends nothing; the value is sent once,
 * when it is let go (`use-control-drag`). What is in the middle is the caller's.
 */
import React, { useState } from 'react'
import { Platform, StyleSheet, View, type LayoutChangeEvent, type ViewProps, type ViewStyle } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'

import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, withAlpha } from '../../theme/tokens.js'
import { adjustableProps } from './adjustable-props.js'
import { arcPath, bandWith, DIAL, dialDrawing, handleUnder, partOfArc, pointAt, valueUnder } from './climate-dial-model.js'
import type { SliderRange } from './slider-model.js'
import { useControlDrag, type TouchPlace } from './use-control-drag.js'

const TRACK = 10
const TRACK_ON_TILE = 0.25
/** What hollows the stretch of a device that waits. */
const CORE = 6
const RING = 3
const MARKER = 5
const HANDLE = 9
/** On the screen: a finger is wider than the handle. */
const REACH = 28
const SIZE = 220
/** The arc is open at the bottom: under its handles the drawing has nothing, and the box does not keep that room. */
const DRAWN = 128

export interface ClimateDialBand {
  readonly low: number
  readonly high: number
}

export type ClimateDialValue = { readonly kind: 'target'; readonly target: number } | ({ readonly kind: 'band' } & ClimateDialBand)

/** `works`: the stretch is filled. `waits`: an outline. `ring`: a thin line, towards no temperature. `off`: the grey track. */
export type ClimateDialActivity = 'works' | 'waits' | 'ring' | 'off'

export interface ClimateDialProps {
  /** What it sets, for a screen reader; `null` = steps beside it do the same, and the dial says nothing. A band is only read out. */
  readonly label: string | null
  readonly valueText: string
  /** `null` = no range is known: the track alone. */
  readonly range: SliderRange | null
  readonly current: number | null
  /** Not read when there is a band. */
  readonly target: number | null
  readonly band?: ClimateDialBand | null
  readonly activity: ClimateDialActivity
  /** The colour of the stretch, from the theme. */
  readonly color: string
  /** The colour it is drawn on, seen inside an outline and through the track; the page when absent. */
  readonly background?: string
  /** The handles are drawn and can be moved. */
  readonly movable?: boolean
  /** Each new value under the finger; `null` when the drag is over, sent or not. */
  readonly onPreview?: (value: ClimateDialValue | null) => void
  /** Once, at the release. */
  readonly onCommit?: (value: ClimateDialValue) => void
  readonly size?: number
  /** In the middle; takes no touch. */
  readonly children?: React.ReactNode
  readonly testID?: string
}

interface Handle {
  readonly end: 'target' | 'low' | 'high'
  readonly value: number
}

/** Where in the drawing the finger went down, and which handle it holds. */
interface Held extends TouchPlace {
  readonly end: Handle['end']
}

const sameValue = (a: ClimateDialValue, b: ClimateDialValue): boolean =>
  a.kind === 'target' ? b.kind === 'target' && a.target === b.target : b.kind === 'band' && a.low === b.low && a.high === b.high

export function ClimateDial({ label, valueText, range, current, target, band = null, activity, color, background, movable = false, onPreview, onCommit, size = SIZE, children, testID }: ClimateDialProps): React.JSX.Element {
  const { colors } = useTheme()
  const behind = background ?? colors.background
  // On a tile the grey of the page's borders is lost: a translucent one is seen on any colour.
  const track = background === undefined ? colors.border : withAlpha(colors.foregroundMuted, TRACK_ON_TILE)
  const [side, setSide] = useState(size)
  const [moved, setMoved] = useState<ClimateDialValue | null>(null)
  const ends: ClimateDialBand | null = band === null ? null : moved?.kind === 'band' ? moved : band
  const aim = moved?.kind === 'target' ? moved.target : target
  const handles: readonly Handle[] = ends !== null ? [{ end: 'low', value: ends.low }, { end: 'high', value: ends.high }] : aim === null ? [] : [{ end: 'target', value: aim }]
  const unit = DIAL.size / side

  const { handlers } = useControlDrag<Held, ClimateDialValue>({
    enabled: movable && range !== null,
    begin: (place) => {
      if (range === null) return null
      const [x, y] = [place.x * unit, place.y * unit]
      const at = handleUnder(x, y, handles.map((h) => partOfArc(h.value, range)), REACH * unit)
      const handle = at === null ? undefined : handles[at]
      return handle === undefined ? null : { x, y, end: handle.end }
    },
    // The finger is on the handle already: any movement is a drag.
    meaning: () => 'slide',
    under: ({ x, y, end }, dx, dy) => {
      const value = range === null ? 0 : valueUnder(x + dx * unit, y + dy * unit, range)
      if (end === 'target' || band === null || range === null) return { kind: 'target', target: value }
      return { kind: 'band', ...bandWith({ ...range, low: band.low, high: band.high }, end, value) }
    },
    same: sameValue,
    onPreview: (next) => {
      setMoved(next)
      onPreview?.(next)
    },
    onCommit: (value) => onCommit?.(value),
  })

  const { stretch, hollow, line, room } = dialDrawing({
    part: { current, dial: activity === 'ring' ? 'ring' : 'stretch', works: activity === 'works' },
    scale: range,
    aim,
    ends,
    coloured: activity !== 'off',
  })
  const roomAt = room === null ? null : pointAt(room)
  const said: ViewProps =
    label === null
      ? {}
      : band === null && range !== null
        ? adjustableProps({ ...range, label, valueText, value: target, shown: aim, disabled: !movable, onStep: (value) => onCommit?.({ kind: 'target', target: value }) })
        : { accessible: true, accessibilityRole: 'image', accessibilityLabel: `${label}, ${valueText}` }
  return (
    <View
      {...handlers}
      {...said}
      style={[styles.box, { width: size, height: (size * DRAWN) / DIAL.size }]}
      onLayout={({ nativeEvent }: LayoutChangeEvent) => setSide(nativeEvent.layout.width || size)}
      testID={testID}
    >
      <Svg width="100%" height="100%" viewBox={`0 0 ${DIAL.size} ${DRAWN}`} style={styles.inert}>
        <Path d={arcPath(0, 1) ?? ''} stroke={track} strokeWidth={TRACK} fill="none" />
        {line ? <Path d={arcPath(0, 1) ?? ''} stroke={color} strokeWidth={RING} fill="none" /> : null}
        {stretch === null ? null : <Path d={stretch} stroke={color} strokeWidth={TRACK} fill="none" />}
        {!hollow || stretch === null ? null : <Path d={stretch} stroke={behind} strokeWidth={CORE} fill="none" />}
        {roomAt === null ? null : <Circle cx={roomAt.x} cy={roomAt.y} r={MARKER} fill={behind} stroke={colors.foregroundMuted} strokeWidth={2} />}
        {range === null || !movable
          ? null
          : handles.map(({ end, value }) => {
              const at = pointAt(partOfArc(value, range))
              return <Circle key={end} cx={at.x} cy={at.y} r={HANDLE} fill={colors.onPicture} stroke={colors.border} strokeWidth={1} />
            })}
      </Svg>
      <View style={[styles.centre, styles.inert, { height: size }]}>{children}</View>
    </View>
  )
}

/** In a browser a drag selects no words. */
const WEB: ViewStyle & { readonly userSelect?: 'none' } = Platform.OS === 'web' ? { userSelect: 'none' } : {}

const styles = StyleSheet.create({
  box: { alignSelf: 'center', ...WEB },
  inert: { pointerEvents: 'none' },
  centre: { position: 'absolute', top: 0, right: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: SPACING.xs },
})
