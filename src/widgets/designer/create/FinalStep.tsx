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
import { ToggleRow } from '../../../components/ui/ToggleRow.js'
import { WIDGET_DESIGNS_MAX } from '../../../store/widget-designs-store.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import type { WidgetVariant } from '../create-flow.js'
import { LeftOutNote } from './LeftOutNote.js'
import { DEFAULT_ICON_KEY, type PreviewContent } from '../preview-content.js'
import { hasRowRoom, keepsValues, mostValues, stylesFor } from '../slot-styles.js'
import { MAX_DECIMALS, WIDGET_COLOR_CHOICES, tapsFor, typeHasLook } from '../widget-design-rules.js'
import type { TodayEnds } from '../today-ends.js'
import { NAME_MAX, TITLE_MAX, type DraftBinding, type DraftErrors, type WidgetDraft } from '../widget-draft.js'
import { ScaleSection, TrendWindowRow, ValueSummaryRow } from './GaugeSections.js'
import { PreviewStage } from './PreviewStage.js'

export interface FinalStepProps {
  readonly draft: WidgetDraft
  readonly update: (patch: Partial<WidgetDraft>) => void
  readonly errors: DraftErrors
  readonly content: PreviewContent
  /** What the hub answered about a device end. */
  readonly describe: (binding: DraftBinding) => PickedDescription
  /** Today's minimum and maximum of the value. */
  readonly today: TodayEnds
  /** The units the values can be shown in; empty when there is no choice. */
  readonly units: readonly string[]
  /** The unit the widget shows. */
  readonly shownUnit: string | null
  /** Back to the Value page (the value, its unit, a gauge's ends and zones). */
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
  /** How many values the slot just picked had no room for. */
  readonly leftOut: number
  /** Makes a copy of a stored widget for another slot; `null` when the list has no room for one. */
  readonly onDuplicate: (() => void) | null
}

/**
 * Step 4: the preview of the slot at the top, then every setting of the design in rows, Save / Discard at the foot.
 */
export function FinalStep({
  draft,
  update,
  errors,
  content,
  describe,
  today,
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
  leftOut,
  onDuplicate,
}: FinalStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const styled = stylesFor(draft.type, draft.families)
  const variants = styled.filter((variant) => variant === draft.variant || keepsValues(draft, { variant }))
  const tooSmall = styled.find((variant) => !variants.includes(variant))
  // Any title takes the same room: one letter stands for it. A title already there can always be changed.
  const titled = { ...draft, title: 'T' }
  const titleFits = draft.title !== '' || keepsValues(draft, { title: titled.title })
  const rows = hasRowRoom(draft.families)
  const look = typeHasLook(draft.type)
  const choices = WIDGET_COLOR_CHOICES.map((c) => ({ id: c.id, role: c.role, label: t(`v2.widgets.color.${c.id}`) }))
  const unitOptions = [{ value: '', label: t('v2.widgets.field.auto') }, ...units.map((u) => ({ value: u, label: u }))]
  const tapOptions = tapsFor(draft.type).map((id) => ({ value: id, label: t(`v2.widgets.tap.${id}`) }))
  // Offered when the hub knows the field, or when it is already on, so it can be turned off.
  const offersToday = rows && draft.type === 'value' && draft.variant === 'number' && (today.answer.kind === 'known' || draft.showToday)
  const nothingToday = today.answer.kind === 'known' && today.answer.extremes === null
  const hasWindow = (draft.variant === 'trend' || draft.type === 'line')
  return (
    <View style={styles.root} testID="create-step-final">
      <KitScreenScroll stickyHeaderIndices={[0]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={[styles.sticky, { backgroundColor: colors.background, borderBottomColor: colors.borderSubtle }]}>
          <PreviewStage place={draft.place} families={draft.families} content={content} />
        </View>
        <View style={styles.body}>
          <Section title={t('v2.widgets.section.basics')} testID="widget-section-basics">
            <View style={styles.fields}>
              <TextField
                label={t('v2.widgets.field.name')}
                placeholder={t('v2.widgets.field.namePlaceholder')}
                value={draft.name}
                maxLength={NAME_MAX}
                error={errors.name === undefined ? undefined : t(`v2.widgets.errors.${errors.name}`)}
                onChangeText={(name) => update({ name })}
                testID="widget-name"
              />
            </View>
            <ValueSummaryRow draft={draft} errors={errors} shownUnit={shownUnit} describe={describe} today={today} onPress={onEditValue} last={variants.length <= 1} />
            {variants.length > 1 ? (
              <SelectRow<WidgetVariant>
                label={t('v2.widgets.create.style.label')}
                options={variants.map((id) => ({ value: id, label: t(`v2.widgets.create.variant.${id}`) }))}
                value={draft.variant}
                onChange={(variant) => update({ variant })}
                last
              />
            ) : null}
            {tooSmall === undefined && leftOut === 0 ? null : (
              <View style={styles.fields}>
                <LeftOutNote count={leftOut} />
                {tooSmall === undefined ? null : (
                  <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-style-note">
                    {t('v2.widgets.create.style.tooSmall', { style: t(`v2.widgets.create.variant.${tooSmall}`), max: mostValues({ ...draft, variant: tooSmall }) })}
                  </Text>
                )}
              </View>
            )}
          </Section>
          {draft.type !== 'list' || !rows ? null : (
            <Section title={t('v2.widgets.field.title')} testID="widget-section-title">
              <View style={styles.fields}>
                {titleFits ? (
                  <TextField
                    label={t('v2.widgets.field.title')}
                    placeholder={t('v2.widgets.field.titlePlaceholder')}
                    value={draft.title}
                    maxLength={TITLE_MAX}
                    onChangeText={(title) => update({ title })}
                    testID="widget-title"
                  />
                ) : (
                  <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-title-note">
                    {t('v2.widgets.field.titleNoRoom', { max: mostValues(titled) })}
                  </Text>
                )}
              </View>
            </Section>
          )}
          <ScaleSection draft={draft} update={update} />
          {offersToday ? (
            <Section title={t('v2.widgets.create.today.section')} testID="widget-section-today">
              <ToggleRow
                label={t('v2.widgets.create.today.label')}
                description={t(nothingToday ? 'v2.widgets.create.today.nothing' : 'v2.widgets.create.today.under')}
                value={draft.showToday}
                onValueChange={(showToday) => update({ showToday })}
                switchTestID="widget-show-today"
                last
              />
            </Section>
          ) : null}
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
          {!existing ? null : (
            <View style={styles.duplicate}>
              <Button kind="secondary" label={t('v2.widgets.duplicate')} onPress={onDuplicate ?? (() => undefined)} disabled={dirty || onDuplicate === null} testID="widget-duplicate" />
              <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-duplicate-note">
                {onDuplicate === null
                  ? t('v2.widgets.list.full', { max: WIDGET_DESIGNS_MAX })
                  : t(dirty ? 'v2.widgets.duplicateUnsaved' : draft.families.length > 1 ? 'v2.widgets.duplicateNoteSeveral' : 'v2.widgets.duplicateNote')}
              </Text>
            </View>
          )}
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
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, gap: SPACING['2xl'] },
  fields: { padding: SPACING.lg, gap: SPACING.lg },
  duplicate: { gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
