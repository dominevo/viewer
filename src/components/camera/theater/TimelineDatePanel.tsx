/**
 * TimelineDatePanel — "go to" for recorded playback, as a panel that TAKES OVER
 * the timeline body: the kit's `DateTimePicker` (`mode="datetime"`) hosted in
 * the timeline's panel frame.
 *
 * The panel owns the two reads the picker draws: which days (so months) have
 * footage, over the picker's whole month strip in ONE ask
 * (`useDaysWithRecordings`), and the coverage of the staged day for the hour
 * histogram (`useRecordingAvailability`). Both are asked only while the panel
 * is open. A dot is the answer to "which day do I look at", so a read that
 * failed or is incomplete says so above the strips instead of drawing a month
 * that looks empty (`recording-days-status.ts`).
 *
 * Nothing seeks until the picker's one button: the parent maps the instant it
 * hands back (`onCommit`) to a seek.
 */
import React, { memo, useCallback, useMemo, useState } from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useConnection } from '../../../connection/ConnectionProvider.js'
import { useDaysWithRecordings, useRecordingAvailability } from '../../../data/use-recording.js'
import { startOfLocalDay, startOfNextLocalDay } from '../../../lib/local-day.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import type { TimelineScope } from '../../../timeline/timeline-scope-read.js'
import { DateTimePicker } from '../../ui/DateTimePicker.js'
import { resolveRecordingDaysStatus } from './recording-days-status.js'
import { TimelinePanelHost } from './TimelinePanelHost.js'
import { MONTHS_CHUNK, monthsBackCovering, olderChunkEmpty, rangeStartMs } from './timeline-date-range.js'

/** The "this month is incomplete" line. Its own testID because RNW hides style
 *  in class names: a muted notice and a danger one are not distinguishable from
 *  the DOM without one. */
export const RECORDING_DAYS_PARTIAL_TEST_ID = 'recording-days-partial'

export interface TimelineDatePanelProps {
  readonly scope: TimelineScope
  /** The day on show (local midnight). */
  readonly selectedDayMs: number
  /** The playhead: "Same time" keeps ITS time of day. */
  readonly referenceMs: number
  /** Current wall-clock — flags future days and hours. */
  readonly nowMs: number
  /** Go to this exact instant. */
  readonly onCommit: (epochMs: number) => void
  readonly onClose: () => void
}

export const TimelineDatePanel = memo(function TimelineDatePanel(props: TimelineDatePanelProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { state } = useConnection()
  const { scope, nowMs } = props

  const today = startOfLocalDay(nowMs)
  // One year of footage up front, a year further each time the strip is scrolled to its end; a
  // day older than that (`?at=`) asks for its own year at once.
  const [wantBack, setWantBack] = useState(MONTHS_CHUNK)
  const monthsBack = Math.max(wantBack, monthsBackCovering(today, props.selectedDayMs))
  const stripFrom = useMemo(() => rangeStartMs(today, monthsBack), [today, monthsBack])
  const stripTo = useMemo(() => startOfNextLocalDay(today), [today])
  const days = useDaysWithRecordings(scope, stripFrom, stripTo, true)

  // The day the hour histogram reads; the picker reports it as it is staged.
  const [stagedDayMs, setStagedDayMs] = useState(props.selectedDayMs)
  const coverage = useRecordingAvailability(scope, stagedDayMs, startOfNextLocalDay(stagedDayMs), true)

  const status = resolveRecordingDaysStatus({
    connected: state === 'connected',
    failed: days.isError,
    fetching: days.isFetching,
    unknownCameras: days.data?.unknownIds.length ?? 0,
  })
  // Never a dot or a dimmed month while the read is unanswered: `days.data` is
  // absent then, and a set inferred from nothing is the false claim. `partial`
  // keeps them — they came from cameras that ANSWERED.
  const answered = status === 'ready' || status === 'partial'
  const answeredDays = useMemo(
    () => (answered && days.data !== undefined ? new Set(days.data.days) : null),
    [answered, days.data],
  )
  // While a wider read is in flight the strip keeps the range that was answered: months beyond it
  // are not drawn (and so not dimmed) until the hub has said what they hold.
  const [settled, setSettled] = useState<{ readonly back: number; readonly days: ReadonlySet<number> } | null>(null)
  if (answeredDays !== null && (settled === null || settled.days !== answeredDays || settled.back !== monthsBack)) {
    setSettled({ back: monthsBack, days: answeredDays })
  }
  const shown = answeredDays !== null ? { back: monthsBack, days: answeredDays } : settled
  const footageDays = shown?.days ?? null
  const exhausted = shown !== null && olderChunkEmpty(shown.days, today, shown.back)
  const reachOldest = useCallback((): void => {
    if (shown === null || exhausted) return
    setWantBack(shown.back + MONTHS_CHUNK)
  }, [shown, exhausted])

  return (
    <TimelinePanelHost title={t('v2.theater.selectDate')} onClose={props.onClose} sheetSurface>
      <DateTimePicker
        mode="datetime"
        dayMs={props.selectedDayMs}
        referenceMs={props.referenceMs}
        nowMs={nowMs}
        footageDays={footageDays}
        monthsBack={shown?.back ?? monthsBack}
        onReachOldest={reachOldest}
        coverage={coverage.data?.ranges ?? null}
        onStageDay={setStagedDayMs}
        loading={status === 'loading'}
        onCommit={(epoch) => {
          if (epoch !== null) props.onCommit(epoch)
        }}
        notice={
          <>
            {/* The month could not be READ. Said out loud: the dots are the only
                thing that distinguishes a day with footage from one without, so
                a strip that quietly drops them has told the operator it is empty.
                Not a retry chip — React Query already retried, and reopening the
                panel refetches. */}
            {status === 'failed' ? (
              <Text style={[styles.fault, { color: colors.danger }]}>{t('v2.theater.recordingDaysFailed')}</Text>
            ) : null}
            {/* Some cameras answered, some could not: the dots are REAL but
                INCOMPLETE. Muted, not danger — nothing failed, nothing to retry. */}
            {status === 'partial' ? (
              <Text
                testID={RECORDING_DAYS_PARTIAL_TEST_ID}
                style={[styles.fault, { color: colors.foregroundMuted }]}
              >
                {t('v2.theater.recordingDaysPartial')}
              </Text>
            ) : null}
          </>
        }
      />
    </TimelinePanelHost>
  )
})

const styles = StyleSheet.create({
  fault: { fontSize: 11, fontWeight: '600', paddingBottom: SPACING.xs },
})
