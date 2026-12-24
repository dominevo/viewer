/**
 * The "Lock screen and Watch" section of Settings -> Widgets (planning#1408): one row per widget kind that has global
 * settings (only the calendar for now), whose value says what is chosen. A press opens its page.
 */
import React from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Calendar } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { summarize, type SelectionSummary } from './lock-calendar-model.js'
import { useHubCalendars, useLockCalendarChoice, usePhoneCalendars } from './use-lock-calendars.js'

function summaryText(summary: SelectionSummary, t: (key: string, options?: Record<string, unknown>) => string): string {
  switch (summary.kind) {
    case 'none':
      return t('v2.widgets.lock.valueNone')
    case 'some':
      return t('v2.widgets.lock.valueSome', { selected: summary.selected, total: summary.total })
    case 'count':
      return t('v2.widgets.lock.valueCount', { selected: summary.selected })
  }
}

export function LockCalendarSection({ onOpen }: { readonly onOpen: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { selection } = useLockCalendarChoice()
  const hub = useHubCalendars()
  const phone = usePhoneCalendars()
  // A list that did not answer is unknown, not empty: the row then claims no total. A person who may not read the hub's
  // calendars has no hub list at all: the row counts over the phone's, and the stored hub picks stay stored.
  const hubIds = hub.access === 'denied' ? [] : hub.data === undefined ? null : hub.data.map((calendar) => calendar.id)
  const phoneIds = phone.data === undefined ? null : phone.data.map((calendar) => calendar.id)
  return (
    <>
      <Section title={t('v2.widgets.lock.section')}>
        <Row
          icon={Calendar}
          label={t('v2.widgets.lock.calendarRow')}
          value={summaryText(summarize(selection, hubIds, phoneIds), t)}
          onPress={onOpen}
          last
          testID="lock-calendar-row"
        />
      </Section>
      <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="lock-calendar-note">
        {t('v2.widgets.lock.note')}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  note: { fontSize: TYPOGRAPHY.size.sm, marginTop: -SPACING.lg },
})
