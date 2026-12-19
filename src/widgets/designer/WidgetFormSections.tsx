import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { WIDGET_TEMPLATES, type WidgetTemplate } from '@dominevo/types/client'
import type { IconKey } from '@dominevo/types'

import { CAMERA_REQUIRES } from '../../components/device-value-picker/picked-devices.js'
import { DeviceValueField } from '../../components/device-value-picker/DeviceValueField.js'
import { Button } from '../../components/ui/Button.js'
import { CatalogIconPicker } from '../../components/ui/CatalogIconPicker.js'
import { NumberOrDeviceField, type NumberOrDeviceValue } from '../../components/ui/NumberOrDeviceField.js'
import { PaletteRoleSwatches } from '../../components/ui/PaletteRoleSwatches.js'
import { Section } from '../../components/ui/Section.js'
import { SelectRow } from '../../components/ui/SelectRow.js'
import { StepperRow } from '../../components/ui/StepperRow.js'
import { TextField } from '../../components/ui/TextField.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { DEFAULT_ICON_KEY } from './preview-content.js'
import {
  MAX_DECIMALS,
  MULTI_MAX_ROWS,
  WIDGET_COLOR_CHOICES,
  WIDGET_UNITS,
  tapsFor,
  templateHasLook,
} from './widget-design-rules.js'
import {
  LABEL_MAX,
  bindingOf,
  pickedOf,
  type DraftBinding,
  type DraftErrors,
  type DraftRangeEnd,
  type WidgetDraft,
} from './widget-draft.js'

export interface SectionsProps {
  readonly draft: WidgetDraft
  readonly update: (patch: Partial<WidgetDraft>) => void
  readonly errors: DraftErrors
  readonly opensDevice: boolean
  /** What "default icon" draws for the picked device (its type's catalogue icon). */
  readonly defaultIconKey?: IconKey
}

function Fields({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <View style={styles.fields}>{children}</View>
}

function Problem({ text }: { readonly text: string | undefined }): React.JSX.Element | null {
  const { colors } = useTheme()
  return text === undefined ? null : <Text style={[styles.problem, { color: colors.danger }]}>{text}</Text>
}

/** The picks that back a draft's value field, in the order the form shows them. */
function setBinding(bindings: readonly DraftBinding[], index: number, next: DraftBinding | null): readonly DraftBinding[] {
  if (next === null) return bindings.filter((_, i) => i !== index)
  return index >= bindings.length ? [...bindings, next] : bindings.map((b, i) => (i === index ? next : b))
}

function ValueRow({
  binding,
  index,
  caption,
  onChange,
  onCaption,
  onRemove,
  error,
}: {
  readonly binding: DraftBinding | undefined
  readonly index: number
  readonly caption: boolean
  readonly onChange: (picked: DraftBinding | null) => void
  readonly onCaption: (label: string) => void
  readonly onRemove: (() => void) | null
  readonly error: string | undefined
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <View style={styles.valueRow}>
      <DeviceValueField
        kind="value"
        multiple={false}
        title={t('v2.widgets.field.value')}
        emptyLabel={t('v2.widgets.field.valueEmpty')}
        value={binding === undefined ? [] : [pickedOf(binding)]}
        onChange={(next) => {
          const picked = next[next.length - 1]
          onChange(picked === undefined ? null : bindingOf(picked, binding?.label))
        }}
        testID={`widget-value-${String(index)}`}
      />
      {caption && binding !== undefined ? (
        <TextField
          label={t('v2.widgets.field.caption')}
          placeholder={t('v2.widgets.field.captionPlaceholder')}
          value={binding.label ?? ''}
          maxLength={LABEL_MAX}
          onChangeText={onCaption}
          testID={`widget-caption-${String(index)}`}
        />
      ) : null}
      {onRemove === null ? null : (
        <Button kind="secondary" label={t('v2.widgets.field.removeRow')} onPress={onRemove} testID={`widget-remove-row-${String(index)}`} />
      )}
      {index === 0 ? <Problem text={error} /> : null}
    </View>
  )
}

export function NameSection({ draft, update, errors }: SectionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const options = WIDGET_TEMPLATES.map((id) => ({ value: id, label: t(`v2.widgets.template.${id}`), detail: t(`v2.widgets.templateHint.${id}`) }))
  return (
    <Section title={t('v2.widgets.section.basics')} testID="widget-section-basics">
      <Fields>
        <TextField
          label={t('v2.widgets.field.name')}
          placeholder={t('v2.widgets.field.namePlaceholder')}
          value={draft.name}
          maxLength={80}
          error={errors.name === undefined ? undefined : t(`v2.widgets.errors.${errors.name}`)}
          onChangeText={(name) => update({ name })}
          testID="widget-name"
        />
      </Fields>
      <SelectRow<WidgetTemplate>
        label={t('v2.widgets.field.template')}
        options={options}
        value={draft.template}
        onChange={(template) => update({ template })}
        presentation="sheet"
        last
      />
    </Section>
  )
}

export function ValueSection({ draft, update, errors }: SectionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const multi = draft.template === 'multi'
  const [pending, setPending] = useState(false)
  const error = errors.value === undefined ? undefined : t(`v2.widgets.errors.${errors.value}`)
  if (draft.template === 'camera-snapshot') {
    const first = draft.bindings[0]
    return (
      <Section title={t('v2.widgets.section.camera')} testID="widget-section-value">
        <Fields>
          <DeviceValueField
            kind="device"
            multiple={false}
            requires={CAMERA_REQUIRES}
            recentKey="widget-camera"
            title={t('v2.widgets.field.camera')}
            emptyLabel={t('v2.widgets.field.cameraEmpty')}
            value={first === undefined ? [] : [pickedOf(first)]}
            onChange={(next) => {
              const picked = next[next.length - 1]
              update({ bindings: picked === undefined ? [] : [bindingOf(picked)] })
            }}
            testID="widget-camera"
          />
          <Problem text={error} />
        </Fields>
      </Section>
    )
  }
  const filled = draft.bindings.length
  // The row being added has no pick yet, so it exists only here, until its value lands in the draft.
  const rows = multi ? filled + (pending || filled === 0 ? 1 : 0) : 1
  return (
    <Section title={t(multi ? 'v2.widgets.section.values' : 'v2.widgets.section.value')} testID="widget-section-value">
      <Fields>
        {Array.from({ length: rows }, (_, index) => (
          <ValueRow
            key={index}
            index={index}
            binding={draft.bindings[index]}
            caption={multi}
            error={error}
            onChange={(next) => {
              update({ bindings: setBinding(draft.bindings, index, next) })
              if (next !== null) setPending(false)
            }}
            onCaption={(label) => {
              const current = draft.bindings[index]
              if (current !== undefined) update({ bindings: setBinding(draft.bindings, index, { ...current, label }) })
            }}
            onRemove={
              multi && (index >= filled || filled > 1)
                ? () => (index >= filled ? setPending(false) : update({ bindings: setBinding(draft.bindings, index, null) }))
                : null
            }
          />
        ))}
        {multi && filled >= 1 && filled < MULTI_MAX_ROWS && !pending ? (
          <Button
            kind="secondary"
            
            label={t('v2.widgets.field.addRow', { count: filled, max: MULTI_MAX_ROWS })}
            onPress={() => setPending(true)}
            testID="widget-add-row"
          />
        ) : null}
      </Fields>
    </Section>
  )
}

function rangeValue(end: DraftRangeEnd): NumberOrDeviceValue {
  return end.kind === 'fixed' ? { kind: 'number', text: end.text } : { kind: 'device', picked: end.binding === null ? null : pickedOf(end.binding) }
}

function rangeEnd(value: NumberOrDeviceValue): DraftRangeEnd {
  return value.kind === 'number'
    ? { kind: 'fixed', text: value.text }
    : { kind: 'device', binding: value.picked === null ? null : bindingOf(value.picked) }
}

export function RangeSection({ draft, update, errors }: SectionsProps): React.JSX.Element | null {
  const { t } = useTranslation()
  if (draft.template !== 'gauge') return null
  const suffix = draft.unit ?? undefined
  return (
    <Section title={t('v2.widgets.section.range')} testID="widget-section-range">
      <Fields>
        <NumberOrDeviceField
          label={t('v2.widgets.field.rangeMin')}
          value={rangeValue(draft.rangeMin)}
          numberSuffix={suffix}
          error={errors.rangeMin === undefined ? undefined : t(`v2.widgets.errors.${errors.rangeMin}`)}
          onChange={(next) => update({ rangeMin: rangeEnd(next) })}
          testID="widget-range-min"
        />
        <NumberOrDeviceField
          label={t('v2.widgets.field.rangeMax')}
          value={rangeValue(draft.rangeMax)}
          numberSuffix={suffix}
          error={errors.rangeMax === undefined ? undefined : t(`v2.widgets.errors.${errors.rangeMax}`)}
          onChange={(next) => update({ rangeMax: rangeEnd(next) })}
          testID="widget-range-max"
        />
        <Text style={styles.note}>{t('v2.widgets.field.rangeHint')}</Text>
      </Fields>
    </Section>
  )
}

export function LookSection({ draft, update, defaultIconKey = DEFAULT_ICON_KEY }: SectionsProps): React.JSX.Element | null {
  const { t } = useTranslation()
  if (!templateHasLook(draft.template)) return null
  const choices = WIDGET_COLOR_CHOICES.map((c) => ({ id: c.id, role: c.role, label: t(`v2.widgets.color.${c.id}`) }))
  return (
    <Section title={t('v2.widgets.section.look')} testID="widget-section-look">
      <Fields>
        <PaletteRoleSwatches choices={choices} value={draft.color} onChange={(color) => update({ color })} testID="widget-color" />
        <CatalogIconPicker
          label={t('v2.widgets.field.icon')}
          defaultLabel={t('v2.widgets.field.iconDefault')}
          defaultIconKey={defaultIconKey}
          value={draft.icon}
          onChange={(icon) => update({ icon })}
          testID="widget-icon"
        />
      </Fields>
    </Section>
  )
}

export function FormatSection({ draft, update }: SectionsProps): React.JSX.Element | null {
  const { t } = useTranslation()
  if (!templateHasLook(draft.template) || draft.template === 'device-state') return null
  const units = [{ value: '', label: t('v2.widgets.field.auto') }, ...WIDGET_UNITS.map((u) => ({ value: u, label: u }))]
  return (
    <Section title={t('v2.widgets.section.format')} testID="widget-section-format">
      <SelectRow<string>
        label={t('v2.widgets.field.unit')}
        options={units}
        value={draft.unit ?? ''}
        onChange={(unit) => update({ unit: unit === '' ? null : unit })}
      />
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
  )
}

export function TapSection({ draft, update, opensDevice }: SectionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const options = tapsFor(draft.template).map((id) => ({ value: id, label: t(`v2.widgets.tap.${id}`) }))
  return (
    <Section title={t('v2.widgets.section.tap')} testID="widget-section-tap">
      <SelectRow label={t('v2.widgets.field.tap')} options={options} value={draft.tap} onChange={(tap) => update({ tap })} last={!opensDevice} />
      {opensDevice ? (
        <View style={styles.fields}>
          <Text style={[styles.note, { color: colors.foregroundMuted }]} testID="widget-tap-hint">{t('v2.widgets.tapOpensDevice')}</Text>
        </View>
      ) : null}
    </Section>
  )
}

const styles = StyleSheet.create({
  fields: { padding: SPACING.lg, gap: SPACING.lg },
  valueRow: { gap: SPACING.md },
  problem: { fontSize: TYPOGRAPHY.size.sm },
  note: { fontSize: TYPOGRAPHY.size.sm },
})
