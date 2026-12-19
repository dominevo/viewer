import React, { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { WidgetFamily } from '@dominevo/types/client'

import { indexResolved } from '../../components/device-value-picker/device-value-picker-model.js'
import { useResolvedDevices } from '../../components/device-value-picker/use-device-search.js'
import { Button } from '../../components/ui/Button.js'
import { useConfirm } from '../../components/ui/confirm.js'
import { FilterChips } from '../../components/ui/FilterChips.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { SaveDiscardBar } from '../../components/ui/SaveDiscardBar.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING } from '../../theme/tokens.js'
import { iconKeyForDeviceType } from '../../accessories/accessory-icon-keys.js'
import { useLeaveGuard } from './use-leave-guard.js'
import { buildPreviewContent, DEFAULT_ICON_KEY } from './preview-content.js'
import { familiesFor } from './widget-design-rules.js'
import {
  FormatSection,
  LookSection,
  NameSection,
  RangeSection,
  TapSection,
  ValueSection,
} from './WidgetFormSections.js'
import { WidgetFamilyPreview } from './WidgetFamilyPreview.js'
import { bindingKey, readBindingsOf, readingsOf, tapOpensDevice } from './widget-readings.js'
import { useRegisterUnsavedChanges } from '../../hooks/unsaved-changes-guard.js'
import type { SaveResult } from './widget-save.js'
import { sameDraft, validateDraft, withTemplate, type DraftErrors, type WidgetDraft } from './widget-draft.js'

export interface WidgetEditFormProps {
  /** What the form starts from: the stored design, or a fresh draft. */
  readonly initial: WidgetDraft
  /** `true` when this design is already in the list (Delete exists only then). */
  readonly existing: boolean
  /** What the Save did; the form says so when it was not `saved`. */
  readonly onSave: (draft: WidgetDraft) => SaveResult
  readonly onDelete: () => void
  readonly onClose: () => void
}

const NO_ERRORS: DraftErrors = {}

/** The home-screen families are drawn at their real size (155 pt) in the preview; the pinned strip draws them smaller. */
const HOME_SCALE = 0.62
const HOME_SIZE: Partial<Record<WidgetFamily, { readonly width: number; readonly height: number }>> = {
  small: { width: 155, height: 155 },
  medium: { width: 358, height: 155 },
}

/** The preview at a scale that keeps the pinned strip short; the lock-screen families are already small. */
function ScaledPreview({ family, children }: { readonly family: WidgetFamily; readonly children: React.ReactNode }): React.JSX.Element {
  const size = HOME_SIZE[family]
  if (size === undefined) return <View style={styles.stage}>{children}</View>
  return (
    <View style={[styles.stage, { width: size.width * HOME_SCALE, height: size.height * HOME_SCALE }]}>
      <View style={[styles.stageInner, { width: size.width, height: size.height, transform: [{ scale: HOME_SCALE }] }]}>{children}</View>
    </View>
  )
}

/**
 * WidgetEditForm — one scrolling form for one widget design, its live preview pinned at the top, Save / Discard at the
 * foot. The edits live in a local draft; Save writes the design once, Discard puts the form back to what is stored.
 */
export function WidgetEditForm({ initial, existing, onSave, onDelete, onClose }: WidgetEditFormProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const insets = useSafeAreaInsets()
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [showErrors, setShowErrors] = useState(false)
  const [saveProblem, setSaveProblem] = useState<Exclude<SaveResult, 'saved'> | null>(null)
  const [family, setFamily] = useState<WidgetFamily>('small')

  const dirty = !sameDraft(draft, saved)
  useRegisterUnsavedChanges(dirty)
  const errors = showErrors ? validateDraft(draft) : NO_ERRORS
  const offered = familiesFor(draft.template)
  const shown = offered.includes(family) ? family : (offered[0] ?? 'small')

  const resolved = useResolvedDevices(readBindingsOf(draft).map((b) => b.deviceId), undefined)
  const { byId } = indexResolved(resolved.result)
  const firstDevice = draft.bindings[0] === undefined ? undefined : byId.get(draft.bindings[0].deviceId)
  const defaultIconKey = firstDevice === undefined ? DEFAULT_ICON_KEY : iconKeyForDeviceType(firstDevice.type)
  const content = useMemo(
    () => buildPreviewContent(draft, readingsOf(draft, byId), bindingKey, defaultIconKey),
    [draft, byId, defaultIconKey],
  )

  const update = (patch: Partial<WidgetDraft>): void =>
    setDraft((d) => {
      const next = { ...d, ...patch }
      return patch.template === undefined ? next : withTemplate(next, patch.template)
    })

  const save = (): void => {
    setShowErrors(true)
    if (Object.keys(validateDraft(draft)).length > 0) return
    const result = onSave(draft)
    if (result === 'saved') {
      setSaveProblem(null)
      setSaved(draft)
      // Saved: back to the list (the shell's back leaves the page; the form has no back of its own).
      onClose()
    } else {
      setSaveProblem(result)
    }
  }

  // Any other way out of this screen (header back, swipe back, a page switch) asks first, as the rule editors do.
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

  const props = { draft, update, errors, opensDevice: tapOpensDevice(draft, byId), defaultIconKey }

  return (
    <View style={styles.root} testID="widget-edit-form">
      <KitScreenScroll
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={[styles.sticky, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
          <FilterChips
            mode="single"
            options={offered.map((id) => ({ id, label: t(`v2.widgets.family.${id}`) }))}
            selected={[shown]}
            onChange={(next) => {
              const picked = offered.find((id) => id === next[0])
              if (picked !== undefined) setFamily(picked)
            }}
            wrap
            testID="widget-family-chips"
          />
          <ScaledPreview family={shown}>
            <WidgetFamilyPreview family={shown} content={content} testID="widget-preview" />
          </ScaledPreview>
        </View>
        <View style={styles.body}>
          <NameSection {...props} />
          <ValueSection {...props} />
          <RangeSection {...props} />
          <LookSection {...props} />
          <FormatSection {...props} />
          <TapSection {...props} />
          {existing ? (
            <Button kind="danger" label={t('v2.widgets.delete')} onPress={() => void remove()} testID="widget-delete" />
          ) : null}
        </View>
      </KitScreenScroll>
      <View style={{ paddingBottom: insets.bottom }}>
        <SaveDiscardBar
          dirty={dirty}
          message={saveProblem !== null ? t(`v2.widgets.save.${saveProblem}`) : dirty ? t('v2.widgets.unsaved') : undefined}
          onSave={save}
          onDiscard={() => {
            setDraft(saved)
            setShowErrors(false)
            setSaveProblem(null)
          }}
          testID="widget-save-bar"
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: SPACING['3xl'] },
  sticky: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
    gap: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'stretch',
  },
  stage: { alignSelf: 'center' },
  stageInner: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, gap: SPACING['2xl'] },
})
