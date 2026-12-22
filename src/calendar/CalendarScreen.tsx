/**
 * CalendarScreen — the Calendar app: a month / week / agenda / day view over the hub's calendars, an event sheet, and
 * (with `calendars.edit`) a form to create, change and delete events. What the hub has not answered is never drawn as
 * an empty calendar: a failed read is an error with Retry, a pending one a skeleton.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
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
import { MODAL_DISMISS_SETTLE_MS, waitMs } from '../activity/present-after-dismiss.js'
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
import { SHEET_CLOSED, isStillShowing, sheetForDay, sheetForEvent, sheetForNew, type CalendarSheet } from './calendar-sheet-state.js'
import { REFUSAL_KEYS } from './calendar-messages.js'
import { fetchWindow, stepAnchor, visibleRange } from './calendar-nav.js'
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
import { useCalendarEvents, useCalendarPrefs, useCalendars, useCanEditCalendars, useEditPermissionAnswered, useEventWriters, useShownEvents } from './use-calendar-data.js'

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
  // ONE top-level sheet by construction: nothing, an event's read-only detail, or the form (planning#1474).
  const [sheet, setSheet] = useState<CalendarSheet>(SHEET_CLOSED)
  // A refused or failed save or delete, shown in the sheet that stays open.
  const [sheetError, setSheetError] = useState<string | null>(null)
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

  // What is open now, read by an answer that arrives later: a delete answered after the person moved on must not touch another event.
  const sheetRef = useRef<CalendarSheet>(SHEET_CLOSED)
  const show = useCallback((next: CalendarSheet) => {
    sheetRef.current = next
    setSheetError(null)
    setSheet(next)
  }, [])
  // A tap on an event: the edit form when the session may update it, else the read-only detail.
  const showEvent = useCallback(
    (event: CalendarEvent) => show(sheetForEvent(event, calendars.find((calendar) => calendar.id === event.calendarId), canEditFeature)),
    [show, calendars, canEditFeature],
  )
  // Whether "this calendar is not listed / you may not edit" would be a fact: both answers are in.
  const permissionAnswered = useEditPermissionAnswered()
  const dataAnswered = calendarsQuery.data !== undefined && permissionAnswered
  const mounted = useRef(true)
  const latestRequest = useRef(0)
  const formDirty = useRef(false)
  const onFormDirtyChange = useCallback((dirty: boolean) => {
    formDirty.current = dirty
  }, [])
  // Every opening of an event goes through here (a tap, the day's list, a landing target). Nothing open: open now. Something
  // open: close it, wait out its dismissal on native, then open, so two modals never swap in one render. The newest request
  // wins. A form with typed input is not thrown away silently: the person is asked first, and "keep" drops the request.
  // Until the calendars and the permission have answered the request waits, and is judged by the answer, not by a guess.
  const pendingEvent = useRef<CalendarEvent | null>(null)
  const requestEvent = useCallback(
    async (event: CalendarEvent): Promise<void> => {
      const ticket = ++latestRequest.current
      const stale = (): boolean => !mounted.current || ticket !== latestRequest.current
      if (!dataAnswered) {
        pendingEvent.current = event
        return
      }
      const isClosed = (): boolean => sheetRef.current.kind === 'closed'
      const settle = Platform.OS !== 'web' ? MODAL_DISMISS_SETTLE_MS : 0
      if (isClosed()) {
        showEvent(event)
        return
      }
      if (sheetRef.current.kind === 'form' && formDirty.current) {
        const discard = await confirm({
          title: t('v2.calendarApp.discardTitle'),
          message: t('v2.calendarApp.discardBody'),
          confirmLabel: t('v2.calendarApp.discardConfirm'),
          cancelLabel: t('v2.calendarApp.discardKeep'),
          destructive: true,
        })
        if (stale()) return
        if (!discard) {
          log.warn('calendar', 'event request dropped: the form has unsaved changes and the person kept editing', { eventId: event.id })
          return
        }
        // The question's own window is still going away: let it finish before the form's dismissal starts.
        await waitMs(settle)
        if (stale()) return
      }
      show(SHEET_CLOSED)
      await waitMs(settle)
      if (stale() || !isClosed()) return
      showEvent(event)
    },
    [dataAnswered, showEvent, show, confirm, t],
  )
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!dataAnswered || pendingEvent.current === null) return
    const event = pendingEvent.current
    pendingEvent.current = null
    void requestEvent(event)
  }, [dataAnswered, requestEvent])
  const goTo = useCallback((dayMs: number) => {
    setAnchorMs(dayMs)
    setSelectedMs(dayMs)
  }, [])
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
    } else if (eventsQuery.data !== undefined && dataAnswered) {
      appliedTarget.current = rawTarget
      const event = findTargetEvent(eventsQuery.data, target.eventId)
      if (event === undefined) {
        log.warn('calendar', 'landing target ignored: event not in the loaded window', { target: rawTarget })
      } else {
        goTo(startOfDay(eventLocalSpan(event).startMs))
        void requestEvent(event)
      }
      router.setParams({ target: undefined })
    }
  }, [rawTarget, eventsQuery.data, dataAnswered, goTo, requestEvent, router])
  const step = (direction: -1 | 1): void => goTo(stepAnchor(view, anchorMs, direction))
  const viewOptions = useMemo<readonly SegmentOption<CalendarView>[]>(
    () => CALENDAR_VIEWS.map((value) => ({ value, label: VIEW_LABELS(t)[value] })),
    [t],
  )

  const openNew = (): void => {
    show(sheetForNew(newEventState(selectedMs, nowMs, writable[0]?.id ?? null)))
  }
  const subject = sheet.kind === 'detail' ? sheet.event : sheet.kind === 'form' ? sheet.editing : null
  const subjectCalendar = subject === null ? undefined : calendars.find((calendar) => calendar.id === subject.calendarId)
  const mayUpdate = canEditFeature && canWrite(subjectCalendar, 'update')
  const mayDelete = canEditFeature && canWrite(subjectCalendar, 'delete')
  const readOnlyReason = readOnlyReasonOf(canEditFeature, subjectCalendar, mayUpdate)

  const save = async (state: EventFormState): Promise<void> => {
    if (state.calendarId === null) return
    if (sheet.kind !== 'form') return
    const editing = sheet.editing
    setSheetError(null)
    try {
      const event = toDraft(state)
      const result =
        editing !== null
          ? await writers.update.mutateAsync({ calendarId: editing.calendarId, eventId: editing.id, event })
          : await writers.create.mutateAsync({ calendarId: state.calendarId, event })
      if (result.ok) show(SHEET_CLOSED)
      else setSheetError(t(REFUSAL_KEYS[result.reason]))
    } catch {
      setSheetError(t('v2.calendarApp.refusal.failed'))
    }
  }

  const remove = async (event: CalendarEvent): Promise<void> => {
    const accepted = await confirm({ title: t('v2.calendarApp.deleteConfirm.title'), message: t('v2.calendarApp.deleteConfirm.body', { title: event.title }), confirmLabel: t('v2.common.delete'), destructive: true })
    if (!accepted) return
    setSheetError(null)
    try {
      const result = await writers.remove.mutateAsync({ calendarId: event.calendarId, eventId: event.id })
      if (!isStillShowing(sheetRef.current, event.id)) return
      if (result.ok) show(SHEET_CLOSED)
      else setSheetError(t(REFUSAL_KEYS[result.reason]))
    } catch {
      if (isStillShowing(sheetRef.current, event.id)) setSheetError(t('v2.calendarApp.refusal.failed'))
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
              <SegmentedControl options={viewOptions} value={view} onChange={setView} />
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
                  onPress={() => setMonthMode(prefs.monthMode === 'expanded' ? 'compact' : 'expanded')}
                  testID="calendar-month-mode"
                />
              ) : null}
            </View>
            <View style={styles.titleRow}>
              <View style={styles.spacer}>
                <SegmentedControl options={viewOptions} value={view} onChange={setView} />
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
            <MonthGridWide anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={(event) => void requestEvent(event)} />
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
              show(sheetForDay(dayMs))
            }}
          />
        ) : view === 'month' ? (
          <MonthView anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={(event) => void requestEvent(event)} />
        ) : view === 'agenda' ? (
          <AgendaView fromDayMs={range.firstDayMs} toDayMs={range.endDayMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onOpenEvent={(event) => void requestEvent(event)} />
        ) : (
          <TimeGridView
            days={view === 'week' ? weekDays(anchorMs) : [startOfDay(anchorMs)]}
            todayMs={todayMs}
            nowMs={nowMs}
            events={events}
            locale={locale}
            colorOf={colorOf}
            onOpenEvent={(event) => void requestEvent(event)}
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
        onOpenEvent={(event) => void requestEvent(event)}
        onClose={() => show(SHEET_CLOSED)}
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
        onClose={() => show(SHEET_CLOSED)}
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
        onDirtyChange={onFormDirtyChange}
        error={sheet.kind === 'form' ? sheetError : null}
        onDelete={
          sheet.kind === 'form' && sheet.editing !== null && mayDelete
            ? () => {
                if (sheet.kind === 'form' && sheet.editing !== null) void remove(sheet.editing)
              }
            : undefined
        }
        onSave={(state) => void save(state)}
        onClose={() => show(SHEET_CLOSED)}
      />
    </View>
  )
}

function VIEW_LABELS(t: (key: string) => string): Readonly<Record<CalendarView, string>> {
  return { month: t('v2.calendarApp.view.month'), week: t('v2.calendarApp.view.week'), agenda: t('v2.calendarApp.view.agenda'), day: t('v2.calendarApp.view.day') }
}

function readOnlyReasonOf(canEditFeature: boolean, calendar: { readonly writesBlocked?: { readonly reason: string } | null } | undefined, mayUpdate: boolean): ReadOnlyReason | null {
  if (mayUpdate) return null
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
