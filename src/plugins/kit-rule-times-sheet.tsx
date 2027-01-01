/**
 * kit-rule-times-sheet — the send times of a rule, in a sheet of their own over the rule's form: one row per time, and
 * the chosen one's clock and weekdays under the list. The choice is staged: it reaches the form with Save.
 */
import React, { useRef, useState } from 'react'
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MINUTE_STEP, minuteChoices } from '../calendar/calendar-pick-model.js'
import { formatClock } from '../components/ui/date-time-picker-model.js'
import { Button } from '../components/ui/Button.js'
import { FilterChip } from '../components/ui/FilterChip.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { Row } from '../components/ui/Row.js'
import { SaveDiscardBar } from '../components/ui/SaveDiscardBar.js'
import { Section } from '../components/ui/Section.js'
import { SectionLabel } from '../components/ui/SectionLabel.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { WeekdayChips } from '../components/ui/WeekdayChips.js'
import { useDateLocale } from '../lib/date-locale.js'
import { Plus } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING } from '../theme/tokens.js'
import { daysText, fromChipDay, toChipDay, type SendTime } from './app-rules-times.js'

const HOUR_MINUTES = 60
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
/** What "Add a time" starts from: 08:00, every day. */
const NEW_TIME: SendTime = { days: [0, 1, 2, 3, 4, 5, 6], minute: 8 * HOUR_MINUTES }

const twoDigits = (value: number): string => String(value).padStart(2, '0')
const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** The look both sheets of a rule share. */
export function useRuleSheetStyle(): React.ComponentProps<typeof SheetModal>['sheetStyle'] {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  return [ruleSheetStyles.sheet, { backgroundColor: colors.backgroundElevated, paddingBottom: insets.bottom + SPACING.xl }]
}

export interface ClockSheetProps {
  readonly title: string
  readonly minute: number
  readonly onDone: (minute: number) => void
  readonly onClose: () => void
  /** The time may be left unset: a second button that does it. */
  readonly onClear?: () => void
  /** The minutes offered are these far apart; default `MINUTE_STEP`. A finer clock opens scrolled to the time. */
  readonly step?: number
}

interface ClockStripProps {
  readonly choices: readonly number[]
  readonly chosen: number
  /** The choice the strip opens scrolled to; absent: it opens at its start. */
  readonly openAt: number | null
  readonly onChoose: (choice: number) => void
}

function ClockStrip({ choices, chosen, openAt, onChoose }: ClockStripProps): React.JSX.Element {
  const strip = useRef<ScrollViewInstance>(null)
  const opened = useRef(false)
  /** Once: a later layout must not take the strip from under the finger. */
  const open = (x: number): void => {
    if (opened.current) return
    opened.current = true
    strip.current?.scrollTo({ x: Math.max(0, x - SPACING.lg), animated: false })
  }
  return (
    <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.chips}>
      {choices.map((choice) => (
        <View key={choice} onLayout={choice === openAt ? (event) => open(event.nativeEvent.layout.x) : undefined}>
          <FilterChip label={twoDigits(choice)} active={choice === chosen} onPress={() => onChoose(choice)} raised />
        </View>
      ))}
    </ScrollView>
  )
}

/** The clock of a time of day: an hour strip, a minute strip, Done. Mounted per opening. */
export function ClockSheet({ title, minute, onDone, onClose, onClear, step = MINUTE_STEP }: ClockSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const sheetStyle = useRuleSheetStyle()
  const [staged, setStaged] = useState(minute)
  const hour = Math.floor(staged / HOUR_MINUTES)
  const past = staged % HOUR_MINUTES
  const fine = step < MINUTE_STEP
  return (
    <SheetModal visible onClose={onClose} dialogLabel={title} sheetStyle={sheetStyle}>
      <SheetHeader title={title} onClose={onClose} />
      <SectionLabel inset>{t('v2.calendarApp.hour')}</SectionLabel>
      <ClockStrip choices={HOURS} chosen={hour} openAt={fine ? Math.floor(minute / HOUR_MINUTES) : null} onChoose={(choice) => setStaged(choice * HOUR_MINUTES + past)} />
      <SectionLabel inset>{t('v2.calendarApp.minute')}</SectionLabel>
      <ClockStrip choices={minuteChoices(minute % HOUR_MINUTES, step)} chosen={past} openAt={fine ? minute % HOUR_MINUTES : null} onChoose={(choice) => setStaged(hour * HOUR_MINUTES + choice)} />
      <Button label={t('v2.common.done')} onPress={() => onDone(staged)} />
      {onClear === undefined ? null : <Button kind="secondary" label={t('v2.kitSettings.timeClear')} onPress={onClear} />}
    </SheetModal>
  )
}

export interface RuleTimesSheetProps {
  readonly title: string
  readonly times: readonly SendTime[]
  /** The rule cannot be without a time. */
  readonly required: boolean
  readonly onSave: (times: readonly SendTime[]) => void
  readonly onClose: () => void
}

/** Mounted per opening, so every opening starts from the form's times. */
export function RuleTimesSheet({ title, times, required, onSave, onClose }: RuleTimesSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const locale = useDateLocale()
  const sheetStyle = useRuleSheetStyle()
  const [staged, setStaged] = useState<readonly SendTime[]>(times)
  const [chosenIndex, setChosenIndex] = useState(0)
  const [clockOpen, setClockOpen] = useState(false)
  const chosen = staged[chosenIndex]

  const change = (next: SendTime): void => setStaged(staged.map((time, index) => (index === chosenIndex ? next : time)))
  const add = (): void => {
    setStaged([...staged, NEW_TIME])
    setChosenIndex(staged.length)
  }
  const remove = (): void => {
    setStaged(staged.filter((_, index) => index !== chosenIndex))
    setChosenIndex(Math.max(0, chosenIndex - 1))
  }

  return (
    <SheetModal visible onClose={onClose} dialogLabel={title} testID="rule-times" sheetStyle={sheetStyle}>
      <SheetHeader title={title} onClose={onClose} />
      <KeyboardAwareScrollView style={ruleSheetStyles.scroll} contentContainerStyle={ruleSheetStyles.body}>
        <Section>
          {staged.map((time, index) => (
            <Row key={index} label={formatClock(time.minute)} description={sentence(daysText(t, locale, time.days))} selected={index === chosenIndex} onPress={() => setChosenIndex(index)} />
          ))}
          <Row icon={Plus} label={t('v2.appRules.times.add')} onPress={add} action last />
        </Section>
        {chosen !== undefined ? (
          <>
            <Section title={t('v2.appRules.times.chosen')}>
              <Row testID="rule-time-clock" label={t('v2.appRules.times.time')} value={formatClock(chosen.minute)} onPress={() => setClockOpen(true)} last />
            </Section>
            <WeekdayChips selected={chosen.days.map(toChipDay)} min={1} onChange={(chips) => change({ ...chosen, days: chips.map(fromChipDay).sort((a, b) => a - b) })} />
            <Button kind="danger" label={t('v2.appRules.times.remove')} onPress={remove} />
          </>
        ) : null}
      </KeyboardAwareScrollView>
      <SaveDiscardBar onDiscard={onClose} onSave={() => onSave(staged)} saveDisabled={required && staged.length === 0} />
      {clockOpen && chosen !== undefined ? (
        <ClockSheet
          title={t('v2.appRules.times.time')}
          minute={chosen.minute}
          onClose={() => setClockOpen(false)}
          onDone={(minute) => {
            change({ ...chosen, minute })
            setClockOpen(false)
          }}
        />
      ) : null}
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0 },
  chips: { gap: SPACING.sm },
})

export const ruleSheetStyles = StyleSheet.create({
  sheet: { maxHeight: '92%', padding: SPACING.xl, gap: SPACING.lg, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: SPACING.lg },
})
