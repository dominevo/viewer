/**
 * Settings -> Widgets -> Lock screen and Watch -> Calendar (planning#1408): which calendars the lock-screen calendar
 * widgets and the watch complications read. One global choice (iOS cannot set a placed lock widget's parameters from
 * the app); Home Screen widgets keep their own pick in the iOS edit sheet. With "All calendars" on the per-calendar
 * checks are shown dimmed and cannot be changed. An unreachable hub leaves the stored choice alone and says so; the
 * iPhone's calendars still work.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../../components/ScreenHeader.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Check, Info } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { isSelected, setAll, toggleCalendar, type CalendarSource } from './lock-calendar-model.js'
import { useHubCalendars, useLockCalendarChoice, usePhoneCalendars, type ListedCalendar } from './use-lock-calendars.js'

const SWATCH = 12

function sourceKey(calendar: ListedCalendar): string {
  switch (calendar.source) {
    case 'ha':
      return 'v2.widgets.lock.sourceHa'
    case 'imported':
      return 'v2.widgets.lock.sourceImported'
    case 'addon':
      return 'v2.widgets.lock.sourceAddon'
    case 'phone':
      return 'v2.widgets.lock.sourcePhone'
  }
}

export function LockCalendarPage({ onBack }: { readonly onBack: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const choice = useLockCalendarChoice()
  const hub = useHubCalendars()
  const phone = usePhoneCalendars()
  const { selection } = choice

  const pick = (source: CalendarSource, id: string): void => choice.update(toggleCalendar(selection, source, id))

  const calendarRows = (calendars: readonly ListedCalendar[], source: CalendarSource): React.JSX.Element[] =>
    calendars.map((calendar, index) => {
      const on = isSelected(selection, source, calendar.id)
      return (
        <Row
          key={calendar.id}
          label={calendar.name}
          description={t(sourceKey(calendar))}
          leading={<View style={[styles.swatch, { backgroundColor: calendar.color }]} />}
          right={
            <View style={{ opacity: selection.all ? 0.4 : 1 }}>{on ? <Check size={18} color={colors.primary} /> : <View style={styles.checkSlot} />}</View>
          }
          onPress={() => pick(source, calendar.id)}
          disabled={selection.all}
          last={index === calendars.length - 1}
          testID={`lock-calendar-${source}-${calendar.id}`}
        />
      )
    })

  const hubCalendars = hub.data ?? []
  const phoneCalendars = phone.data ?? []

  return (
    <>
      <ScreenHeader title={t('v2.widgets.lock.pageTitle')} onBack={onBack} />
      <KitScreenScroll contentContainerStyle={styles.content} testID="lock-calendar-page">
        <Section>
          <ToggleRow
            label={t('v2.widgets.lock.all')}
            value={selection.all}
            onValueChange={(all) => choice.update(setAll(selection, all))}
            disabled={!choice.ready}
            last
            switchTestID="lock-calendar-all"
          />
        </Section>

        {choice.writeFailed ? (
          <Text style={[styles.footer, { color: colors.danger }]} testID="lock-calendar-write-failed">
            {t('v2.widgets.lock.writeFailed')}
          </Text>
        ) : null}

        <Section title={t('v2.widgets.lock.hubSection')}>
          {hub.isError ? (
            <Row icon={Info} label={t('v2.widgets.lock.hubOffline')} last testID="lock-calendar-hub-offline" />
          ) : hub.isPending ? (
            <Row icon={Info} label={t('v2.widgets.lock.hubLoading')} last testID="lock-calendar-hub-loading" />
          ) : hubCalendars.length === 0 ? (
            <Row icon={Info} label={t('v2.widgets.lock.hubEmpty')} last testID="lock-calendar-hub-empty" />
          ) : (
            calendarRows(hubCalendars, 'hub')
          )}
        </Section>

        {phoneCalendars.length > 0 ? <Section title={t('v2.widgets.lock.phoneSection')}>{calendarRows(phoneCalendars, 'phone')}</Section> : null}

        <Text style={[styles.footer, { color: colors.foregroundMuted }]} testID="lock-calendar-footer">
          {t('v2.widgets.lock.footer')}
        </Text>
      </KitScreenScroll>
    </>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: SPACING['3xl'], gap: SPACING['2xl'] },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: RADIUS.sm },
  checkSlot: { width: 18, height: 18 },
  footer: { fontSize: TYPOGRAPHY.size.sm },
})
