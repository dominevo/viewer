/**
 * kit-rule-form — `RuleForm`: one notification rule of an app, new or stored, in a sheet drawn from the form its kind
 * declares (planning#1504). The edits are a draft of this opening: Save hands on only what changed, and closing drops it.
 * The caller does the changes (`useAppRules`) and answers with the hub's outcome; anything but "saved" keeps the draft.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'

import { Button } from '../components/ui/Button.js'
import { useConfirm } from '../components/ui/confirm.js'
import { KeyboardAwareScrollView } from '../components/ui/KeyboardInset.js'
import { SaveDiscardBar } from '../components/ui/SaveDiscardBar.js'
import { Section } from '../components/ui/Section.js'
import { SheetHeader } from '../components/ui/SheetHeader.js'
import { SheetModal } from '../components/ui/SheetModal.js'
import { TextField } from '../components/ui/TextField.js'
import { useMe } from '../data/use-me.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import {
  configPatch,
  draftTargets,
  fullConfig,
  ruleFormSections,
  ruleFormValues,
  type AppRuleKind,
  type AppRuleTargetOption,
  type AppRuleTargets,
  type RuleConfig,
  type RuleFormField,
  type RuleOutcome,
  type SourceRule,
} from './app-rules-model.js'
import { RuleField } from './kit-rule-field.js'
import { ruleSheetStyles, useRuleSheetStyle } from './kit-rule-times-sheet.js'
import { fieldVisible, sameValue } from './settings-form-model.js'

/** What an app says about a field of its own kind: the form's schema cannot. */
export interface RuleFieldHint {
  /** The value of a multiple choice with nothing chosen, where that means something ("All"). */
  readonly emptyText?: string
  /** The field rests while this other one holds something. */
  readonly restsWhile?: string
}

export interface RuleFormWords {
  readonly newTitle?: string
  readonly editTitle?: string
  readonly name?: string
  readonly delete?: string
}

export interface RuleDraft {
  readonly name: string
  readonly enabled: boolean
  /** Only the settings that changed. */
  readonly config: RuleConfig
}

export interface RuleFormProps {
  readonly visible: boolean
  readonly kind: AppRuleKind
  /** The rule as it is stored NOW; `null` makes a new one. */
  readonly rule: SourceRule | null
  /** What a destination field offers; `null`: could not be read. */
  readonly targetOptions: readonly AppRuleTargetOption[] | null
  readonly onSave: (draft: RuleDraft) => Promise<RuleOutcome>
  /** Absent: no Delete. The form asks before it calls. */
  readonly onDelete?: () => Promise<RuleOutcome>
  /** Gets EVERY setting as the form holds it, not a patch. Offered only for a kind that can be tested. */
  readonly onTest?: (config: RuleConfig) => Promise<RuleOutcome>
  readonly onClose: () => void
  /** The app's own words ("Edit digest"). */
  readonly words?: RuleFormWords
  /** By field key. */
  readonly fieldHints?: Readonly<Record<string, RuleFieldHint>>
}

type Issues = ReadonlyMap<string, readonly string[]>
const NO_ISSUES: Issues = new Map()
const NAME_PATH = 'name'

/** `schedule.windows.0.days` is about the field `schedule`. */
function fieldOf(path: string): string {
  return path.split('.')[0] ?? path
}

function byField(issues: Issues): Issues {
  return [...issues].reduce<Issues>((all, [path, messages]) => new Map([...all, [fieldOf(path), [...(all.get(fieldOf(path)) ?? []), ...messages]]]), NO_ISSUES)
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
}

/** What a change that was not made says; `null` when it was, or when its fields say it. */
export function ruleOutcomeText(t: TFunction, outcome: RuleOutcome): string | null {
  switch (outcome.kind) {
    case 'saved':
    case 'done':
    case 'invalid':
      return null
    case 'conflict':
      return t('v2.appRules.conflict')
    case 'not-found':
      return t('v2.appRules.notFound')
    case 'no-answer':
      return t('v2.appRules.noAnswer')
    case 'refused':
      return outcome.message === '' ? t('v2.appRules.refused') : outcome.message
  }
}

/** Mounted per opening: the draft belongs to one opening of the sheet. */
export function RuleForm({ visible, ...rest }: RuleFormProps): React.JSX.Element | null {
  return visible ? <OpenRuleForm {...rest} /> : null
}

function OpenRuleForm({ kind, rule, targetOptions, onSave, onDelete, onTest, onClose, words, fieldHints }: Omit<RuleFormProps, 'visible'>): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const { data: me } = useMe()
  const sheetStyle = useRuleSheetStyle()
  const [typedName, setTypedName] = useState<string | null>(null)
  const [draft, setDraft] = useState<RuleConfig>({})
  const [unparsed, setUnparsed] = useState<ReadonlySet<string>>(new Set())
  const [issues, setIssues] = useState<Issues>(NO_ISSUES)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  const stored = rule?.config ?? null
  const readOnly = rule?.readOnly === true
  const hasName = kind.cardinality === 'many'
  const name = typedName ?? rule?.name ?? ''
  const initial = useMemo(() => ruleFormValues(kind, stored), [kind, stored])
  const values = useMemo(() => ({ ...initial, ...draft }), [initial, draft])
  const sections = useMemo(
    () =>
      ruleFormSections(kind)
        .map((section) => ({ ...section, fields: section.fields.filter(({ field }) => fieldVisible(field, values)) }))
        .filter((section) => section.fields.length > 0),
    [kind, values],
  )
  const drawn = sections.flatMap((section) => section.fields)
  const targetsOfRule = draftTargets(kind, rule, initial, values)
  const patch = configPatch(kind, stored, draft)
  // What an empty choice means is the hub's to say, and it says it of a stored rule; a new one is sent to nobody.
  const noTargets: AppRuleTargets = rule === null || rule.targets.kind === 'ids' ? { kind: 'ids', ids: [] } : rule.targets
  // Destinations that could not be read cannot be chosen here either: a stored rule keeps its own.
  const mayStayEmpty = rule !== null && (targetOptions === null || noTargets.kind === 'own-devices')
  const isMissing = ({ key, required, draw, field }: RuleFormField): boolean =>
    required && draw !== 'unsupported' && field.kind !== 'secret' && isEmpty(values[key]) && !(draw === 'target' && mayStayEmpty)
  const canSave = (!hasName || name.trim() !== '') && unparsed.size === 0 && !drawn.some(isMissing)
  const isMine = me !== undefined && rule?.ownerUserId === me.id

  const onValidity = useCallback((key: string, valid: boolean): void => {
    setUnparsed((current) => (valid === !current.has(key) ? current : valid ? new Set([...current].filter((held) => held !== key)) : new Set([...current, key])))
  }, [])
  const forget = (key: string): void => setIssues((current) => new Map([...current].filter(([held]) => held !== key)))
  const change = (key: string, value: unknown): void => {
    setDraft((current) => ({ ...current, [key]: value }))
    forget(key)
  }

  /** A typed value stopped being one: the key goes back, and the value it opened with is no change at all. */
  const revert = (key: string, before: unknown): void => {
    if (!sameValue(before, initial[key])) return change(key, before)
    setDraft((current) => Object.fromEntries(Object.entries(current).filter(([held]) => held !== key)))
    forget(key)
  }

  /** Runs one change at a time and says what came of it. */
  const run = async (command: () => Promise<RuleOutcome>): Promise<RuleOutcome | null> => {
    if (sending.current) return null
    sending.current = true
    setBusy(true)
    setMessage(null)
    setIssues(NO_ISSUES)
    try {
      const outcome = await command()
      const found = outcome.kind === 'invalid' ? byField(outcome.issues) : NO_ISSUES
      const shown = new Set([...(hasName ? [NAME_PATH] : []), ...drawn.map(({ key }) => key)])
      const elsewhere = [...found].filter(([key]) => !shown.has(key)).flatMap(([, messages]) => messages)
      const nothingSaid = outcome.kind === 'invalid' && found.size === 0
      setIssues(found)
      setMessage(nothingSaid ? t('v2.appRules.refused') : elsewhere.length > 0 ? elsewhere.join(' ') : ruleOutcomeText(t, outcome))
      return outcome
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const save = async (): Promise<void> => {
    const nextName = hasName ? name.trim() : (rule?.name ?? kind.label)
    if (rule !== null && nextName === rule.name && Object.keys(patch).length === 0) {
      onClose()
      return
    }
    const outcome = await run(() => onSave({ name: nextName, enabled: rule?.enabled ?? true, config: patch }))
    if (outcome?.kind === 'saved' || outcome?.kind === 'done') onClose()
  }
  const remove = async (command: () => Promise<RuleOutcome>): Promise<void> => {
    const sure = await confirm({ title: t('v2.appRules.deleteTitle', { name: rule?.name ?? '' }), message: t('v2.appRules.deleteMessage'), confirmLabel: t('v2.common.delete'), destructive: true })
    if (!sure) return
    const outcome = await run(command)
    if (outcome?.kind === 'done') onClose()
  }
  const test = async (command: (config: RuleConfig) => Promise<RuleOutcome>): Promise<void> => {
    const outcome = await run(() => command(fullConfig(kind, stored, draft)))
    if (outcome?.kind === 'done') setMessage(t('v2.appRules.testSent'))
  }

  const title = readOnly && rule !== null ? rule.name : rule === null ? (words?.newTitle ?? t('v2.appRules.newRule')) : (words?.editTitle ?? t('v2.appRules.editRule'))
  const nameLabel = words?.name ?? t('v2.appRules.ruleName')
  return (
    <SheetModal visible onClose={onClose} dialogLabel={title} testID="rule-form" sheetStyle={sheetStyle}>
      <SheetHeader title={title} onClose={onClose} />
      <KeyboardAwareScrollView style={ruleSheetStyles.scroll} contentContainerStyle={ruleSheetStyles.body} keyboardShouldPersistTaps="handled">
        {hasName && !readOnly ? (
          <TextField
            label={nameLabel}
            value={name}
            error={issues.get(NAME_PATH)?.join(' ')}
            onChangeText={(next) => {
              setTypedName(next)
              forget(NAME_PATH)
            }}
          />
        ) : null}
        {sections.map((section) => (
          <Section key={section.id} title={section.title}>
            {section.fields.map((entry, index) => {
              const hint = fieldHints?.[entry.key]
              return (
                <RuleField
                  key={entry.key}
                  entry={entry}
                  value={values[entry.key]}
                  original={initial[entry.key]}
                  values={values}
                  onChange={(next) => change(entry.key, next)}
                  onRevert={(before) => revert(entry.key, before)}
                  onValidity={onValidity}
                  last={index === section.fields.length - 1}
                  emptyText={hint?.emptyText}
                  resting={hint?.restsWhile !== undefined && !isEmpty(values[hint.restsWhile])}
                  readOnly={readOnly}
                  targetOptions={targetOptions}
                  noTargets={noTargets}
                  knownTargets={rule?.knownTargets}
                  draftTargets={targetsOfRule}
                  isMine={isMine}
                  isNew={rule === null}
                  issues={issues.get(entry.key) ?? []}
                />
              )
            })}
          </Section>
        ))}
        {onTest !== undefined && kind.canTest && !readOnly ? <Button kind="secondary" label={t('v2.appRules.sendTest')} onPress={() => void test(onTest)} disabled={busy || !canSave} /> : null}
        {onDelete !== undefined && rule !== null && !readOnly ? <Button kind="danger" label={words?.delete ?? t('v2.appRules.deleteRule')} onPress={() => void remove(onDelete)} disabled={busy} /> : null}
      </KeyboardAwareScrollView>
      {message !== null ? (
        <Text testID="rule-message" accessibilityRole="alert" style={[styles.message, { color: colors.foreground }]}>
          {message}
        </Text>
      ) : null}
      {readOnly ? null : <SaveDiscardBar onDiscard={onClose} onSave={() => void save()} saving={busy} saveDisabled={!canSave} />}
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  message: { fontSize: TYPOGRAPHY.size.md, paddingHorizontal: SPACING.xs },
})
