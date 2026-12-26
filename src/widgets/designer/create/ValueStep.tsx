import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DeviceValueOption } from '@dominevo/types'

import type { PickedDescription } from '../../../components/device-value-picker/device-value-picker-model.js'
import { CAMERA_REQUIRES } from '../../../components/device-value-picker/picked-devices.js'
import { DeviceValueField } from '../../../components/device-value-picker/DeviceValueField.js'
import { Button } from '../../../components/ui/Button.js'
import { Section } from '../../../components/ui/Section.js'
import { TextField } from '../../../components/ui/TextField.js'
import { ToggleRow } from '../../../components/ui/ToggleRow.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { hasRowRoom, mostValues, stylesFor, writesUnit } from '../slot-styles.js'
import { LABEL_MAX, bindingOf, pickedOf, showsUnits, unitsPatch, type DraftBinding, type DraftErrors, type WidgetDraft } from '../widget-draft.js'
import type { TodayEnds } from '../today-ends.js'
import { fittingItems, searchRequiresFor } from '../value-fit.js'
import { RangeSections } from './GaugeSections.js'
import { LeftOutNote } from './LeftOutNote.js'

export interface ValueStepProps {
  readonly draft: WidgetDraft
  readonly update: (patch: Partial<WidgetDraft>) => void
  readonly errors: DraftErrors
  /** The gauge's own value, so a device end is the same quantity. */
  readonly mainOption: DeviceValueOption | undefined
  /** The unit the gauge shows, which its fixed ends are typed in. */
  readonly shownUnit: string | null
  /** At least one of the values has a unit to write. */
  readonly hasUnit: boolean
  /** What the hub answered about a device end. */
  readonly describe: (binding: DraftBinding) => PickedDescription
  /** Today's minimum and maximum of a gauge's own value. */
  readonly today: TodayEnds
  /** How many values the slot just picked had no room for. */
  readonly leftOut: number
  /** A page with nothing but its pick (a camera, a device's state): go on. */
  readonly onPicked: () => void
  /** Continue was pressed. */
  readonly onContinue: () => void
}

function setBinding(bindings: readonly DraftBinding[], index: number, next: DraftBinding | null): readonly DraftBinding[] {
  if (next === null) return bindings.filter((_, i) => i !== index)
  return index >= bindings.length ? [...bindings, next] : bindings.map((b, i) => (i === index ? next : b))
}

interface RowProps {
  readonly draft: WidgetDraft
  readonly binding: DraftBinding | undefined
  readonly index: number
  readonly caption: boolean
  readonly onChange: (next: DraftBinding | null) => void
  readonly onCaption: (label: string) => void
  readonly onRemove: (() => void) | null
}

/** One value to pick, offered only the devices and values that fit the type. */
function ValueRow({ draft, binding, index, caption, onChange, onCaption, onRemove }: RowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { type } = draft
  return (
    <View style={styles.valueRow}>
      <DeviceValueField
        kind="value"
        multiple={false}
        requires={searchRequiresFor(type)}
        fitItems={(items) => fittingItems(type, items)}
        recentKey={`widget-value-${type}`}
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
    </View>
  )
}

/**
 * The one switch of the unit, right under the value: on the value and on the ends of its range, or on none of them. Where the
 * slot has no place for a unit it rests, and says so.
 */
function UnitSection({ draft, update, shownUnit }: Pick<ValueStepProps, 'draft' | 'update' | 'shownUnit'>): React.JSX.Element {
  const { t } = useTranslation()
  const room = writesUnit(draft, shownUnit)
  return (
    <Section testID="widget-section-unit">
      <ToggleRow
        label={t('v2.widgets.field.showUnit')}
        description={t(!room ? 'v2.widgets.field.showUnitNoRoom' : draft.type === 'gauge' ? 'v2.widgets.field.showUnitHintRange' : 'v2.widgets.field.showUnitHint')}
        value={room && showsUnits(draft)}
        disabled={!room}
        onValueChange={(on) => update(unitsPatch(on))}
        switchTestID="widget-show-unit"
        last
      />
    </Section>
  )
}

/**
 * Step 3: the value (or the camera, or as many rows as the slot draws) and, under it, whether its unit is written. Picking a camera or a
 * device's state goes straight on; anything else goes on with Continue, a list after its rows, a gauge after its ends and zones. The picker lists only what the type can draw, so a gauge never offers a text value.
 */
export function ValueStep({ draft, update, errors, mainOption, shownUnit, hasUnit, describe, today, leftOut, onPicked, onContinue }: ValueStepProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const [pending, setPending] = useState(false)
  const error = errors.value === undefined ? undefined : t(`v2.widgets.errors.${errors.value}`)
  const problem = error === undefined ? null : <Text style={[styles.problem, { color: colors.danger }]}>{error}</Text>
  const most = mostValues(draft)
  // A row of a list has a caption where one of the formats draws it: a line writes the values alone.
  const captions = draft.type === 'list' && hasRowRoom(draft.families)
  const roomier = stylesFor(draft.type, draft.families).map((variant) => ({ variant, max: mostValues({ ...draft, variant }) })).find(({ max }) => max > most)
  const asked = t(`v2.widgets.create.value.lead.${draft.type === 'list' && !captions ? 'listBare' : draft.type}`, { max: most })
  const more = roomier === undefined ? '' : ` ${t('v2.widgets.create.value.roomier', { style: t(`v2.widgets.create.variant.${roomier.variant}`), max: roomier.max })}`
  const lead = (
    <>
      <Text style={[styles.lead, { color: colors.foregroundMuted }]}>{`${asked}${more}`}</Text>
      <LeftOutNote count={leftOut} />
    </>
  )
  const unit = hasUnit ? <UnitSection draft={draft} update={update} shownUnit={shownUnit} /> : null
  const next = (
    <Button label={t('v2.widgets.create.continue')} onPress={onContinue} disabled={draft.bindings.length === 0} testID="create-continue" />
  )

  if (draft.type === 'camera') {
    const first = draft.bindings[0]
    return (
      <View style={styles.root} testID="create-step-value">
        {lead}
        <DeviceValueField
          kind="device"
          multiple={false}
          requires={CAMERA_REQUIRES}
          recentKey="widget-camera"
          title={t('v2.widgets.field.camera')}
          emptyLabel={t('v2.widgets.field.cameraEmpty')}
          value={first === undefined ? [] : [pickedOf(first)]}
          onChange={(picks) => {
            const picked = picks[picks.length - 1]
            update({ bindings: picked === undefined ? [] : [bindingOf(picked)] })
            if (picked !== undefined) onPicked()
          }}
          testID="widget-camera"
        />
        {problem}
        {first === undefined ? null : next}
      </View>
    )
  }

  if (draft.type === 'list') {
    const filled = draft.bindings.length
    const rows = filled + (pending || filled === 0 ? 1 : 0)
    return (
      <View style={styles.root} testID="create-step-value">
        {lead}
        {Array.from({ length: rows }, (_, index) => (
          <ValueRow
            key={index}
            draft={draft}
            index={index}
            binding={draft.bindings[index]}
            caption={captions}
            onChange={(picked) => {
              update({ bindings: setBinding(draft.bindings, index, picked) })
              if (picked !== null) setPending(false)
            }}
            onCaption={(label) => {
              const current = draft.bindings[index]
              if (current !== undefined) update({ bindings: setBinding(draft.bindings, index, { ...current, label }) })
            }}
            onRemove={index >= filled || filled > 1 ? () => (index >= filled ? setPending(false) : update({ bindings: setBinding(draft.bindings, index, null) })) : null}
          />
        ))}
        {filled >= 1 && filled < most && !pending ? (
          <Button kind="secondary" label={t('v2.widgets.field.addRow', { count: filled, max: most })} onPress={() => setPending(true)} testID="widget-add-row" />
        ) : null}
        {unit}
        {problem}
        {filled === 0 ? null : next}
      </View>
    )
  }

  const first = draft.bindings[0]
  const gauge = draft.type === 'gauge'
  return (
    <View style={styles.root} testID="create-step-value">
      {lead}
      <ValueRow
        draft={draft}
        index={0}
        binding={first}
        caption={false}
        onChange={(picked) => {
          update({ bindings: picked === null ? [] : [picked] })
          if (picked !== null && draft.type === 'control') onPicked()
        }}
        onCaption={() => undefined}
        onRemove={null}
      />
      {problem}
      {draft.type === 'control' ? null : unit}
      {gauge ? <RangeSections draft={draft} update={update} errors={errors} mainOption={mainOption} shownUnit={shownUnit} describe={describe} today={today} /> : null}
      {first === undefined ? null : next}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.lg },
  lead: { fontSize: TYPOGRAPHY.size.md },
  valueRow: { gap: SPACING.md },
  problem: { fontSize: TYPOGRAPHY.size.sm },
})
