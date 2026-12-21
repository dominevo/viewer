/**
 * AgendaView — the next days that have something, as a list: a day heading ("Today" highlighted) and its events.
 */
import React, { useMemo } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '../components/ui/EmptyState.js'
import { Calendar as CalendarIcon } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { CalendarEventRow } from './CalendarEventRow.js'
import { isSameDay } from './calendar-dates.js'
import { longDayTitle } from './calendar-format.js'
import { agendaGroups } from './calendar-layout.js'
import type { CalendarEvent } from './calendar-types.js'

export interface AgendaViewProps {
  readonly fromDayMs: number
  readonly toDayMs: number
  readonly todayMs: number
  readonly events: readonly CalendarEvent[]
  readonly locale: string
  readonly colorOf: (calendarId: string) => string
  readonly onOpenEvent: (event: CalendarEvent) => void
}

export function AgendaView({ fromDayMs, toDayMs, todayMs, events, locale, colorOf, onOpenEvent }: AgendaViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const groups = useMemo(() => agendaGroups(events, fromDayMs, toDayMs), [events, fromDayMs, toDayMs])
  if (groups.length === 0) {
    return <EmptyState icon={CalendarIcon} title={t('v2.calendarApp.emptyAgenda.title')} body={t('v2.calendarApp.emptyAgenda.body')} testID="calendar-empty-agenda" />
  }
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {groups.map((group) => {
        const today = isSameDay(group.dayMs, todayMs)
        return (
          <View key={group.dayMs} style={styles.group}>
            <Text style={[styles.heading, { color: today ? colors.primary : colors.foregroundMuted }]}>
              {today ? `${t('v2.calendarApp.today')} · ${longDayTitle(group.dayMs, locale)}` : longDayTitle(group.dayMs, locale)}
            </Text>
            {group.events.map((event) => (
              <CalendarEventRow key={`${event.calendarId}:${event.id}`} event={event} color={colorOf(event.calendarId)} locale={locale} onPress={onOpenEvent} />
            ))}
          </View>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SCREEN_GUTTER, paddingBottom: SPACING['3xl'], gap: SPACING.xl },
  group: { gap: SPACING.md },
  heading: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold, textTransform: 'uppercase' },
})
