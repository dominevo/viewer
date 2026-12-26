import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { describePicked, indexResolved, type PickedDescription } from '../../../components/device-value-picker/device-value-picker-model.js'
import { useResolvedDevices } from '../../../components/device-value-picker/use-device-search.js'
import { useConfirm } from '../../../components/ui/confirm.js'
import { KitScreenScroll } from '../../../components/ui/KitScreenScroll.js'
import { useRegisterUnsavedChanges } from '../../../hooks/unsaved-changes-guard.js'
import { useLeaveGuard } from '../../../hooks/use-leave-guard.js'
import { ChevronLeft } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { ICON, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { nextStep, previousStep, type CreateStep } from '../create-flow.js'
import { NOTHING_FILLED, withPickedDefaults } from '../picked-defaults.js'
import { buildPreviewContent, defaultIconKeyFor } from '../preview-content.js'
import {
  hasErrors,
  pickedOf,
  sameDraft,
  validateDraft,
  valuePageErrors,
  withPlace,
  withTapFitting,
  withType,
  withVariant,
  type DraftBinding,
  type DraftErrors,
  type WidgetDraft,
} from '../widget-draft.js'
import { bindingKey, optionOfPick, readBindingsOf, readingsOf, tapOpensDevice } from '../widget-readings.js'
import type { SaveResult } from '../widget-save.js'
import { todayReadings } from '../today-ends.js'
import { useTodayExtremes } from '../use-today-extremes.js'
import { resolveRequiresFor } from '../value-fit.js'
import { hubUnitOf, unitChoices, withFittingUnit, withUnit, type PickedOptions } from '../value-units.js'
import { FinalStep } from './FinalStep.js'
import { StepPill } from './StepPill.js'
import { ValueStep } from './ValueStep.js'
import { WhatStep } from './WhatStep.js'
import { WhereStep } from './WhereStep.js'

export interface CreateFlowProps {
  /** What the flow starts from: the stored design, or a fresh draft. */
  readonly initial: WidgetDraft
  /** `true` when this design is already in the list: it opens on the last step and Delete exists. */
  readonly existing: boolean
  /** What the Save did; the flow says so when it was not `saved`. */
  readonly onSave: (draft: WidgetDraft) => SaveResult
  readonly onDelete: () => void
  readonly onClose: () => void
}

const NO_ERRORS: DraftErrors = {}

/** Which problems are shown: none until asked, the Value page's after its Continue, every one after a Save. */
type ShownErrors = 'none' | 'value' | 'all'

function shownErrors(shown: ShownErrors, draft: WidgetDraft): DraftErrors {
  if (shown === 'none') return NO_ERRORS
  const errors = validateDraft(draft)
  return shown === 'all' ? errors : valuePageErrors(errors)
}

/**
 * The create flow (planning#1412): where, what, value, then the final page with the preview and every setting. Tapping
 * an option advances, except a gauge's value: its ends are on the same page, which is left with Continue. Back keeps the
 * choices. The edits live in one local draft; the final page's Save writes the design once and Discard puts the draft back to what is stored.
 */
export function CreateFlow({ initial, existing, onSave, onDelete, onClose }: CreateFlowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const [step, setStep] = useState<CreateStep>(existing ? 'final' : 'where')
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [shown, setShown] = useState<ShownErrors>('none')
  const [saveProblem, setSaveProblem] = useState<Exclude<SaveResult, 'saved'> | null>(null)

  const dirty = !sameDraft(draft, saved)
  useRegisterUnsavedChanges(dirty)
  const errors = shownErrors(shown, draft)

  const bindings = readBindingsOf(draft)
  const resolved = useResolvedDevices(bindings.map((b) => b.deviceId), resolveRequiresFor({ type: draft.type, bindings }))
  const { byId, missing } = indexResolved(resolved.result)
  const describe = (binding: DraftBinding): PickedDescription => describePicked(pickedOf(binding), byId.get(binding.deviceId), missing)
  const firstDevice = draft.bindings[0] === undefined ? undefined : byId.get(draft.bindings[0].deviceId)
  const options: PickedOptions = draft.bindings.map((b) => optionOfPick(pickedOf(b), byId.get(b.deviceId)))
  const mainOption = options[0]
  const shownUnit = draft.unit ?? hubUnitOf(mainOption)
  const defaultIconKey = defaultIconKeyFor(firstDevice?.type)
  const answer = useTodayExtremes(draft.type === 'gauge' || draft.type === 'value' ? draft.bindings[0] : undefined)
  const today = { answer, readings: todayReadings(answer, mainOption, draft.unit) }
  const content = buildPreviewContent(draft, new Map([...readingsOf(draft, byId), ...today.readings]), bindingKey, defaultIconKey)

  // What follows from a new value waits for the hub to say what it is: whether the unit fits, the usual ends, the name.
  const [pickPending, setPickPending] = useState(false)
  const [filled, setFilled] = useState(NOTHING_FILLED)
  if (pickPending && draft.bindings.every((b) => byId.has(b.deviceId) || missing.has(b.deviceId))) {
    setPickPending(false)
    const next = withPickedDefaults(withFittingUnit(draft, options), mainOption, firstDevice?.name, filled)
    setDraft(next.draft)
    setFilled(next.filled)
  }

  const update = (patch: Partial<WidgetDraft>): void => {
    if (patch.bindings !== undefined) setPickPending(patch.bindings.length > 0)
    setDraft((d) => {
      let next: WidgetDraft = { ...d, ...patch }
      if (patch.unit !== undefined) next = withUnit({ ...next, unit: d.unit }, patch.unit, mainOption)
      if (patch.type !== undefined) next = withTapFitting(withType(next, patch.type))
      if (patch.place !== undefined) next = withPlace(next, patch.place)
      if (patch.variant !== undefined) next = withVariant({ ...next, variant: d.variant }, patch.variant)
      return next
    })
  }

  const save = (): void => {
    setShown('all')
    const found = validateDraft(draft)
    if (hasErrors(found)) {
      // The problem is on the page before: go to it, or Save would seem to do nothing.
      if (hasErrors(valuePageErrors(found))) setStep('value')
      return
    }
    const result = onSave(draft)
    if (result === 'saved') {
      setSaveProblem(null)
      setSaved(draft)
      onClose()
    } else {
      setSaveProblem(result)
    }
  }

  /** The Value page is left only when what is on it is complete; else its problems show and it stays. */
  const leaveValue = (): void => {
    if (hasErrors(valuePageErrors(validateDraft(draft)))) setShown((s) => (s === 'all' ? s : 'value'))
    else setStep(nextStep('value'))
  }

  useLeaveGuard(dirty, () =>
    confirm({
      title: t('v2.widgets.discardTitle'),
      message: t('v2.widgets.discardMessage'),
      confirmLabel: t('v2.widgets.discardConfirm'),
      destructive: true,
    }),
  )

  const remove = async (): Promise<void> => {
    const yes = await confirm({
      title: t('v2.widgets.deleteTitle', { name: draft.name.trim() === '' ? t('v2.widgets.unnamed') : draft.name.trim() }),
      message: t('v2.widgets.deleteMessage'),
      confirmLabel: t('v2.widgets.delete'),
      destructive: true,
    })
    if (yes) onDelete()
  }

  const back = (): void => {
    const previous = previousStep(step)
    if (previous === null) onClose()
    else setStep(previous)
  }

  const header = (
    <View style={styles.header}>
      <Pressable onPress={back} accessibilityRole="button" accessibilityLabel={t('v2.widgets.create.back')} hitSlop={SPACING.md} testID="create-back">
        <ChevronLeft size={ICON.lg} color={colors.foreground} />
      </Pressable>
      <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{t(`v2.widgets.create.title.${step}`)}</Text>
      <StepPill step={step} testID="create-step-pill" />
    </View>
  )

  if (step === 'final') {
    return (
      <View style={styles.root} testID="widget-edit-form">
        {header}
        <FinalStep
          draft={draft}
          update={update}
          errors={errors}
          content={content}
          describe={describe}
          today={today}
          units={unitChoices(options)}
          shownUnit={shownUnit}
          hasUnit={options.some((option) => hubUnitOf(option) !== null)}
          onEditValue={() => setStep('value')}
          defaultIconKey={defaultIconKey}
          opensDevice={tapOpensDevice(draft, byId)}
          existing={existing}
          dirty={dirty}
          saveMessage={saveProblem !== null ? t(`v2.widgets.save.${saveProblem}`) : dirty ? t('v2.widgets.unsaved') : undefined}
          onSave={save}
          onDiscard={() => {
            setDraft(saved)
            setShown('none')
            setSaveProblem(null)
          }}
          onDelete={() => void remove()}
        />
      </View>
    )
  }

  return (
    <View style={styles.root} testID="widget-edit-form">
      {header}
      <KitScreenScroll keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {step === 'where' ? (
          <WhereStep
            place={draft.place}
            onPick={(place) => {
              update({ place })
              setStep(nextStep('where'))
            }}
          />
        ) : step === 'what' ? (
          <WhatStep
            place={draft.place}
            type={draft.type}
            onPick={(type) => {
              update({ type })
              setStep(nextStep('what'))
            }}
          />
        ) : (
          <ValueStep
            draft={draft}
            update={update}
            errors={errors}
            mainOption={mainOption}
            shownUnit={shownUnit}
            describe={describe}
            today={today}
            onPicked={() => setStep(nextStep('value'))}
            onContinue={leaveValue}
          />
        )}
      </KitScreenScroll>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.lg, paddingBottom: SPACING['3xl'] },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.md },
  title: { flex: 1, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
})
