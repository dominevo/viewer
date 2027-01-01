/**
 * Settings -> Widgets -> Lock screen and Watch -> Calendar (planning#1408): which calendars the lock-screen calendar
 * widgets and the watch complications read. One global choice (iOS cannot set a placed lock widget's parameters from
 * the app); Home Screen widgets keep their own pick in the iOS edit sheet. Only the ticked calendars are shown: there is
 * no "all", and nothing ticked shows nothing. An unreachable hub leaves the stored choice alone and says so; the
 * iPhone's calendars still work. The hub section exists only for a session that holds `calendars.view` (planning#1535);
 * hub calendars picked earlier stay in the stored choice. Above them: how the lock-screen widget writes its rows
 * (planning#1729), with a preview of the person's own next events, the hub's and the iPhone's, that follows the choice
 * and the ticks.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../../components/ScreenHeader.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { Check, Info } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { LockCalendarPreview } from './LockCalendarPreview.js'
import { isSelected, LINES_ORDER, toggleCalendar, withLines, type CalendarSource, type LockCalendarLines } from './lock-calendar-model.js'
import type { LockPreviewEvents } from './lock-calendar-sources.js'
import { useLockCalendarEvents } from './use-lock-calendar-events.js'
import { useHubCalendars, useLockCalendarChoice, usePhoneCalendars, type ListedCalendar } from './use-lock-calendars.js'

const SWATCH = 12
/** Until the stored choice is read the preview draws no event: which calendars are ticked is not known yet. */
const NOT_READ: LockPreviewEvents = { hub: { kind: 'loading' }, phone: { kind: 'loading' } }

interface LinesText {
  readonly label: string
  readonly hint: string
}

const LINES_TEXT: Readonly<Record<LockCalendarLines, LinesText>> = {
  compact: { label: 'v2.widgets.lock.lines.compact', hint: 'v2.widgets.lock.lines.compactHint' },
  large: { label: 'v2.widgets.lock.lines.large', hint: 'v2.widgets.lock.lines.largeHint' },
}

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
  // The moment the page opened: the preview's "now".
  const [nowMs] = useState(() => Date.now())
  const events = useLockCalendarEvents(selection, hub.access, nowMs)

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
          right={on ? <Check size={18} color={colors.primary} /> : <View style={styles.checkSlot} />}
          onPress={() => pick(source, calendar.id)}
          disabled={!choice.ready}
          last={index === calendars.length - 1}
          testID={`lock-calendar-${source}-${calendar.id}`}
        />
      )
    })

  const hubCalendars = hub.data ?? []
  const phoneCalendars = phone.data ?? []
  // A person who may not read the hub's calendars is shown no hub section: the read would only be refused.
  const hubDenied = hub.access === 'denied'

  return (
    <>
      <ScreenHeader title={t('v2.widgets.lock.pageTitle')} onBack={onBack} />
      <KitScreenScroll contentContainerStyle={styles.content} testID="lock-calendar-page">
        {choice.writeFailed ? (
          <Text style={[styles.footer, { color: colors.danger }]} testID="lock-calendar-write-failed">
            {t('v2.widgets.lock.writeFailed')}
          </Text>
        ) : null}

        <LockCalendarPreview lines={selection.lines} events={choice.ready ? events : NOT_READ} nowMs={nowMs} />
        {/* save-discard: the choice is written as it is made, like the calendars below; the widget has no other place to read it from. */}
        <Section title={t('v2.widgets.lock.linesSection')}>
          {LINES_ORDER.map((lines, index) => (
            <Row
              key={lines}
              label={t(LINES_TEXT[lines].label)}
              description={t(LINES_TEXT[lines].hint)}
              right={selection.lines === lines ? <Check size={18} color={colors.primary} /> : <View style={styles.checkSlot} />}
              onPress={() => choice.update(withLines(selection, lines))}
              disabled={!choice.ready}
              last={index === LINES_ORDER.length - 1}
              testID={`lock-calendar-lines-${lines}`}
            />
          ))}
        </Section>

        {hubDenied ? null : (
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
        )}

        {phoneCalendars.length > 0 ? <Section title={t('v2.widgets.lock.phoneSection')}>{calendarRows(phoneCalendars, 'phone')}</Section> : null}

        {hubDenied && phoneCalendars.length === 0 && !phone.isPending ? (
          <Section>
            <Row icon={Info} label={t('v2.widgets.lock.noCalendars')} last testID="lock-calendar-none" />
          </Section>
        ) : null}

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
