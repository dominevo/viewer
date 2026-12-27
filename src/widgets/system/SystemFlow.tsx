import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from '../../components/ui/Button.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { Row } from '../../components/ui/Row.js'
import { SaveDiscardBar } from '../../components/ui/SaveDiscardBar.js'
import { Section } from '../../components/ui/Section.js'
import { TextField } from '../../components/ui/TextField.js'
import { useLeaveGuard } from '../../hooks/use-leave-guard.js'
import { useRegisterUnsavedChanges } from '../../hooks/unsaved-changes-guard.js'
import { ChevronLeft } from '../../lib/icons.js'
import { WIDGET_DESIGNS_MAX } from '../../store/widget-designs-store.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { StepPill } from '../designer/create/StepPill.js'
import { WhereStep } from '../designer/create/WhereStep.js'
import { NAME_MAX } from '../designer/widget-draft.js'
import type { SaveResult } from '../designer/widget-save.js'
import { SystemPreview } from './SystemPreview.js'
import { fitsSystemView, type SystemDraft } from './system-widget.js'

export interface SystemFlowProps {
  /** The stored widget, a new one, or a copy that asks for its slot. */
  readonly initial: SystemDraft
  /** `true` when this widget is already in the list. */
  readonly existing: boolean
  readonly copy?: boolean
  readonly onSave: (draft: SystemDraft) => SaveResult
  readonly onDelete: () => void
  readonly onClose: () => void
  /** Back from a new widget's page: to the step it was picked on. */
  readonly onBack?: () => void
  /** Starts a copy of the stored widget; absent when the list has no room for one. */
  readonly onDuplicate?: () => void
}

/**
 * The page of a system widget (planning#1667): the preview of its slot, its name, Save / Discard at the foot. What it shows
 * and where are picked before; a stored one keeps them. A copy asks for its slot first.
 */
export function SystemFlow({ initial, existing, copy = false, onSave, onDelete, onClose, onBack, onDuplicate }: SystemFlowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const insets = useSafeAreaInsets()
  const [step, setStep] = useState<'where' | 'final'>(copy ? 'where' : 'final')
  const [draft, setDraft] = useState(initial)
  const [asked, setAsked] = useState(false)
  const [problem, setProblem] = useState<Exclude<SaveResult, 'saved'> | null>(null)

  const dirty = !existing || draft.name !== initial.name
  const unnamed = draft.name.trim() === ''
  useRegisterUnsavedChanges(dirty)
  const confirmDiscard = (): Promise<boolean> =>
    confirm({ title: t('v2.widgets.discardTitle'), message: t('v2.widgets.discardMessage'), confirmLabel: t('v2.widgets.discardConfirm'), destructive: true })
  useLeaveGuard(dirty, confirmDiscard)

  const save = (): void => {
    setAsked(true)
    if (unnamed) return
    const result = onSave(draft)
    if (result === 'saved') onClose()
    else setProblem(result)
  }

  const back = async (): Promise<void> => {
    if (copy && step === 'final') setStep('where')
    else if (onBack !== undefined) onBack()
    else if (!dirty || (await confirmDiscard())) onClose()
  }

  const remove = async (): Promise<void> => {
    const name = unnamed ? t('v2.widgets.unnamed') : draft.name.trim()
    if (await confirm({ title: t('v2.widgets.deleteTitle', { name }), message: t('v2.widgets.deleteMessage'), confirmLabel: t('v2.widgets.delete'), destructive: true })) onDelete()
  }

  const discard = (): void => {
    if (!existing) {
      onClose()
      return
    }
    setDraft(initial)
    setAsked(false)
    setProblem(null)
  }

  const message = problem !== null ? t(`v2.widgets.save.${problem}`) : dirty ? t('v2.widgets.unsaved') : undefined

  return (
    <View style={styles.root} testID="system-edit-form">
      <View style={styles.header}>
        <Pressable onPress={() => void back()} accessibilityRole="button" accessibilityLabel={t('v2.widgets.create.back')} hitSlop={SPACING.md} testID="create-back">
          <ChevronLeft size={ICON.lg} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>{t(`v2.widgets.create.title.${step}`)}</Text>
        <StepPill step={step} testID="create-step-pill" />
      </View>
      {step === 'where' ? (
        <KitScreenScroll contentContainerStyle={styles.where}>
          <WhereStep
            place={draft.place}
            families={[draft.family]}
            offers={(family) => fitsSystemView(family, draft.view)}
            onPick={(place, family) => {
              setDraft((d) => ({ ...d, place, family }))
              setStep('final')
            }}
          />
        </KitScreenScroll>
      ) : (
        <>
          <KitScreenScroll stickyHeaderIndices={[0]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <View style={[styles.sticky, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
              <SystemPreview place={draft.place} family={draft.family} view={draft.view} />
            </View>
            <View style={styles.body}>
              <Section title={t('v2.widgets.section.basics')} testID="system-section-basics">
                <View style={styles.fields}>
                  <TextField
                    label={t('v2.widgets.field.name')}
                    placeholder={t('v2.widgets.field.namePlaceholder')}
                    value={draft.name}
                    maxLength={NAME_MAX}
                    error={asked && unnamed ? t('v2.widgets.errors.nameRequired') : undefined}
                    onChangeText={(name) => setDraft((d) => ({ ...d, name }))}
                    testID="system-name"
                  />
                </View>
                <Row label={t('v2.widgets.system.shows')} value={t(`v2.widgets.system.view.${draft.view}.title`)} testID="system-shows" />
                <Row label={t('v2.widgets.system.slot')} value={`${t(`v2.widgets.create.where.${draft.place}.title`)} · ${t(`v2.widgets.family.${draft.family}`)}`} last testID="system-slot" />
              </Section>
              {existing ? (
                <View style={styles.duplicate}>
                  <Button kind="secondary" label={t('v2.widgets.duplicate')} onPress={onDuplicate ?? (() => undefined)} disabled={dirty || onDuplicate === undefined} testID="widget-duplicate" />
                  <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-duplicate-note">
                    {onDuplicate === undefined ? t('v2.widgets.list.full', { max: WIDGET_DESIGNS_MAX }) : t(dirty ? 'v2.widgets.duplicateUnsaved' : 'v2.widgets.duplicateNote')}
                  </Text>
                </View>
              ) : null}
              {existing ? <Button kind="danger" label={t('v2.widgets.delete')} onPress={() => void remove()} testID="widget-delete" /> : null}
            </View>
          </KitScreenScroll>
          <View style={{ paddingBottom: insets.bottom }}>
            <SaveDiscardBar dirty={dirty} {...(message === undefined ? {} : { message })} onSave={save} onDiscard={discard} testID="widget-save-bar" />
          </View>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.md },
  title: { flex: 1, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  where: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.lg, paddingBottom: SPACING['3xl'] },
  content: { paddingBottom: SPACING['3xl'] },
  sticky: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.md, paddingBottom: SPACING.lg, borderBottomWidth: StyleSheet.hairlineWidth },
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, gap: SPACING['2xl'] },
  fields: { padding: SPACING.lg },
  duplicate: { gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
