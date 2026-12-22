/**
 * DayEventsSheet — one day's full list, opened from the expanded month: the day's title, its events as rows (or the
 * empty state). A tap on an event hands over to the screen, which closes this sheet before the next one opens.
 */
import React from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { EmptyState } from '../components/ui/EmptyState.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { Calendar as CalendarIcon } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { CalendarEventRow } from './CalendarEventRow.js'
import { longDayTitle } from './calendar-format.js'
import { eventsOnDay } from './calendar-layout.js'
import type { CalendarEvent } from './calendar-types.js'

export interface DayEventsSheetProps {
  /** The day shown (local midnight), or `null` when the sheet is closed. */
  readonly dayMs: number | null
  readonly events: readonly CalendarEvent[]
  readonly locale: string
  readonly colorOf: (calendarId: string) => string
  readonly onOpenEvent: (event: CalendarEvent) => void
  readonly onClose: () => void
}

export function DayEventsSheet({ dayMs, events, locale, colorOf, onOpenEvent, onClose }: DayEventsSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const dayEvents = dayMs === null ? [] : eventsOnDay(events, dayMs)
  const title = dayMs === null ? t('v2.calendarApp.title') : longDayTitle(dayMs, locale)
  return (
    <SheetModal
      visible={dayMs !== null}
      onClose={onClose}
      dialogLabel={title}
      sheetStyle={[styles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]}
    >
      {dayMs === null ? null : (
        <>
          <SheetHeader title={title} onClose={onClose} testID="calendar-day-sheet-header" />
          {dayEvents.length === 0 ? (
            <EmptyState fill={false} icon={CalendarIcon} title={t('v2.calendarApp.emptyDay.title')} body={t('v2.calendarApp.emptyDay.body')} testID="calendar-day-sheet-empty" />
          ) : (
            <ScrollView contentContainerStyle={styles.list}>
              {dayEvents.map((event) => (
                <CalendarEventRow key={`${event.calendarId}:${event.id}`} event={event} color={colorOf(event.calendarId)} locale={locale} onPress={onOpenEvent} />
              ))}
            </ScrollView>
          )}
        </>
      )}
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: SPACING.xl, paddingTop: SPACING.xl, gap: SPACING.lg },
  list: { gap: SPACING.md },
})
