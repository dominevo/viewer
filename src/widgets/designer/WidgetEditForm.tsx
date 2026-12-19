import React, { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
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
import { buildPreviewContent } from './preview-content.js'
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
import { sameDraft, validateDraft, withTemplate, type DraftErrors, type WidgetDraft } from './widget-draft.js'

export interface WidgetEditFormProps {
  /** What the form starts from: the stored design, or a fresh draft. */
  readonly initial: WidgetDraft
  /** `true` when this design is already in the list (Delete exists only then). */
  readonly existing: boolean
  readonly onSave: (draft: WidgetDraft) => void
  readonly onDelete: () => void
  readonly onClose: () => void
}

const NO_ERRORS: DraftErrors = {}

/**
 * WidgetEditForm — one scrolling form for one widget design, its live preview pinned at the top, Save / Discard at the
 * foot. The edits live in a local draft; Save writes the design once, Discard puts the form back to what is stored.
 */
export function WidgetEditForm({ initial, existing, onSave, onDelete, onClose }: WidgetEditFormProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const confirm = useConfirm()
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [showErrors, setShowErrors] = useState(false)
  const [family, setFamily] = useState<WidgetFamily>('small')

  const dirty = !sameDraft(draft, saved)
  const errors = showErrors ? validateDraft(draft) : NO_ERRORS
  const offered = familiesFor(draft.template)
  const shown = offered.includes(family) ? family : (offered[0] ?? 'small')

  const resolved = useResolvedDevices(readBindingsOf(draft).map((b) => b.deviceId), undefined)
  const { byId } = indexResolved(resolved.result)
  const content = useMemo(
    () => buildPreviewContent(draft, readingsOf(draft, byId), bindingKey),
    [draft, byId],
  )

  const update = (patch: Partial<WidgetDraft>): void =>
    setDraft((d) => {
      const next = { ...d, ...patch }
      return patch.template === undefined ? next : withTemplate(next, patch.template)
    })

  const save = (): void => {
    setShowErrors(true)
    if (Object.keys(validateDraft(draft)).length > 0) return
    onSave(draft)
    setSaved(draft)
  }

  const back = async (): Promise<void> => {
    if (dirty) {
      const leave = await confirm({
        title: t('v2.widgets.discardTitle'),
        message: t('v2.widgets.discardMessage'),
        confirmLabel: t('v2.widgets.discardConfirm'),
        destructive: true,
      })
      if (!leave) return
    }
    onClose()
  }

  const remove = async (): Promise<void> => {
    const yes = await confirm({
      title: t('v2.widgets.deleteTitle', { name: draft.name.trim() === '' ? t('v2.widgets.unnamed') : draft.name.trim() }),
      message: t('v2.widgets.deleteMessage'),
      confirmLabel: t('v2.widgets.delete'),
      destructive: true,
    })
    if (yes) onDelete()
  }

  const props = { draft, update, errors, opensDevice: tapOpensDevice(draft, byId) }

  return (
    <View style={styles.root} testID="widget-edit-form">
      <KitScreenScroll
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={[styles.sticky, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
          <Button
            kind="secondary"
            label={existing ? t('v2.widgets.backToList') : t('v2.widgets.cancelNew')}
            onPress={() => void back()}
            testID="widget-back"
          />
          <FilterChips
            mode="single"
            options={offered.map((id) => ({ id, label: t(`v2.widgets.family.${id}`) }))}
            selected={[shown]}
            onChange={(next) => {
              const picked = offered.find((id) => id === next[0])
              if (picked !== undefined) setFamily(picked)
            }}
            testID="widget-family-chips"
          />
          <View style={styles.stage}>
            <WidgetFamilyPreview family={shown} content={content} testID="widget-preview" />
          </View>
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
      <SaveDiscardBar
        dirty={dirty}
        message={dirty ? t('v2.widgets.unsaved') : undefined}
        onSave={save}
        onDiscard={() => {
          setDraft(saved)
          setShowErrors(false)
        }}
        testID="widget-save-bar"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: SPACING['3xl'] },
  sticky: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingVertical: SPACING.lg,
    gap: SPACING.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-start',
  },
  stage: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: SPACING.md },
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, gap: SPACING['2xl'] },
})
