/**
 * The lock-screen calendar widget as it is written with one choice of lines (planning#1729), on the ground the widget
 * designer previews a lock-screen design on. It draws the person's own next events of the calendars ticked, the hub's
 * and the iPhone's own together (`lockAgenda`), and sample events only when there is none to draw: nothing ticked,
 * nothing coming up, or no source that answered. A source that did not answer never hides the other. The caption says
 * which, and a sample is always called one. The rows are decided by `lockRows`, the sizes are `LINES`: both repeat
 * `DrawSchedule` in `modules/push-kit/ios/Core/WidgetSchedule.swift`, and `ScheduleLeaf.swift` is what this draws like.
 */
import React, { useMemo, useState } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useDateLocale } from '../../lib/date-locale.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'
import { PreviewFace, stageScale } from '../designer/create/PreviewStage.js'
import { previewSize } from '../designer/WidgetFamilyPreview.js'
import { lockAgenda, type AgendaWords, type LockAgenda } from './lock-calendar-agenda.js'
import { LEAST_TIME_SCALE, LINES, lockRows, timeColumn, timePoints, type LockCalendarLines } from './lock-calendar-model.js'
import { ownEvents, type LockPreviewEvents } from './lock-calendar-sources.js'

/** The widget's size on a current phone, when the designer's table does not say. */
const FALLBACK_SIZE = { width: 172, height: 76 } as const
/** Before the face has measured itself: the narrowest phone's page. */
const FIRST_WIDTH = 280
/** The face's own padding on each side, which the widget does not draw into. */
const FACE_INSET = 12
const TIME_GAP = 4
/** `DrawSchedule.timeOpacity` and `.laterOpacity`. */
const TIME_OPACITY = 0.8
const LATER_OPACITY = 0.75

/**
 * What the preview draws and the sentence under it. `loading` draws no row: a ticked source has not said yet.
 * `ownHubOnly` and `samplePhone` are a binary built before the app could read the phone's events; `ownNoPhone` and
 * `samplePhoneFailed` a read of the phone that failed; `ownNoHub` and `sampleOffline` a hub that did not answer.
 */
export type PreviewShown =
  | 'own'
  | 'ownHubOnly'
  | 'ownNoPhone'
  | 'ownNoHub'
  | 'loading'
  | 'sample'
  | 'samplePhone'
  | 'samplePhoneFailed'
  | 'sampleEmpty'
  | 'sampleOffline'

const CAPTION: Readonly<Record<PreviewShown, string>> = {
  own: 'v2.widgets.lock.preview.own',
  ownHubOnly: 'v2.widgets.lock.preview.ownHubOnly',
  ownNoPhone: 'v2.widgets.lock.preview.ownNoPhone',
  ownNoHub: 'v2.widgets.lock.preview.ownNoHub',
  loading: 'v2.widgets.lock.preview.loading',
  sample: 'v2.widgets.lock.preview.sample',
  samplePhone: 'v2.widgets.lock.preview.samplePhone',
  samplePhoneFailed: 'v2.widgets.lock.preview.samplePhoneFailed',
  sampleEmpty: 'v2.widgets.lock.preview.sampleEmpty',
  sampleOffline: 'v2.widgets.lock.preview.sampleOffline',
}

/** Which of them it is. `agenda` is the person's own, of the sources that answered; null when none did. */
export function previewShown(events: LockPreviewEvents, agenda: LockAgenda | null): PreviewShown {
  const { hub, phone } = events
  if (hub.kind === 'loading' || phone.kind === 'loading') return 'loading'
  if (agenda !== null && (agenda.timed.length > 0 || agenda.allDay.length > 0)) {
    if (phone.kind === 'unsupported') return 'ownHubOnly'
    if (phone.kind === 'unreachable') return 'ownNoPhone'
    return hub.kind === 'unreachable' ? 'ownNoHub' : 'own'
  }
  if (hub.kind === 'unreachable') return 'sampleOffline'
  if (phone.kind === 'unsupported') return 'samplePhone'
  if (phone.kind === 'unreachable') return 'samplePhoneFailed'
  return hub.kind === 'none' && phone.kind === 'none' ? 'sample' : 'sampleEmpty'
}

const DRAWS_OWN: ReadonlySet<PreviewShown> = new Set<PreviewShown>(['own', 'ownHubOnly', 'ownNoPhone', 'ownNoHub'])

export interface LockCalendarPreviewProps {
  readonly lines: LockCalendarLines
  readonly events: LockPreviewEvents
  /** The moment the events are read from: what runs then is written "now". */
  readonly nowMs: number
}

export function LockCalendarPreview({ lines, events, nowMs }: LockCalendarPreviewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const locale = useDateLocale()
  const [measured, setMeasured] = useState<number | null>(null)
  const size = previewSize('lock', 'accessoryRectangular') ?? FALLBACK_SIZE
  const { points, rows: slots } = LINES[lines]

  const words = useMemo<AgendaWords>(() => {
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' })
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
    return { now: t('v2.widgets.lock.words.now'), today: t('v2.widgets.lock.words.today'), time: (ms) => clock.format(ms), weekday: (ms) => weekday.format(ms) }
  }, [t, locale])
  const own = useMemo(() => {
    const given = ownEvents(events)
    return given === null ? null : lockAgenda(given, nowMs, words)
  }, [events, nowMs, words])
  const shown = previewShown(events, own)
  const rows = useMemo(() => {
    if (shown === 'loading') return []
    if (own !== null && DRAWS_OWN.has(shown)) return lockRows(own.timed, own.allDay, lines, words.today)
    const at = (hour: number, minute: number): string => words.time(new Date(2027, 0, 4, hour, minute).getTime())
    const timed = [
      { time: words.now, title: t('v2.widgets.lock.sample.first'), now: true, later: false },
      { time: at(16, 15), title: t('v2.widgets.lock.sample.second'), now: false, later: false },
      { time: at(18, 30), title: t('v2.widgets.lock.sample.third'), now: false, later: false },
    ]
    return lockRows(timed, [t('v2.widgets.lock.sample.allDay'), t('v2.widgets.lock.sample.allDayOther')], lines, words.today)
  }, [shown, own, lines, words, t])

  const scale = stageScale(size, (measured ?? FIRST_WIDTH) - FACE_INSET * 2, size.height * 2)
  const timeWidth = timeColumn(rows, points)
  const ink = { color: colors.onPicture, fontSize: points }
  // The column is the widget's, measured for the phone's own font, where a time that is still too wide is written smaller
  // as the widget does. A browser's font is a little wider and cannot shrink: there the column gives way, never the time.
  const timeBox = Platform.OS === 'web' ? { minWidth: timeWidth } : { width: timeWidth }
  return (
    <View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)} testID="lock-calendar-preview">
      <PreviewFace caption={t(CAPTION[shown])} testID={`lock-calendar-preview-${lines}`}>
        <View style={{ width: size.width * scale, height: size.height * scale }} testID={`lock-calendar-preview-${shown}`}>
          <View style={[styles.widget, size, { transform: [{ scale }] }]} accessible accessibilityRole="image" accessibilityLabel={rows.map((row) => `${row.time} ${row.title}`).join(', ')}>
            {rows.map((row, index) => (
              <View key={index} style={[styles.row, { height: size.height / slots, opacity: row.later ? LATER_OPACITY : 1 }]}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={LEAST_TIME_SCALE}
                  style={[styles.time, ink, row.now && styles.strong, timeBox, { fontSize: timePoints(row.time, points, timeWidth) }]}
                >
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
  // Neither the time nor the count gives way: the title is what is cut.
  time: { flexShrink: 0, fontWeight: TYPOGRAPHY.weight.regular, opacity: TIME_OPACITY, fontVariant: ['tabular-nums'] },
  title: { flexShrink: 1, fontWeight: TYPOGRAPHY.weight.medium },
  count: { flexShrink: 0, fontWeight: TYPOGRAPHY.weight.medium, fontVariant: ['tabular-nums'] },
  strong: { fontWeight: TYPOGRAPHY.weight.bold },
})
