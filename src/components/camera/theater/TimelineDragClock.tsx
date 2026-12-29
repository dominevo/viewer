/**
 * TimelineDragClock — HH:MM:SS on the playhead while a hand drags the list, in the hour column in place of the dot
 * (`TimelineCursorLayers`). Only the reading below renders while the time runs: see `timeline-drag-clock.ts`.
 */
import React, { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { useDateLocale } from '../../../lib/date-locale.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, TABULAR, TYPOGRAPHY } from '../../../theme/tokens.js'
import type { TimelineCursor } from './timeline-cursor.js'
import { useCursorColor } from './TimelineCursorLayers.js'
import {
  DRAG_CLOCK_HEIGHT_PX,
  DRAG_CLOCK_LEFT_PX,
  DRAG_CLOCK_WIDTH_PX,
  dragClockFormat,
  dragClockLabel,
  useDragClock,
  type DragClock,
} from '../../../timeline/timeline-drag-clock.js'

export const DRAG_CLOCK_TEST_ID = 'timeline-drag-clock'

export interface TimelineDragClockProps {
  readonly cursor: TimelineCursor
  readonly clock: DragClock
}

export function TimelineDragClock({ cursor, clock }: TimelineDragClockProps): React.JSX.Element {
  const { colors } = useTheme()
  const locale = useDateLocale()
  const format = useMemo(() => dragClockFormat(locale), [locale])
  const color = useCursorColor(cursor)
  return <Reading clock={clock} format={format} color={color} ink={colors.primaryOn} />
}

interface ReadingProps {
  readonly clock: DragClock
  readonly format: Intl.DateTimeFormat
  readonly color: string
  readonly ink: string
}

function Reading({ clock, format, color, ink }: ReadingProps): React.JSX.Element | null {
  const second = useDragClock(clock, (reading) => reading?.second ?? null)
  if (second === null) return null
  return (
    <View testID={DRAG_CLOCK_TEST_ID} pointerEvents="none" style={[styles.clock, { backgroundColor: color }]}>
      {/* The box has the width of the hour column: larger system text would not fit in it. */}
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.text, { color: ink }]}>
        {dragClockLabel(format, second)}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  clock: {
    position: 'absolute',
    left: DRAG_CLOCK_LEFT_PX,
    top: -DRAG_CLOCK_HEIGHT_PX / 2,
    width: DRAG_CLOCK_WIDTH_PX,
    height: DRAG_CLOCK_HEIGHT_PX,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...TABULAR,
    fontSize: 10,
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: -0.35,
  },
})
