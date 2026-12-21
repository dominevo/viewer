/**
 * CalendarsScreen — the phone's page of the hub's calendars (`CalendarsList`); the wide layout shows the same list as a
 * side panel of the Calendar screen.
 */
import React from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ScreenHeader } from '../components/ScreenHeader.js'
import { EmptyState, ErrorState } from '../components/ui/EmptyState.js'
import { Calendar as CalendarIcon } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../theme/tokens.js'
import { CalendarsList } from './CalendarsList.js'
import { useCalendars } from './use-calendar-data.js'

export function CalendarsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const calendarsQuery = useCalendars()
  const calendars = calendarsQuery.data
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScreenHeader title={t('v2.calendarApp.calendars')} onBack={() => router.back()} />
      {calendarsQuery.isError ? (
        <ErrorState title={t('v2.calendarApp.error.title')} body={t('v2.calendarApp.error.body')} onRetry={() => void calendarsQuery.refetch()} />
      ) : calendars === undefined ? null : calendars.length === 0 ? (
        <EmptyState icon={CalendarIcon} title={t('v2.calendarApp.noCalendars.title')} body={t('v2.calendarApp.noCalendars.body')} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <CalendarsList calendars={calendars} />
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingBottom: SPACING['3xl'], gap: SPACING.lg },
})
