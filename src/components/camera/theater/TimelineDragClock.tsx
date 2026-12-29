/**
 * TimelineDragClock — HH:MM:SS on the playhead while a hand drags the list, in the hour column in place of the dot
 * (`TimelineCursorLayers`). It renders by itself: see `timeline-drag-clock.ts`.
 */
import React from 'react'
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
  dragClockLabel,
  useDragClock,
  type DragClock,
} from '../../../timeline/timeline-drag-clock.js'

export const DRAG_CLOCK_TEST_ID = 'timeline-drag-clock'

export interface TimelineDragClockProps {
  readonly cursor: TimelineCursor
  readonly clock: DragClock
}

export function TimelineDragClock({ cursor, clock }: TimelineDragClockProps): React.JSX.Element | null {
  const { colors } = useTheme()
  const locale = useDateLocale()
  const color = useCursorColor(cursor)
  const second = useDragClock(clock, (reading) => reading?.second ?? null)
  if (second === null) return null
  return (
    <View testID={DRAG_CLOCK_TEST_ID} pointerEvents="none" style={[styles.clock, { backgroundColor: color }]}>
      {/* The box has the width of the hour column: larger system text would not fit in it. */}
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.text, { color: colors.primaryOn }]}>
        {dragClockLabel(second, locale)}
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
