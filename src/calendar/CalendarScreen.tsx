/**
 * CalendarScreen — the Calendar app: a month / week / agenda / day view over the hub's calendars, an event sheet, and
 * (with `calendars.edit`) a form to create, change and delete events. What the hub has not answered is never drawn as
 * an empty calendar: a failed read is an error with Retry, a pending one a skeleton.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader, type HeaderAction } from '../components/ScreenHeader.js'
import { Button } from '../components/ui/Button.js'
import { useConfirm } from '../components/ui/confirm.js'
import { EmptyState, ErrorState } from '../components/ui/EmptyState.js'
import { FilterChip } from '../components/ui/FilterChip.js'
import { SegmentedControl, type SegmentOption } from '../components/ui/SegmentedControl.js'
import { SHEET_ICON_BUTTON_SIZE, SheetIconButton } from '../components/ui/SheetHeader.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, FoldVertical, List, Plus, UnfoldVertical } from '../lib/icons.js'
import { commandErrorText } from '../lib/command-error-text.js'
import { log } from '../lib/logger.js'
import { useDateLocale } from '../lib/date-locale.js'
import { useWideDetailLayout } from '../hooks/use-responsive.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { AgendaView } from './AgendaView.js'
import { CALENDAR_VIEWS, type CalendarEvent, type CalendarView } from './calendar-types.js'
import { startOfDay, weekDays } from './calendar-dates.js'
import { eventLocalSpan } from './calendar-layout.js'
import { findTargetEvent, parseCalendarTarget } from './calendar-target.js'
import { viewTitle } from './calendar-format.js'
import { canWrite, newEventState, toDraft, writableCalendars, type EventFormState } from './calendar-form-model.js'
import { SHEET_CLOSED, sheetForDay, sheetForEvent, sheetForNew, type CalendarSheet } from './calendar-sheet-state.js'
import { REFUSAL_KEYS } from './calendar-messages.js'
import { fetchWindow, stepAnchor, visibleRange } from './calendar-nav.js'
import { answerOf, combineAnswers, type AnswerState } from './calendar-answers.js'
import { useSheetRequests } from './use-sheet-requests.js'
import { useCalendarPrefsStore } from './calendar-prefs-store.js'
import { EventDetailSheet, type ReadOnlyReason } from './EventDetailSheet.js'
import { EventFormSheet } from './EventFormSheet.js'
import { CalendarsList } from './CalendarsList.js'
import { DayEventsSheet } from './DayEventsSheet.js'
import { MonthExpanded } from './MonthExpanded.js'
import { MonthGridWide } from './MonthGridWide.js'
import { MonthView } from './MonthView.js'
import { TimeGridView } from './TimeGridView.js'
import { useCalendarColors } from './use-calendar-colors.js'
import { useCalendarEvents, useCalendarPrefs, useCalendars, useCanEditCalendars, useSessionAnswer, useEventWriters, useShownEvents } from './use-calendar-data.js'

const NOW_TICK_MS = 60_000
const PANEL_WIDTH = 272
const VIEWS_WIDTH = 320

export function CalendarScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const { target: rawTarget } = useLocalSearchParams<{ target?: string }>()
  const locale = useDateLocale()
  const wide = useWideDetailLayout()
  const confirm = useConfirm()
  const prefs = useCalendarPrefs()
  const setView = useCalendarPrefsStore((s) => s.setView)
  const setMonthMode = useCalendarPrefsStore((s) => s.setMonthMode)
  const view = prefs.view
  const canEditFeature = useCanEditCalendars()
  const writers = useEventWriters()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [anchorMs, setAnchorMs] = useState(() => startOfDay(Date.now()))
  const [selectedMs, setSelectedMs] = useState(() => startOfDay(Date.now()))
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), NOW_TICK_MS)
    return () => clearInterval(timer)
  }, [])
  const todayMs = startOfDay(nowMs)
  const range = useMemo(() => visibleRange(view, anchorMs), [view, anchorMs])
  const calendarsQuery = useCalendars()
  const eventsQuery = useCalendarEvents(useMemo(() => fetchWindow(range), [range]))
  const calendars = useMemo(() => calendarsQuery.data ?? [], [calendarsQuery.data])
  const events = useShownEvents(eventsQuery.data, prefs)
  const colorOf = useCalendarColors(calendars, prefs)
  const writable = useMemo(() => (canEditFeature ? writableCalendars(calendars) : []), [canEditFeature, calendars])

  // Whether "this calendar is not listed / you may not edit" would be a fact: both reads have answered. A read that failed or
  // is waiting for the network is told as "cannot check right now", never guessed.
  const answers = combineAnswers([answerOf({ hasData: calendarsQuery.data !== undefined, isError: calendarsQuery.isError, paused: calendarsQuery.fetchStatus === 'paused' }), useSessionAnswer()])
  const settled = answers === 'answered'
  // ONE top-level sheet by construction: nothing, a day's list, an event's read-only detail, or the form. Every opening is a
  // request (see use-sheet-requests); a write answered later checks it still belongs to the sheet it started from.
  const sheets = useSheetRequests({
    answers,
    sheetForEvent: (event) => sheetForEvent(event, settled ? calendars.find((calendar) => calendar.id === event.calendarId) : undefined, settled && canEditFeature),
    confirmDiscard: () =>
      confirm({
        title: t('v2.calendarApp.discardTitle'),
        message: t('v2.calendarApp.discardBody'),
        confirmLabel: t('v2.calendarApp.discardConfirm'),
        cancelLabel: t('v2.calendarApp.discardKeep'),
        destructive: true,
      }),
  })
  const { sheet, sheetError, setSheetError, show, requestEvent, requestSheet, supersede } = sheets
  const goTo = useCallback(
    (dayMs: number) => {
      supersede()
      setAnchorMs(dayMs)
      setSelectedMs(dayMs)
    },
    [supersede],
  )
  // A landing target (`day:` / `event:`, planning#1440) is applied once per value; an unreadable one is logged and ignored.
  const appliedTarget = useRef<string | null>(null)
  useEffect(() => {
    // Consumed (below) or never there: the next landing, even with the same value, is a new navigation.
    if (rawTarget === undefined) {
      appliedTarget.current = null
      return
    }
    if (appliedTarget.current === rawTarget) return
    const target = parseCalendarTarget(rawTarget)
    if (target === null) {
      appliedTarget.current = rawTarget
      log.warn('calendar', 'landing target ignored: unreadable', { target: rawTarget })
      router.setParams({ target: undefined })
    } else if (target.kind === 'day') {
      appliedTarget.current = rawTarget
      goTo(target.dayMs)
      router.setParams({ target: undefined })
    } else if (eventsQuery.data !== undefined && answers !== 'pending') {
      appliedTarget.current = rawTarget
      const event = findTargetEvent(eventsQuery.data, target.eventId)
      if (answers === 'unavailable') {
        log.warn('calendar', 'landing target opened read-only: the calendars or the session could not be checked', { target: rawTarget })
      }
      if (event === undefined) {
        log.warn('calendar', 'landing target ignored: event not in the loaded window', { target: rawTarget })
      } else {
        goTo(startOfDay(eventLocalSpan(event).startMs))
        requestEvent(event)
      }
      router.setParams({ target: undefined })
    }
  }, [rawTarget, eventsQuery.data, answers, goTo, requestEvent, router])
  const changeView = (next: CalendarView): void => {
    supersede()
    setView(next)
  }
  const step = (direction: -1 | 1): void => goTo(stepAnchor(view, anchorMs, direction))
  const viewOptions = useMemo<readonly SegmentOption<CalendarView>[]>(
    () => CALENDAR_VIEWS.map((value) => ({ value, label: VIEW_LABELS(t)[value] })),
    [t],
  )

  const openNew = (): void => {
    requestSheet(sheetForNew(newEventState(selectedMs, nowMs, writable[0]?.id ?? null)))
  }
  const subject = sheet.kind === 'detail' ? sheet.event : sheet.kind === 'form' ? sheet.editing : null
  const subjectCalendar = subject === null ? undefined : calendars.find((calendar) => calendar.id === subject.calendarId)
  const mayUpdate = settled && canEditFeature && canWrite(subjectCalendar, 'update')
  const mayDelete = settled && canEditFeature && canWrite(subjectCalendar, 'delete')
  const readOnlyReason = readOnlyReasonOf(answers, canEditFeature, subjectCalendar, mayUpdate)

  const save = async (state: EventFormState): Promise<void> => {
    if (state.calendarId === null) return
    if (sheet.kind !== 'form') return
    const editing = sheet.editing
    const instance = sheets.instance()
    setSheetError(null)
    try {
      const event = toDraft(state)
      const result = await sheets.track(
        editing !== null
          ? writers.update.mutateAsync({ calendarId: editing.calendarId, eventId: editing.id, event })
          : writers.create.mutateAsync({ calendarId: state.calendarId, event }),
      )
      // The sheet the save started from may be gone, or another one (even another New form) open by now.
      if (!sheets.isCurrent(instance)) return
      if (result.ok) show(SHEET_CLOSED)
      else setSheetError(t(REFUSAL_KEYS[result.reason]))
    } catch (error) {
      if (sheets.isCurrent(instance)) setSheetError(commandErrorText(t, error, t('v2.calendarApp.refusal.failed')))
    }
  }

  const remove = async (event: CalendarEvent): Promise<void> => {
    const accepted = await confirm({ title: t('v2.calendarApp.deleteConfirm.title'), message: t('v2.calendarApp.deleteConfirm.body', { title: event.title }), confirmLabel: t('v2.common.delete'), destructive: true })
    if (!accepted) return
    const instance = sheets.instance()
    setSheetError(null)
    try {
      const result = await sheets.track(writers.remove.mutateAsync({ calendarId: event.calendarId, eventId: event.id }))
      if (!sheets.isCurrent(instance)) return
      if (result.ok) show(SHEET_CLOSED)
      else setSheetError(t(REFUSAL_KEYS[result.reason]))
    } catch (error) {
      if (sheets.isCurrent(instance)) setSheetError(commandErrorText(t, error, t('v2.calendarApp.refusal.failed')))
    }
  }

  const actions: readonly HeaderAction[] = [
    ...(wide ? [] : [{ id: 'calendars', icon: List, label: t('v2.calendarApp.calendars'), onPress: () => router.push('/calendar/calendars'), testID: 'calendar-calendars' }]),
    ...(writable.length > 0 && !wide ? [{ id: 'new', icon: Plus, label: t('v2.calendarApp.newEvent'), onPress: openNew, testID: 'calendar-new' }] : []),
  ]

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScreenHeader title={t('v2.calendarApp.title')} actions={actions} />
      <View style={styles.split}>
        {wide && calendarsQuery.data !== undefined && calendarsQuery.data.length > 0 ? (
          <View style={[styles.panel, { borderRightColor: colors.border }]} testID="calendar-panel">
            <ScrollView contentContainerStyle={styles.panelContent}>
              <Text style={[styles.panelLabel, { color: colors.foregroundSubtle }]}>{t('v2.calendarApp.hubCalendars')}</Text>
              <CalendarsList calendars={calendarsQuery.data} />
            </ScrollView>
          </View>
        ) : null}
        <View style={styles.main}>
      <View style={[styles.nav, wide ? styles.navWide : null]}>
        {wide ? (
          <>
            <View style={styles.stepper}>
              <SheetIconButton icon={ChevronLeft} label={t('v2.calendarApp.previous')} onPress={() => step(-1)} testID="calendar-prev" />
              <SheetIconButton icon={ChevronRight} label={t('v2.calendarApp.next')} onPress={() => step(1)} testID="calendar-next" />
            </View>
            <Text style={[styles.navTitle, { color: colors.foreground }]} numberOfLines={1} testID="calendar-title">
              {viewTitle(view, anchorMs, locale)}
            </Text>
            <FilterChip label={t('v2.calendarApp.today')} active={false} onPress={() => goTo(todayMs)} />
            <View style={styles.spacer} />
            <View style={styles.viewsWide}>
              <SegmentedControl options={viewOptions} value={view} onChange={changeView} />
            </View>
            {writable.length > 0 ? <Button label={t('v2.calendarApp.newEvent')} onPress={openNew} testID="calendar-new" /> : null}
          </>
        ) : (
          <>
            <View style={styles.titleRow}>
              {view === 'month' ? <View style={styles.toggleSpacer} /> : null}
              <SheetIconButton icon={ChevronLeft} label={t('v2.calendarApp.previous')} onPress={() => step(-1)} testID="calendar-prev" />
              <Text style={[styles.navTitle, styles.navTitleCentered, { color: colors.foreground }]} numberOfLines={1} testID="calendar-title">
                {viewTitle(view, anchorMs, locale)}
              </Text>
              <SheetIconButton icon={ChevronRight} label={t('v2.calendarApp.next')} onPress={() => step(1)} testID="calendar-next" />
              {view === 'month' ? (
                <SheetIconButton
                  icon={prefs.monthMode === 'expanded' ? FoldVertical : UnfoldVertical}
                  label={t(prefs.monthMode === 'expanded' ? 'v2.calendarApp.monthCollapse' : 'v2.calendarApp.monthExpand')}
                  onPress={() => {
                    supersede()
                    setMonthMode(prefs.monthMode === 'expanded' ? 'compact' : 'expanded')
                  }}
                  testID="calendar-month-mode"
                />
              ) : null}
            </View>
            <View style={styles.titleRow}>
              <View style={styles.spacer}>
                <SegmentedControl options={viewOptions} value={view} onChange={changeView} />
              </View>
              <FilterChip label={t('v2.calendarApp.today')} active={false} onPress={() => goTo(todayMs)} />
            </View>
          </>
        )}
      </View>
      <View style={styles.body}>
        {calendarsQuery.isError || (eventsQuery.isError && eventsQuery.data === undefined) ? (
          <ErrorState
            title={t('v2.calendarApp.error.title')}
            body={t('v2.calendarApp.error.body')}
            onRetry={() => {
              void calendarsQuery.refetch()
              void eventsQuery.refetch()
            }}
          />
        ) : calendarsQuery.data === undefined || eventsQuery.data === undefined ? (
          <View style={styles.skeleton} testID="calendar-loading">
            <SkeletonBox style={styles.skeletonBlock} />
          </View>
        ) : calendars.length === 0 ? (
          <EmptyState icon={CalendarIcon} title={t('v2.calendarApp.noCalendars.title')} body={t('v2.calendarApp.noCalendars.body')} />
        ) : view === 'month' && wide ? (
          <View style={styles.gridWide}>
            <MonthGridWide anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={(event) => requestEvent(event)} />
          </View>
        ) : view === 'month' && prefs.monthMode === 'expanded' ? (
          <MonthExpanded
            anchorMs={anchorMs}
            selectedMs={selectedMs}
            todayMs={todayMs}
            events={events}
            locale={locale}
            colorOf={colorOf}
            onOpenDay={(dayMs) => {
              setSelectedMs(dayMs)
              requestSheet(sheetForDay(dayMs))
            }}
          />
        ) : view === 'month' ? (
          <MonthView anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={(event) => requestEvent(event)} />
        ) : view === 'agenda' ? (
          <AgendaView fromDayMs={range.firstDayMs} toDayMs={range.endDayMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onOpenEvent={(event) => requestEvent(event)} />
        ) : (
          <TimeGridView
            days={view === 'week' ? weekDays(anchorMs) : [startOfDay(anchorMs)]}
            todayMs={todayMs}
            nowMs={nowMs}
            events={events}
            locale={locale}
            colorOf={colorOf}
            onOpenEvent={(event) => requestEvent(event)}
          />
        )}
      </View>
        </View>
      </View>
      <DayEventsSheet
        dayMs={sheet.kind === 'day' ? sheet.dayMs : null}
        events={events}
        locale={locale}
        colorOf={colorOf}
        onOpenEvent={(event) => requestEvent(event)}
        onClose={sheets.dismiss}
      />
      <EventDetailSheet
        event={sheet.kind === 'detail' ? sheet.event : null}
        calendar={subjectCalendar}
        color={subject === null ? colors.primary : colorOf(subject.calendarId)}
        locale={locale}
        canDelete={mayDelete}
        readOnlyReason={readOnlyReason}
        onDelete={() => {
          if (sheet.kind === 'detail') void remove(sheet.event)
        }}
        onClose={sheets.dismiss}
        error={sheet.kind === 'detail' ? sheetError : null}
      />
      <EventFormSheet
        visible={sheet.kind === 'form'}
        initial={sheet.kind === 'form' ? sheet.initial : newEventState(selectedMs, nowMs, null)}
        editing={sheet.kind === 'form' && sheet.editing !== null}
        calendars={calendars}
        locale={locale}
        saving={writers.create.isPending || writers.update.isPending}
        deleting={writers.remove.isPending}
        onDirtyChange={sheets.onFormDirtyChange}
        error={sheet.kind === 'form' ? sheetError : null}
        onDelete={
          sheet.kind === 'form' && sheet.editing !== null && mayDelete
            ? () => {
                if (sheet.kind === 'form' && sheet.editing !== null) void remove(sheet.editing)
              }
            : undefined
        }
        onSave={(state) => void save(state)}
        onClose={sheets.dismiss}
      />
    </View>
  )
}

function VIEW_LABELS(t: (key: string) => string): Readonly<Record<CalendarView, string>> {
  return { month: t('v2.calendarApp.view.month'), week: t('v2.calendarApp.view.week'), agenda: t('v2.calendarApp.view.agenda'), day: t('v2.calendarApp.view.day') }
}

function readOnlyReasonOf(answers: AnswerState, canEditFeature: boolean, calendar: { readonly writesBlocked?: { readonly reason: string } | null } | undefined, mayUpdate: boolean): ReadOnlyReason | null {
  if (mayUpdate) return null
  if (answers !== 'answered') return 'cannot-check'
  if (!canEditFeature) return 'permission'
  if (calendar === undefined) return 'not-listed'
  return calendar.writesBlocked?.reason === 'reconnect-required' ? 'reconnect-required' : 'source-read-only'
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  main: { flex: 1 },
  panel: { width: PANEL_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
  panelContent: { padding: SPACING.xl, gap: SPACING.lg },
  panelLabel: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.bold, textTransform: 'uppercase' },
  nav: { gap: SPACING.md, paddingHorizontal: SCREEN_GUTTER, paddingVertical: SPACING.md },
  navWide: { flexDirection: 'row', alignItems: 'center' },
  stepper: { flexDirection: 'row', gap: SPACING.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  navTitle: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  navTitleCentered: { flex: 1, textAlign: 'center' },
  spacer: { flex: 1 },
  // As wide as the month-mode button, so the title stays centred between the steppers.
  toggleSpacer: { width: SHEET_ICON_BUTTON_SIZE },
  viewsWide: { width: VIEWS_WIDTH },
  gridWide: { flex: 1, paddingHorizontal: SCREEN_GUTTER, paddingBottom: SCREEN_GUTTER },
  body: { flex: 1 },
  skeleton: { paddingHorizontal: SCREEN_GUTTER },
  skeletonBlock: { height: 240 },
})
