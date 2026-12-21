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
import { SheetIconButton } from '../components/ui/SheetHeader.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, List, Plus } from '../lib/icons.js'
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
import { canWrite, newEventState, stateFromEvent, toDraft, writableCalendars, type EventFormState } from './calendar-form-model.js'
import { REFUSAL_KEYS } from './calendar-messages.js'
import { fetchWindow, stepAnchor, visibleRange } from './calendar-nav.js'
import { useCalendarPrefsStore } from './calendar-prefs-store.js'
import { EventDetailSheet, type ReadOnlyReason } from './EventDetailSheet.js'
import { EventFormSheet } from './EventFormSheet.js'
import { CalendarsList } from './CalendarsList.js'
import { MonthGridWide } from './MonthGridWide.js'
import { MonthView } from './MonthView.js'
import { TimeGridView } from './TimeGridView.js'
import { useCalendarColors } from './use-calendar-colors.js'
import { useCalendarEvents, useCalendarPrefs, useCalendars, useCanEditCalendars, useEventWriters, useShownEvents } from './use-calendar-data.js'

const NOW_TICK_MS = 60_000
const PANEL_WIDTH = 272
const VIEWS_WIDTH = 320

interface FormTarget {
  readonly initial: EventFormState
  readonly editing: CalendarEvent | null
}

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
  const view = prefs.view
  const canEditFeature = useCanEditCalendars()
  const writers = useEventWriters()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [anchorMs, setAnchorMs] = useState(() => startOfDay(Date.now()))
  const [selectedMs, setSelectedMs] = useState(() => startOfDay(Date.now()))
  const [opened, setOpened] = useState<CalendarEvent | null>(null)
  const [form, setForm] = useState<FormTarget | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  // A refused or failed delete: shown in the detail sheet, which stays open; the form's own error stays the form's.
  const [deleteError, setDeleteError] = useState<string | null>(null)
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

  // The event the detail sheet shows now: a delete answered after the person moved on must not touch another event.
  const openedIdRef = useRef<string | null>(null)
  const showEvent = useCallback((event: CalendarEvent | null) => {
    openedIdRef.current = event?.id ?? null
    setDeleteError(null)
    setOpened(event)
  }, [])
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
    } else if (eventsQuery.data !== undefined) {
      appliedTarget.current = rawTarget
      const event = findTargetEvent(eventsQuery.data, target.eventId)
      if (event === undefined) {
        log.warn('calendar', 'landing target ignored: event not in the loaded window', { target: rawTarget })
      } else {
        goTo(startOfDay(eventLocalSpan(event).startMs))
        showEvent(event)
      }
      router.setParams({ target: undefined })
    }
  }, [rawTarget, eventsQuery.data, goTo, showEvent, router])
  const step = (direction: -1 | 1): void => goTo(stepAnchor(view, anchorMs, direction))
  const viewOptions = useMemo<readonly SegmentOption<CalendarView>[]>(
    () => CALENDAR_VIEWS.map((value) => ({ value, label: VIEW_LABELS(t)[value] })),
    [t],
  )

  const openNew = (): void => {
    setFormError(null)
    setForm({ initial: newEventState(selectedMs, nowMs, writable[0]?.id ?? null), editing: null })
  }
  const openedCalendar = opened === null ? undefined : calendars.find((calendar) => calendar.id === opened.calendarId)
  const mayUpdate = canEditFeature && canWrite(openedCalendar, 'update')
  const mayDelete = canEditFeature && canWrite(openedCalendar, 'delete')
  const readOnlyReason = readOnlyReasonOf(canEditFeature, openedCalendar, mayUpdate)

  const save = async (state: EventFormState): Promise<void> => {
    if (state.calendarId === null) return
    setFormError(null)
    try {
      const event = toDraft(state)
      const result =
        form?.editing != null
          ? await writers.update.mutateAsync({ calendarId: form.editing.calendarId, eventId: form.editing.id, event })
          : await writers.create.mutateAsync({ calendarId: state.calendarId, event })
      if (result.ok) {
        setForm(null)
        showEvent(null)
      } else {
        setFormError(t(REFUSAL_KEYS[result.reason]))
      }
    } catch {
      setFormError(t('v2.calendarApp.refusal.failed'))
    }
  }

  const remove = async (event: CalendarEvent): Promise<void> => {
    const accepted = await confirm({ title: t('v2.calendarApp.deleteConfirm.title'), message: t('v2.calendarApp.deleteConfirm.body', { title: event.title }), confirmLabel: t('v2.common.delete'), destructive: true })
    if (!accepted) return
    setDeleteError(null)
    try {
      const result = await writers.remove.mutateAsync({ calendarId: event.calendarId, eventId: event.id })
      if (openedIdRef.current !== event.id) return
      if (result.ok) showEvent(null)
      else setDeleteError(t(REFUSAL_KEYS[result.reason]))
    } catch {
      if (openedIdRef.current === event.id) setDeleteError(t('v2.calendarApp.refusal.failed'))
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
              <SheetIconButton icon={ChevronLeft} label={t('v2.calendarApp.previous')} onPress={() => step(-1)} testID="calendar-prev" />
              <Text style={[styles.navTitle, styles.navTitleCentered, { color: colors.foreground }]} numberOfLines={1} testID="calendar-title">
                {viewTitle(view, anchorMs, locale)}
              </Text>
              <SheetIconButton icon={ChevronRight} label={t('v2.calendarApp.next')} onPress={() => step(1)} testID="calendar-next" />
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
            <MonthGridWide anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={showEvent} />
          </View>
        ) : view === 'month' ? (
          <MonthView anchorMs={anchorMs} selectedMs={selectedMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onSelectDay={setSelectedMs} onOpenEvent={showEvent} />
        ) : view === 'agenda' ? (
          <AgendaView fromDayMs={range.firstDayMs} toDayMs={range.endDayMs} todayMs={todayMs} events={events} locale={locale} colorOf={colorOf} onOpenEvent={showEvent} />
        ) : (
          <TimeGridView
            days={view === 'week' ? weekDays(anchorMs) : [startOfDay(anchorMs)]}
            todayMs={todayMs}
            nowMs={nowMs}
            events={events}
            locale={locale}
            colorOf={colorOf}
            onOpenEvent={showEvent}
          />
        )}
      </View>
        </View>
      </View>
      <EventDetailSheet
        event={opened}
        calendar={openedCalendar}
        color={opened === null ? colors.primary : colorOf(opened.calendarId)}
        locale={locale}
        canEdit={mayUpdate}
        canDelete={mayDelete}
        readOnlyReason={readOnlyReason}
        onEdit={() => {
          if (opened === null) return
          setFormError(null)
          setForm({ initial: stateFromEvent(opened), editing: opened })
        }}
        onDelete={() => {
          if (opened !== null) void remove(opened)
        }}
        onClose={() => showEvent(null)}
        error={deleteError}
      />
      <EventFormSheet
        visible={form !== null}
        initial={form?.initial ?? newEventState(selectedMs, nowMs, null)}
        editing={form?.editing != null}
        calendars={calendars}
        locale={locale}
        saving={writers.create.isPending || writers.update.isPending}
        error={formError}
        onSave={(state) => void save(state)}
        onClose={() => setForm(null)}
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
  viewsWide: { width: VIEWS_WIDTH },
  gridWide: { flex: 1, paddingHorizontal: SCREEN_GUTTER, paddingBottom: SCREEN_GUTTER },
  body: { flex: 1 },
  skeleton: { paddingHorizontal: SCREEN_GUTTER },
  skeletonBlock: { height: 240 },
})
