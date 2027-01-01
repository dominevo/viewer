/**
 * The lock-screen calendar widget as it is written with one choice of lines (planning#1729), on the ground the widget
 * designer previews a lock-screen design on. The rows are decided by `lockRows`, the sizes are `LINES`: both repeat
 * `DrawSchedule` in `modules/push-kit/ios/Core/WidgetSchedule.swift`, and `ScheduleLeaf.swift` is what this draws like.
 * The events are samples, in the person's language and clock.
 */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'
import { PreviewFace, stageScale } from '../designer/create/PreviewStage.js'
import { previewSize } from '../designer/WidgetFamilyPreview.js'
import { LINES, lockRows, type LockAppointment, type LockCalendarLines, type LockRow } from './lock-calendar-model.js'

/** The widget's size on a current phone, when the designer's table does not say. */
const FALLBACK_SIZE = { width: 172, height: 76 } as const
/** Before the face has measured itself: the narrowest phone's page. */
const FIRST_WIDTH = 280
/** The face's own padding on each side, which the widget does not draw into. */
const FACE_INSET = 12
const TIME_GAP = 4
/** `DrawSchedule.clockEms`, `.widestTime`, `.timeOpacity` and `.laterOpacity`. */
const CLOCK_EMS = 2.72
const WIDEST_TIME = 59
const TIME_OPACITY = 0.8
const LATER_OPACITY = 0.75

/** `DrawSchedule.ems`: the width of a time in sizes of its text. */
function ems(time: string): number {
  return [...time].reduce((sum, letter) => sum + (/\d/.test(letter) ? 0.62 : /[\s\p{P}]/u.test(letter) ? 0.24 : /\p{Lu}/u.test(letter) ? 0.78 : 0.6), 0)
}

export function timeColumn(rows: readonly LockRow[], points: number): number {
  return Math.min(WIDEST_TIME, points * Math.max(CLOCK_EMS, ...rows.map((row) => ems(row.time))))
}

function clock(language: string, hour: number, minute: number): string {
  return new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(new Date(2027, 0, 4, hour, minute))
}

export interface LockCalendarPreviewProps {
  readonly lines: LockCalendarLines
}

export function LockCalendarPreview({ lines }: LockCalendarPreviewProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const [measured, setMeasured] = useState<number | null>(null)
  const size = previewSize('lock', 'accessoryRectangular') ?? FALLBACK_SIZE
  const { points, rows: slots } = LINES[lines]
  const rows = useMemo(() => {
    const timed: readonly LockAppointment[] = [
      { time: t('v2.widgets.lock.sample.now'), title: t('v2.widgets.lock.sample.first'), now: true, later: false },
      { time: clock(i18n.language, 16, 15), title: t('v2.widgets.lock.sample.second'), now: false, later: false },
      { time: clock(i18n.language, 18, 30), title: t('v2.widgets.lock.sample.third'), now: false, later: false },
    ]
    return lockRows(timed, [t('v2.widgets.lock.sample.allDay'), t('v2.widgets.lock.sample.allDayOther')], lines, t('v2.widgets.lock.sample.today'))
  }, [t, i18n.language, lines])
  const scale = stageScale(size, (measured ?? FIRST_WIDTH) - FACE_INSET * 2, size.height * 2)
  const timeWidth = timeColumn(rows, points)
  const ink = { color: colors.onPicture, fontSize: points }
  return (
    <View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} testID="lock-calendar-preview">
      <PreviewFace caption={t('v2.widgets.lock.previewNote')} testID={`lock-calendar-preview-${lines}`}>
        <View style={{ width: size.width * scale, height: size.height * scale }}>
          <View style={[styles.widget, size, { transform: [{ scale }] }]} accessible accessibilityRole="image" accessibilityLabel={rows.map((row) => `${row.time} ${row.title}`).join(', ')}>
            {rows.map((row, index) => (
              <View key={index} style={[styles.row, { height: size.height / slots, opacity: row.later ? LATER_OPACITY : 1 }]}>
                <Text numberOfLines={1} style={[styles.time, ink, row.now && styles.strong, { width: timeWidth }]}>
                  {row.time}
                </Text>
                <Text numberOfLines={1} style={[styles.title, ink, row.now && styles.strong]}>
                  {row.title}
                </Text>
                {row.more > 0 ? <Text style={[styles.count, ink]}>{`+${row.more}`}</Text> : null}
              </View>
            ))}
          </View>
        </View>
      </PreviewFace>
    </View>
  )
}

const styles = StyleSheet.create({
  widget: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  row: { flexDirection: 'row', alignItems: 'center', gap: TIME_GAP },
  time: { fontWeight: TYPOGRAPHY.weight.regular, opacity: TIME_OPACITY, fontVariant: ['tabular-nums'] },
  title: { flexShrink: 1, fontWeight: TYPOGRAPHY.weight.medium },
  count: { fontWeight: TYPOGRAPHY.weight.medium, fontVariant: ['tabular-nums'] },
  strong: { fontWeight: TYPOGRAPHY.weight.bold },
})
