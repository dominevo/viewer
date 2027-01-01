/**
 * DateTimePicker — THE date (and time) picker of the viewer: the camera page's
 * "go to" and the Library's date filter are this one component
 * (planning#965; `mode="datetime"` and `mode="date"`).
 *
 * Top to bottom:
 *   1. a month strip, newest first (the year only when it differs); a month the
 *      footage answer says is empty is dimmed and disabled;
 *   2. the day strip of the chosen month, newest first, a dot where there is
 *      footage;
 *   3. (datetime) the time: "Same time · 14:32" — the playhead's time of day —
 *      or "Choose": an hourly footage histogram plus ±5 minute steppers, hours
 *      after now disabled;
 *   4. ONE button that says where it goes: "Go to Yesterday 07:15".
 *
 * Nothing leaves the picker until that button. Footage is an input: the caller
 * passes the viewer's own recording-days answer (`null` = not answered, which
 * dims and dots nothing) and the staged day's coverage; `onStageDay` tells the
 * caller which day the histogram needs. Pure rules: `date-time-picker-model.ts`.
 */
import React, { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useDateLocale } from '../../lib/date-locale.js'
import { startOfLocalDay } from '../../lib/local-day.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../../theme/tokens.js'
import type { TimeRange } from '../../timeline/coverage.js'
import { Button } from './Button.js'
import { SectionLabel } from './SectionLabel.js'
import { SegmentedControl } from './SegmentedControl.js'
import { SheetHeader } from './SheetHeader.js'
import { SheetModal } from './SheetModal.js'
import {
  STEP_MINUTES,
  buildDayStrip,
  buildHourItems,
  buildMonthStrip,
  clampMinutes,
  commitSummary,
  formatClock,
  maxMinutesFor,
  minutesOf,
  reachedStripEnd,
  resolveCommitEpoch,
  type TimeChoice,
} from './date-time-picker-model.js'

export interface DateTimePickerProps {
  /** `date`: a day (the Library). `datetime`: a day and a time (the camera timeline). */
  readonly mode: 'date' | 'datetime'
  /** The day on show (a local midnight), or `null` for "all dates" (`allDates`). */
  readonly dayMs: number | null
  /** The playhead: "Same time" is ITS time of day, and its month opens first. */
  readonly referenceMs: number
  readonly nowMs: number
  /** Local midnights with footage; `null` = not answered (nothing dimmed, no dots). */
  readonly footageDays: ReadonlySet<number> | null
  /** Coverage of the staged day for the hour histogram; `null` = not answered. */
  readonly coverage?: readonly TimeRange[] | null
  /** The staged day changed: the caller reads coverage for it. */
  readonly onStageDay?: (dayMs: number) => void
  /** How far the month strip reaches (default 12). */
  readonly monthsBack?: number
  /** The month strip was scrolled to its oldest month: the host may read further back. */
  readonly onReachOldest?: () => void
  /** A spinner over the strips while the footage answer loads. */
  readonly loading?: boolean
  /** A line above the strips (a failed or partial footage read). */
  readonly notice?: ReactNode
  /** A page that can show every day: an "All dates" choice that commits `null`. */
  readonly allDates?: { readonly label: string }
  /** Commit: the exact instant (`datetime`), the day's midnight (`date`), or `null` for all dates. */
  readonly onCommit: (epochMs: number | null) => void
  readonly testID?: string
}

const PILL_HEIGHT = 40
const DAY_WIDTH = 58
const DAY_HEIGHT = 64
const DOT = 5
const HISTOGRAM_HEIGHT = 48
const HISTOGRAM_MIN_BAR = 6
const STEP_BUTTON_WIDTH = 64
const STEP_BUTTON_HEIGHT = 44
const CLOCK_WIDTH = 110
const CLOCK_SIZE = 34
const HOUR_TICKS = [0, 6, 12, 18, 24] as const

export const DateTimePicker = memo(function DateTimePicker(props: DateTimePickerProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const locale = useDateLocale()
  const { mode, nowMs, referenceMs, footageDays, onStageDay } = props
  const labels = useMemo(
    () => ({ today: t('v2.calendar.today'), yesterday: t('v2.calendar.yesterday') }),
    [t],
  )

  const initialDay = props.dayMs ?? startOfLocalDay(nowMs)
  const [dayMs, setDayMs] = useState<number | null>(props.dayMs)
  const stagedDay = dayMs ?? initialDay
  const [monthStartMs, setMonthStartMs] = useState(() => {
    const d = new Date(initialDay)
    return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0).getTime()
  })
  const [time, setTime] = useState<TimeChoice>({ kind: 'same' })

  const months = useMemo(
    () =>
      buildMonthStrip({
        nowMs,
        locale,
        footageDays,
        ...(props.monthsBack !== undefined ? { monthsBack: props.monthsBack } : {}),
        includeMs: initialDay,
      }),
    [nowMs, locale, footageDays, props.monthsBack, initialDay],
  )
  const days = useMemo(
    () => buildDayStrip({ monthStartMs, nowMs, locale, footageDays, labels }),
    [monthStartMs, nowMs, locale, footageDays, labels],
  )
  const hours = useMemo(
    () => buildHourItems(stagedDay, nowMs, props.coverage ?? null),
    [stagedDay, nowMs, props.coverage],
  )

  const stageDay = useCallback(
    (next: number) => {
      setDayMs(next)
      onStageDay?.(next)
    },
    [onStageDay],
  )
  const pickMonth = useCallback(
    (startMs: number) => {
      setMonthStartMs(startMs)
      const newest = buildDayStrip({ monthStartMs: startMs, nowMs, locale, footageDays, labels })[0]
      if (newest !== undefined) stageDay(newest.dayMs)
    },
    [nowMs, locale, footageDays, labels, stageDay],
  )

  const maxMinutes = maxMinutesFor(stagedDay, nowMs)
  const customMinutes = time.kind === 'custom' ? clampMinutes(time.minutes, stagedDay, nowMs) : 0
  const startCustom = (): void =>
    setTime({ kind: 'custom', minutes: clampMinutes(minutesOf(referenceMs), stagedDay, nowMs) })
  const step = (delta: number): void =>
    setTime({ kind: 'custom', minutes: clampMinutes(customMinutes + delta, stagedDay, nowMs) })

  const sameClock = formatClock(minutesOf(resolveCommitEpoch({ dayMs: stagedDay, nowMs, referenceMs, time: { kind: 'same' } })))
  const summary =
    dayMs === null
      ? (props.allDates?.label ?? '')
      : commitSummary({ mode, dayMs, nowMs, referenceMs, time, locale, labels })
  const commit = (): void => {
    if (dayMs === null) {
      props.onCommit(null)
      return
    }
    props.onCommit(mode === 'date' ? dayMs : resolveCommitEpoch({ dayMs, nowMs, referenceMs, time }))
  }

  const pill = (on: boolean, off: boolean): object => ({
    borderColor: on ? colors.primary : colors.border,
    backgroundColor: on ? colors.primary : 'transparent',
    opacity: off ? 0.4 : 1,
  })

  return (
    <View style={styles.root} testID={props.testID}>
      {props.notice}
      {props.allDates !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: dayMs === null }}
          onPress={() => setDayMs(null)}
          style={[styles.allDates, pill(dayMs === null, false)]}
          testID="datetime-all-dates"
        >
          <Text style={[styles.pillText, { color: dayMs === null ? colors.primaryForeground : colors.primary }]}>
            {props.allDates.label}
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.block}>
        <SectionLabel inset>{t('v2.calendar.month')}</SectionLabel>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
          scrollEventThrottle={64}
          onScroll={(e) => {
            const n = e.nativeEvent
            if (reachedStripEnd(n.contentOffset.x, n.layoutMeasurement.width, n.contentSize.width)) {
              props.onReachOldest?.()
            }
          }}
          testID="datetime-month-strip"
        >
          {months.map((m) => {
            const on = dayMs !== null && m.monthStartMs === monthStartMs
            return (
              <Pressable
                key={m.monthStartMs}
                accessibilityRole="radio"
                accessibilityLabel={m.ariaLabel}
                accessibilityState={{ selected: on, disabled: m.disabled }}
                disabled={m.disabled}
                onPress={() => pickMonth(m.monthStartMs)}
                style={[styles.monthPill, pill(on, m.disabled)]}
              >
                <Text style={[styles.pillText, { color: on ? colors.primaryForeground : colors.foreground }]}>
                  {m.label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      </View>

      <View style={styles.block}>
        <SectionLabel inset>{t('v2.calendar.day')}</SectionLabel>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
          {days.map((d) => {
            const on = d.dayMs === dayMs
            return (
              <Pressable
                key={d.dayMs}
                accessibilityRole="radio"
                accessibilityLabel={d.ariaLabel}
                accessibilityState={{ selected: on }}
                onPress={() => stageDay(d.dayMs)}
                style={[styles.dayPill, pill(on, false)]}
              >
                <Text style={[styles.dayCaption, { color: on ? colors.primaryForeground : colors.foreground }]}>
                  {d.caption}
                </Text>
                <Text style={[styles.dayNumber, { color: on ? colors.primaryForeground : colors.foregroundMuted }]}>
                  {d.dayOfMonth}
                </Text>
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: d.hasFootage ? (on ? colors.primaryForeground : colors.primary) : 'transparent' },
                  ]}
                />
              </Pressable>
            )
          })}
        </ScrollView>
        {props.loading === true ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="datetime-loading">
            <View style={styles.loadingInner}>
              <ActivityIndicator color={colors.foregroundMuted} />
            </View>
          </View>
        ) : null}
      </View>

      {mode === 'datetime' ? (
        <View style={styles.timeBlock}>
          <SectionLabel>{t('v2.calendar.time')}</SectionLabel>
          <SegmentedControl
            options={[
              { value: 'same', label: `${t('v2.calendar.sameTime')} · ${sameClock}` },
              { value: 'custom', label: t('v2.calendar.chooseTime') },
            ]}
            value={time.kind}
            onChange={(v) => (v === 'same' ? setTime({ kind: 'same' }) : startCustom())}
          />
          {time.kind === 'custom' ? (
            <>
              <View style={styles.histogram} accessibilityRole="radiogroup" accessibilityLabel={t('v2.calendar.hour')}>
                {hours.map((h) => {
                  const on = Math.floor(customMinutes / 60) === h.hour
                  return (
                    <Pressable
                      key={h.hour}
                      accessibilityRole="radio"
                      accessibilityLabel={formatClock(h.hour * 60)}
                      accessibilityState={{ selected: on, disabled: h.disabled }}
                      disabled={h.disabled}
                      onPress={() => setTime({ kind: 'custom', minutes: h.hour * 60 })}
                      style={styles.hourSlot}
                    >
                      <View
                        style={[
                          styles.hourBar,
                          {
                            height: h.disabled ? HISTOGRAM_MIN_BAR / 2 : HISTOGRAM_MIN_BAR + h.footage * (HISTOGRAM_HEIGHT - HISTOGRAM_MIN_BAR),
                            backgroundColor: h.disabled
                              ? colors.border
                              : on
                                ? colors.primary
                                : h.footage > 0
                                  ? colors.foregroundMuted
                                  : colors.borderSubtle,
                          },
                        ]}
                      />
                    </Pressable>
                  )
                })}
              </View>
              <View style={styles.ticks}>
                {HOUR_TICKS.map((h) => (
                  <Text key={h} style={[styles.tick, TABULAR, { color: colors.foregroundSubtle }]}>
                    {String(h).padStart(2, '0')}
                  </Text>
                ))}
              </View>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('v2.calendar.earlierBy', { minutes: STEP_MINUTES })}
                  onPress={() => step(-STEP_MINUTES)}
                  disabled={customMinutes <= 0}
                  style={[styles.stepButton, { borderColor: colors.border, backgroundColor: colors.surface, opacity: customMinutes <= 0 ? 0.4 : 1 }]}
                >
                  <Text style={[styles.stepText, { color: colors.foreground }]}>−{STEP_MINUTES}′</Text>
                </Pressable>
                <Text style={[styles.clock, TABULAR, { color: colors.foreground }]} testID="datetime-clock">
                  {formatClock(customMinutes)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('v2.calendar.laterBy', { minutes: STEP_MINUTES })}
                  onPress={() => step(STEP_MINUTES)}
                  disabled={customMinutes >= maxMinutes}
                  style={[styles.stepButton, { borderColor: colors.border, backgroundColor: colors.surface, opacity: customMinutes >= maxMinutes ? 0.4 : 1 }]}
                >
                  <Text style={[styles.stepText, { color: colors.foreground }]}>+{STEP_MINUTES}′</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>
      ) : null}

      <Button
        label={`${t('v2.calendar.goTo')} ${summary}`}
        onPress={commit}
        size="lg"
        testID="datetime-commit"
      />
    </View>
  )
})

export interface DateTimePickerSheetProps extends DateTimePickerProps {
  readonly visible: boolean
  readonly title: string
  readonly onClose: () => void
}

/** The picker in the kit's sheet (a bottom sheet on a phone, a dialog on the web). */
export function DateTimePickerSheet({ visible, title, onClose, ...picker }: DateTimePickerSheetProps): React.JSX.Element {
  const insets = useSafeAreaInsets()
  const { colors } = useTheme()
  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
      testID="datetime-sheet"
    >
      <SheetHeader title={title} onClose={onClose} />
      {/* The sheet is capped to the window: the picker scrolls under its title. */}
      <ScrollView style={styles.scroll}>
        <DateTimePicker {...picker} />
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.xl },
  scroll: { flexGrow: 0, flexShrink: 1 },
  sheet: { padding: SPACING.xl, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  block: { gap: SPACING.md },
  strip: { gap: SPACING.md, paddingHorizontal: SPACING.xs },
  pillText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  monthPill: {
    height: PILL_HEIGHT,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allDates: {
    height: PILL_HEIGHT,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPill: {
    width: DAY_WIDTH,
    height: DAY_HEIGHT,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  dayCaption: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold, textTransform: 'capitalize' },
  dayNumber: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  dot: { width: DOT, height: DOT, borderRadius: DOT },
  loadingInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  timeBlock: { gap: SPACING.md },
  histogram: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.xs, height: HISTOGRAM_HEIGHT },
  hourSlot: { flex: 1, height: HISTOGRAM_HEIGHT, justifyContent: 'flex-end' },
  hourBar: { borderRadius: RADIUS.sm },
  ticks: { flexDirection: 'row', justifyContent: 'space-between' },
  tick: { fontSize: TYPOGRAPHY.size.xs },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.lg },
  stepButton: {
    width: STEP_BUTTON_WIDTH,
    height: STEP_BUTTON_HEIGHT,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  clock: { minWidth: CLOCK_WIDTH, textAlign: 'center', fontSize: CLOCK_SIZE, fontWeight: TYPOGRAPHY.weight.bold },
})
