/**
 * kit-rule-field — one field of a rule's form as a settings row: the value on the right (a count, a number) or under the
 * label (send times, destinations), and the picker it opens. It holds no state of the rule: it shows the value it is
 * given and reports a change. A kind of field with no row of its own here is drawn by the settings form's cell.
 */
import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SelectorOption } from '@dominevo/ui-library/headless'

import { Row } from '../components/ui/Row.js'
import { Selector } from '../components/ui/selector/index.js'
import { ToggleRow } from '../components/ui/ToggleRow.js'
import { useDateLocale } from '../lib/date-locale.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { targetChoices, targetsText, type AppRuleKnownTarget, type AppRuleTargetOption, type AppRuleTargets, type DraftTargets, type RuleFormField } from './app-rules-model.js'
import { sendTimesOf, timesText, withSendTimes } from './app-rules-times.js'
import { FieldCell, type CellProps } from './kit-settings-fields.js'
import type { SettingsField } from './settings-form-model.js'
import { RuleTimesSheet } from './kit-rule-times-sheet.js'

/** A number with more choices than this is typed, not picked. */
const MAX_NUMBER_CHOICES = 200

export interface RuleFieldProps extends Pick<CellProps, 'value' | 'original' | 'onChange' | 'onRevert' | 'onValidity' | 'last' | 'values'> {
  readonly entry: RuleFormField
  /** What a multiple choice with nothing chosen means for this kind ("All"); absent: none. */
  readonly emptyText?: string
  /** Shown, not changeable: another field decides while it is set. */
  readonly resting: boolean
  readonly readOnly: boolean
  /** `null`: the destinations could not be read. */
  readonly targetOptions: readonly AppRuleTargetOption[] | null
  /** What an empty choice of destinations means for this rule, as the hub answered it. */
  readonly noTargets: AppRuleTargets
  /** What the hub knows of the STORED destinations of the rule; absent: nothing. */
  readonly knownTargets?: readonly AppRuleKnownTarget[]
  /** The destinations of the whole rule: stored, and as the form holds them now. */
  readonly draftTargets: DraftTargets
  /** The rule belongs to the person who reads it. */
  readonly isMine: boolean
  /** The rule is not stored yet: what is still missing is not an error before the person was at the field. */
  readonly isNew: boolean
  /** The hub's messages about this field. */
  readonly issues: readonly string[]
}

function stringsOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** Every value from `min` to `max`, the current one included when it is off the step; `null` when there is no such list. */
function numberChoices(field: Extract<SettingsField, { kind: 'number' }>, current: unknown): readonly number[] | null {
  const { min, max, step = 1 } = field
  if (min === undefined || max === undefined || step <= 0 || (max - min) / step >= MAX_NUMBER_CHOICES) return null
  const decimals = String(step).split('.')[1]?.length ?? 0
  const steps = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => Number((min + index * step).toFixed(decimals)))
  return typeof current === 'number' && !steps.includes(current) ? [...steps, current].sort((a, b) => a - b) : steps
}

/** The row of a field that opens something; a rule that is only read has the same row and opens nothing. */
interface OpeningRowProps {
  readonly entry: RuleFormField
  readonly last: boolean
  readonly value?: string
  /** Under the label, in place of the field's own description. */
  readonly text?: string
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly onOpen?: () => void
  readonly children?: (close: () => void) => React.ReactNode
}

function OpeningRow({ entry, last, value, text, disabled, readOnly, onOpen, children }: OpeningRowProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const { label, description } = entry.field
  const show = (): void => {
    setOpen(true)
    onOpen?.()
  }
  return (
    <>
      <Row
        testID={`rule-field-${entry.key}`}
        label={label}
        description={text ?? description}
        value={value}
        disabled={disabled}
        onPress={readOnly ? undefined : show}
        last={last}
      />
      {open && !disabled ? children?.(() => setOpen(false)) : null}
    </>
  )
}

/** `missing`: a new rule still needs one. `refused`: it may not be saved like this, an error. */
type NothingSentTone = 'warning' | 'missing' | 'refused'

export interface NothingSentTextProps {
  readonly text: string
  readonly tone?: NothingSentTone
}

/** Under the row of a rule or of its destinations: it reaches nobody. */
export function NothingSentText({ text, tone = 'warning' }: NothingSentTextProps): React.JSX.Element {
  const { colors } = useTheme()
  const color = { warning: colors.warning, missing: colors.foregroundMuted, refused: colors.danger }[tone]
  return (
    <Text testID="rule-nothing-sent" accessibilityRole={tone === 'refused' ? 'alert' : undefined} style={[styles.under, { color }]}>
      {text}
    </Text>
  )
}

function TargetRow({ entry, value, onChange, last, readOnly, resting, targetOptions, noTargets, knownTargets, draftTargets, isMine, isNew }: RuleFieldProps): React.JSX.Element {
  const { t } = useTranslation()
  const [visited, setVisited] = useState(false)
  const chosen = stringsOf(value)
  const unread = targetOptions === null && !readOnly
  const targets: AppRuleTargets = chosen.length === 0 ? noTargets : { kind: 'ids', ids: chosen }
  const { text, sendsNothing } = targetsText(t, targets, targetOptions, isMine, knownTargets, draftTargets)
  // Nothing chosen and nothing to choose from: that the choices could not be read comes first.
  const unreadEmpty = unread && chosen.length === 0
  const warns = sendsNothing === true && !unreadEmpty
  // Only a required field with nothing chosen keeps the rule from being saved.
  const tone: NothingSentTone = !entry.required || readOnly || chosen.length > 0 ? 'warning' : isNew && !visited ? 'missing' : 'refused'
  const options: readonly SelectorOption[] = targetChoices(t, chosen, targetOptions ?? [], knownTargets, draftTargets.storedIds)
  return (
    <>
      <OpeningRow entry={entry} last={last} text={unreadEmpty ? t('v2.appRules.targetsUnread') : warns ? undefined : text} disabled={unread || resting} readOnly={readOnly} onOpen={() => setVisited(true)}>
        {(close) => (
          <Selector
            kind="multi"
            trigger="none"
            open
            onOpenChange={close}
            label={entry.field.label}
            options={options}
            value={chosen}
            onChange={onChange}
            emptyMeans="none"
            maxItems={entry.maxItems}
            testID={`rule-pick-${entry.key}`}
          />
        )}
      </OpeningRow>
      {warns ? <NothingSentText text={text} tone={tone} /> : null}
    </>
  )
}

function TimesRow({ entry, value, onChange, last, readOnly, resting }: RuleFieldProps): React.JSX.Element {
  const { t } = useTranslation()
  const locale = useDateLocale()
  const times = sendTimesOf(value)
  if (times === null) return <Row testID={`rule-field-${entry.key}`} label={entry.field.label} description={t('v2.appRules.fieldNotSupported')} disabled last={last} />
  return (
    <OpeningRow entry={entry} last={last} text={timesText(t, locale, times)} disabled={resting} readOnly={readOnly}>
      {(close) => (
        <RuleTimesSheet
          title={entry.field.label}
          times={times}
          required={entry.required}
          onClose={close}
          onSave={(next) => {
            onChange(next.length === 0 ? null : withSendTimes(value, next))
            close()
          }}
        />
      )}
    </OpeningRow>
  )
}

interface ChoiceRowProps extends RuleFieldProps {
  readonly options: readonly SelectorOption[]
  readonly current: string | null
  readonly onPick: (value: string) => void
}

function ChoiceRow({ entry, last, readOnly, resting, options, current, onPick }: ChoiceRowProps): React.JSX.Element {
  const shown = options.find((option) => option.value === current)?.label ?? current ?? ''
  return (
    <OpeningRow entry={entry} last={last} value={shown} disabled={resting} readOnly={readOnly}>
      {(close) => <Selector kind="single" trigger="none" open onOpenChange={close} label={entry.field.label} options={options} value={current} onChange={onPick} testID={`rule-pick-${entry.key}`} />}
    </OpeningRow>
  )
}

function MultiRow(props: RuleFieldProps & { readonly offered: readonly SelectorOption[] }): React.JSX.Element {
  const { entry, value, onChange, last, readOnly, resting, emptyText, offered } = props
  const { t } = useTranslation()
  const chosen = stringsOf(value)
  const known = new Set(offered.map((option) => option.value))
  const options = [...offered, ...chosen.filter((item) => !known.has(item)).map((item) => ({ value: item, label: t('v2.appRules.optionGone') }))]
  const count = chosen.length === 0 ? (emptyText ?? t('v2.appRules.noneChosen')) : String(chosen.length)
  return (
    <OpeningRow entry={entry} last={last} value={count} disabled={resting} readOnly={readOnly}>
      {(close) => (
        <Selector
          kind="multi"
          trigger="none"
          open
          onOpenChange={close}
          label={entry.field.label}
          options={options}
          value={chosen}
          onChange={onChange}
          emptyMeans={emptyText === undefined ? 'none' : 'all'}
          maxItems={entry.maxItems}
          testID={`rule-pick-${entry.key}`}
        />
      )}
    </OpeningRow>
  )
}

function PlainField(props: RuleFieldProps): React.JSX.Element | null {
  const { entry, value, original, onChange, onRevert, onValidity, last, values, readOnly, resting } = props
  const { t } = useTranslation()
  const { field } = entry
  const testID = `rule-field-${entry.key}`
  if (field.kind === 'multiselect' && !field.creatable) return <MultiRow {...props} offered={field.options} />
  if (field.kind === 'select') return <ChoiceRow {...props} options={field.options} current={typeof value === 'string' ? value : null} onPick={onChange} />
  if (field.kind === 'number') {
    const choices = numberChoices(field, value)
    if (choices !== null || readOnly) {
      const unit = field.unit === undefined ? '' : ` ${field.unit}`
      const options = (choices ?? []).map((choice) => ({ value: String(choice), label: `${choice}${unit}` }))
      return <ChoiceRow {...props} options={options} current={typeof value === 'number' ? String(value) : null} onPick={(next) => onChange(Number(next))} />
    }
  }
  if (field.kind === 'boolean') {
    return (
      <View testID={testID}>
        <ToggleRow label={field.label} description={field.description} value={value === true} onValueChange={onChange} disabled={readOnly || resting} last={last} />
      </View>
    )
  }
  // A value only read here is a line of text; what has no such line (a list of rows, a secret) is named.
  if (readOnly && field.kind !== 'info') {
    const line = typeof value === 'string' && value !== '' ? value : Array.isArray(value) ? String(value.length) : t('v2.appRules.noneChosen')
    return <Row testID={testID} label={field.label} value={field.kind === 'secret' ? undefined : line} last={last} />
  }
  return (
    <View testID={testID}>
      <FieldCell id={entry.key} field={field} value={value} original={original} onChange={onChange} onRevert={onRevert} onValidity={onValidity} last={last} values={values} />
    </View>
  )
}

function FieldRow(props: RuleFieldProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { entry, last } = props
  switch (entry.draw) {
    case 'target':
      return <TargetRow {...props} />
    case 'times':
      return <TimesRow {...props} />
    case 'unsupported':
      return <Row testID={`rule-field-${entry.key}`} label={entry.field.label} description={t('v2.appRules.fieldNotSupported')} disabled last={last} />
    case 'plain':
      return <PlainField {...props} />
  }
}

export function RuleField(props: RuleFieldProps): React.JSX.Element {
  const { colors } = useTheme()
  const { entry, issues, last } = props
  // The hairline is the field's, not its row's: a message under the row belongs to the same field.
  return (
    <View style={{ borderBottomWidth: last === true ? 0 : 1, borderBottomColor: colors.borderSubtle }}>
      <FieldRow {...props} last />
      {issues.length > 0 ? (
        <Text testID={`rule-issue-${entry.key}`} accessibilityRole="alert" style={[styles.under, { color: colors.danger }]}>
          {issues.join(' ')}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  under: { fontSize: TYPOGRAPHY.size.sm, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.lg },
})
