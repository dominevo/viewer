import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { IconKey } from '@dominevo/types'

import type { PickedDescription } from '../../../components/device-value-picker/device-value-picker-model.js'
import { Button } from '../../../components/ui/Button.js'
import { CatalogIconPicker } from '../../../components/ui/CatalogIconPicker.js'
import { KitScreenScroll } from '../../../components/ui/KitScreenScroll.js'
import { PaletteRoleSwatches } from '../../../components/ui/PaletteRoleSwatches.js'
import { SaveDiscardBar } from '../../../components/ui/SaveDiscardBar.js'
import { Section } from '../../../components/ui/Section.js'
import { SelectRow } from '../../../components/ui/SelectRow.js'
import { StepperRow } from '../../../components/ui/StepperRow.js'
import { TextField } from '../../../components/ui/TextField.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { formatsOf, variantsFor, type WidgetFamily, type WidgetVariant } from '../create-flow.js'
import { DEFAULT_ICON_KEY, type PreviewContent } from '../preview-content.js'
import { MAX_DECIMALS, WIDGET_COLOR_CHOICES, tapsFor, typeHasLook } from '../widget-design-rules.js'
import type { DraftBinding, DraftErrors, WidgetDraft } from '../widget-draft.js'
import { WidgetFamilyPreview } from '../WidgetFamilyPreview.js'
import { GaugeValueRow, ScaleSection, TrendWindowRow } from './GaugeSections.js'

export interface FinalStepProps {
  readonly draft: WidgetDraft
  readonly update: (patch: Partial<WidgetDraft>) => void
  readonly errors: DraftErrors
  readonly content: PreviewContent
  /** What the hub answered about a device end. */
  readonly describe: (binding: DraftBinding) => PickedDescription
  /** The units the values can be shown in; empty when there is no choice. */
  readonly units: readonly string[]
  /** The unit the widget shows. */
  readonly shownUnit: string | null
  /** Back to the Value page (a gauge's value, ends and zones). */
  readonly onEditValue: () => void
  readonly defaultIconKey?: IconKey
  /** A primary-action tap on this device only opens it. */
  readonly opensDevice: boolean
  readonly existing: boolean
  readonly dirty: boolean
  readonly saveMessage: string | undefined
  readonly onSave: () => void
  readonly onDiscard: () => void
  readonly onDelete: () => void
}

/** The home-screen formats are drawn at their real size (155 pt); the pinned stage draws them smaller. */
const HOME_SCALE = 0.62
const HOME_SIZE: Partial<Record<WidgetFamily, { readonly width: number; readonly height: number }>> = {
  small: { width: 155, height: 155 },
  medium: { width: 358, height: 155 },
}

function Stage({ family, children }: { readonly family: WidgetFamily; readonly children: React.ReactNode }): React.JSX.Element {
  const size = HOME_SIZE[family]
  if (size === undefined) return <View style={styles.stage}>{children}</View>
  return (
    <View style={[styles.stage, { width: size.width * HOME_SCALE, height: size.height * HOME_SCALE }]}>
      <View style={[styles.stageInner, { width: size.width, height: size.height, transform: [{ scale: HOME_SCALE }] }]}>{children}</View>
    </View>
  )
}

/**
 * Step 4: the preview of ONE format at the top, then every setting of the design in rows, Save / Discard at the foot.
 * The format row picks which format the preview shows; the design carries every format of its place.
 */
export function FinalStep({
  draft,
  update,
  errors,
  content,
  describe,
  units,
  shownUnit,
  onEditValue,
  defaultIconKey = DEFAULT_ICON_KEY,
  opensDevice,
  existing,
  dirty,
  saveMessage,
  onSave,
  onDiscard,
  onDelete,
}: FinalStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const formats = formatsOf(draft.place)
  const variants = variantsFor(draft.type)
  const look = typeHasLook(draft.type)
  const choices = WIDGET_COLOR_CHOICES.map((c) => ({ id: c.id, role: c.role, label: t(`v2.widgets.color.${c.id}`) }))
  const unitOptions = [{ value: '', label: t('v2.widgets.field.auto') }, ...units.map((u) => ({ value: u, label: u }))]
  const tapOptions = tapsFor(draft.type).map((id) => ({ value: id, label: t(`v2.widgets.tap.${id}`) }))
  const hasWindow = (draft.variant === 'trend' || draft.type === 'line')
  return (
    <View style={styles.root} testID="create-step-final">
      <KitScreenScroll stickyHeaderIndices={[0]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={[styles.sticky, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
          <Stage family={draft.format}>
            <WidgetFamilyPreview family={draft.format} content={content} testID="widget-preview" />
          </Stage>
        </View>
        <View style={styles.body}>
          <Section title={t('v2.widgets.section.basics')} testID="widget-section-basics">
            <View style={styles.fields}>
              <TextField
                label={t('v2.widgets.field.name')}
                placeholder={t('v2.widgets.field.namePlaceholder')}
                value={draft.name}
                maxLength={80}
                error={errors.name === undefined ? undefined : t(`v2.widgets.errors.${errors.name}`)}
                onChangeText={(name) => update({ name })}
                testID="widget-name"
              />
            </View>
            {draft.type === 'gauge' ? <GaugeValueRow draft={draft} errors={errors} shownUnit={shownUnit} describe={describe} onPress={onEditValue} /> : null}
            <SelectRow<WidgetFamily>
              label={t('v2.widgets.create.format.label')}
              options={formats.map((id) => ({ value: id, label: t(`v2.widgets.family.${id}`) }))}
              value={draft.format}
              onChange={(format) => update({ format })}
              presentation="sheet"
              last={variants.length <= 1}
            />
            {variants.length > 1 ? (
              <SelectRow<WidgetVariant>
                label={t('v2.widgets.create.style.label')}
                options={variants.map((id) => ({ value: id, label: t(`v2.widgets.create.variant.${id}`) }))}
                value={draft.variant}
                onChange={(variant) => update({ variant })}
                presentation="sheet"
                last
              />
            ) : null}
          </Section>
          <ScaleSection draft={draft} update={update} />
          {hasWindow ? (
            <Section title={t('v2.widgets.create.window.title')} testID="widget-section-window">
              <TrendWindowRow draft={draft} update={update} />
            </Section>
          ) : null}
          {look ? (
            <Section title={t('v2.widgets.section.look')} testID="widget-section-look">
              <View style={styles.fields}>
                <PaletteRoleSwatches choices={choices} value={draft.color} onChange={(color) => update({ color })} testID="widget-color" />
                <CatalogIconPicker
                  label={t('v2.widgets.field.icon')}
                  defaultLabel={t('v2.widgets.field.iconDefault')}
                  defaultIconKey={defaultIconKey}
                  value={draft.icon}
                  onChange={(icon) => update({ icon })}
                  testID="widget-icon"
                />
              </View>
            </Section>
          ) : null}
          {look && draft.type !== 'control' ? (
            <Section title={t('v2.widgets.section.format')} testID="widget-section-format">
              {units.length === 0 ? null : (
                <SelectRow<string>
                  label={t('v2.widgets.field.unit')}
                  options={unitOptions}
                  value={draft.unit !== null && units.includes(draft.unit) ? draft.unit : ''}
                  onChange={(unit) => update({ unit: unit === '' ? null : unit })}
                />
              )}
              <StepperRow
                label={t('v2.widgets.field.decimals')}
                value={draft.precision ?? -1}
                min={-1}
                max={MAX_DECIMALS}
                formatValue={(v) => (v < 0 ? t('v2.widgets.field.auto') : String(v))}
                onChange={(v) => update({ precision: v < 0 ? null : v })}
                last
              />
            </Section>
          ) : null}
          <Section title={t('v2.widgets.section.tap')} testID="widget-section-tap">
            <SelectRow label={t('v2.widgets.field.tap')} options={tapOptions} value={draft.tap} onChange={(tap) => update({ tap })} last={!opensDevice} />
            {opensDevice ? (
              <View style={styles.fields}>
                <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-tap-hint">{t('v2.widgets.tapOpensDevice')}</Text>
              </View>
            ) : null}
          </Section>
          {existing ? <Button kind="danger" label={t('v2.widgets.delete')} onPress={onDelete} testID="widget-delete" /> : null}
        </View>
      </KitScreenScroll>
      <View style={{ paddingBottom: insets.bottom }}>
        <SaveDiscardBar dirty={dirty} {...(saveMessage !== undefined ? { message: saveMessage } : {})} onSave={onSave} onDiscard={onDiscard} testID="widget-save-bar" />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: SPACING['3xl'] },
  sticky: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.md, paddingBottom: SPACING.lg, gap: SPACING.md, borderBottomWidth: StyleSheet.hairlineWidth, alignItems: 'stretch' },
  stage: { alignSelf: 'center' },
  stageInner: { position: 'absolute', left: 0, top: 0, transformOrigin: 'top left' },
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, gap: SPACING['2xl'] },
  fields: { padding: SPACING.lg, gap: SPACING.lg },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
