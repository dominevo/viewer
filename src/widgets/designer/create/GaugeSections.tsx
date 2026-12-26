import React, { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { DeviceValueOption } from '@dominevo/types'

import type { PickedDescription } from '../../../components/device-value-picker/device-value-picker-model.js'
import { pickedLabel, type PickedLabelT } from '../../../components/device-value-picker/picked-label.js'
import { Button } from '../../../components/ui/Button.js'
import { PaletteRoleSwatches } from '../../../components/ui/PaletteRoleSwatches.js'
import { Row } from '../../../components/ui/Row.js'
import { Section } from '../../../components/ui/Section.js'
import { SelectRow } from '../../../components/ui/SelectRow.js'
import { ToggleRow } from '../../../components/ui/ToggleRow.js'
import { PALETTE_ROLES, type PaletteRoleId } from '../../../theme/palette-roles.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import {
  DEFAULT_SCALE_ROLES,
  MAX_ZONE_THRESHOLDS,
  RING_FILLS,
  SINGLE_SCALE,
  TREND_WINDOWS,
  valuePageErrors,
  type DraftBinding,
  type DraftErrors,
  type DraftRangeEnd,
  type DraftScale,
  type RingFill,
  type TrendWindow,
  type WidgetDraft,
} from '../widget-draft.js'
import { NO_READING, TODAY_KEY } from '../preview-content.js'
import { usesToday, withToday, type RangeEnds, type TodayEnds } from '../today-ends.js'
import { RangeEndSheet } from './RangeEndSheet.js'

interface SectionProps {
  readonly draft: WidgetDraft
  readonly update: (patch: Partial<WidgetDraft>) => void
  readonly errors: DraftErrors
  readonly mainOption: DeviceValueOption | undefined
  /** The unit the gauge shows, which its fixed ends are typed in. */
  readonly shownUnit: string | null
  /** What the hub answered about a device end, so its row names the device and its value. */
  readonly describe: (binding: DraftBinding) => PickedDescription
  /** Today's minimum and maximum of the gauge's own value, when the hub can tell them. */
  readonly today: TodayEnds
}

type OpenEnd = 'min' | 'max' | 0 | 1 | null

interface EndSummary {
  /** The number at the right of the row: the typed one, or the device's reading. */
  readonly value?: string
  /** The device value the end is taken from. */
  readonly description?: string
}

function summaryOf(end: DraftRangeEnd, suffix: string | undefined, describe: SectionProps['describe'], today: TodayEnds, t: PickedLabelT): EndSummary {
  if (end.kind === 'today') return { value: today.readings.get(TODAY_KEY[end.of]) ?? NO_READING }
  if (end.kind === 'device') {
    if (end.binding === null) return { value: t('v2.widgets.create.end.unset') }
    const picked = describe(end.binding)
    return { description: pickedLabel(picked, t, false), ...(picked.reading !== null ? { value: picked.reading } : {}) }
  }
  const text = end.text.trim()
  if (text === '') return { value: t('v2.widgets.create.end.unset') }
  return { value: suffix === undefined ? text : `${text} ${suffix}` }
}

type ValueSummaryProps = Pick<SectionProps, 'draft' | 'errors' | 'shownUnit' | 'describe' | 'today'> & {
  readonly onPress: () => void
  readonly last: boolean
}

/** What the widget shows (and between which ends, for a gauge), in one row of the last page: it opens the Value page, where the unit is too. */
export function ValueSummaryRow({ draft, errors, shownUnit, describe, today, onPress, last }: ValueSummaryProps): React.JSX.Element {
  const { t } = useTranslation()
  const suffix = shownUnit ?? undefined
  const gauge = draft.type === 'gauge'
  const picked = draft.bindings.map((binding) => pickedLabel(describe(binding), t, false)).join(', ')
  const range = [draft.rangeMin, draft.rangeMax].map((end) => summaryOf(end, suffix, describe, today, t).value ?? NO_READING).join(' – ')
  const problem = Object.keys(valuePageErrors(errors)).length > 0
  return (
    <Row
      label={t(gauge ? 'v2.widgets.create.valueAndRange' : draft.type === 'camera' ? 'v2.widgets.field.camera' : 'v2.widgets.field.value')}
      description={picked === '' ? t(draft.type === 'camera' ? 'v2.widgets.field.cameraEmpty' : 'v2.widgets.field.valueEmpty') : picked}
      {...(gauge ? { value: range } : {})}
      {...(problem ? { error: t('v2.widgets.errors.incomplete') } : {})}
      onPress={onPress}
      wrap
      last={last}
      testID="widget-value-and-range"
    />
  )
}

/** The ends of a gauge and, for the zones variant, its thresholds: each a fixed number or a device value. */
export function RangeSections({ draft, update, errors, mainOption, shownUnit, describe, today }: SectionProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const [open, setOpen] = useState<OpenEnd>(null)
  // The ends there were before today's replaced them, so switching back loses nothing.
  const [before, setBefore] = useState<RangeEnds | null>(null)
  if (draft.type !== 'gauge') return null
  const suffix = shownUnit ?? undefined
  const zones = draft.variant === 'zones'
  const onToday = usesToday(draft)
  const offersToday = draft.bindings.length > 0 && (today.answer.kind === 'known' || onToday)
  const nothingToday = today.answer.kind === 'known' && today.answer.extremes === null
  const setToday = (on: boolean): void => {
    setBefore(on ? { rangeMin: draft.rangeMin, rangeMax: draft.rangeMax } : null)
    update(withToday(draft, on, before, mainOption))
  }
  /** Today's end is the hub's to tell: its row shows it and opens nothing. */
  const opens = (end: DraftRangeEnd, which: OpenEnd): { readonly onPress?: () => void } => (end.kind === 'today' ? {} : { onPress: () => setOpen(which) })
  const setZone = (index: number, end: DraftRangeEnd): void => update({ zones: draft.zones.map((z, i) => (i === index ? end : z)) })
  const error = (key: 'rangeMin' | 'rangeMax' | 'zone0' | 'zone1'): string | undefined => (errors[key] === undefined ? undefined : t(`v2.widgets.errors.${errors[key]}`))
  const errorOf = (key: Parameters<typeof error>[0]): { readonly error?: string } => {
    const message = error(key)
    return message === undefined ? {} : { error: message }
  }
  const sheet = (): React.JSX.Element | null => {
    if (open === null) return null
    const isZone = typeof open === 'number'
    const end = open === 'min' ? draft.rangeMin : open === 'max' ? draft.rangeMax : (draft.zones[open] ?? draft.rangeMin)
    if (end.kind === 'today') return null
    const title = open === 'min' ? t('v2.widgets.field.rangeMin') : open === 'max' ? t('v2.widgets.field.rangeMax') : t('v2.widgets.create.zone.threshold', { count: open + 1 })
    const sheetError = error(open === 'min' ? 'rangeMin' : open === 'max' ? 'rangeMax' : open === 0 ? 'zone0' : 'zone1')
    return (
      <RangeEndSheet
        visible
        title={title}
        end={end}
        main={mainOption}
        {...(suffix !== undefined ? { suffix } : {})}
        {...(sheetError !== undefined ? { error: sheetError } : {})}
        onChange={(next) => {
          if (open === 'min') update({ rangeMin: next })
          else if (open === 'max') update({ rangeMax: next })
          else if (isZone) setZone(open, next)
        }}
        onClose={() => setOpen(null)}
      />
    )
  }
  return (
    <>
      <Section title={t('v2.widgets.section.range')} testID="widget-section-range">
        {offersToday ? (
          <ToggleRow
            label={t('v2.widgets.create.today.label')}
            description={t(nothingToday ? 'v2.widgets.create.today.nothing' : 'v2.widgets.create.today.hint')}
            value={onToday}
            onValueChange={setToday}
            switchTestID="widget-today-ends"
          />
        ) : null}
        <Row label={t('v2.widgets.field.rangeMin')} {...summaryOf(draft.rangeMin, suffix, describe, today, t)} {...errorOf('rangeMin')} {...opens(draft.rangeMin, 'min')} testID="widget-range-min" />
        <Row label={t('v2.widgets.field.rangeMax')} {...summaryOf(draft.rangeMax, suffix, describe, today, t)} {...errorOf('rangeMax')} {...opens(draft.rangeMax, 'max')} last testID="widget-range-max" />
      </Section>
      {zones ? (
        <Section title={t('v2.widgets.create.zone.title')} testID="widget-section-zones">
          {draft.zones.map((end, index) => (
            <Row
              key={index}
              label={t('v2.widgets.create.zone.threshold', { count: index + 1 })}
              {...summaryOf(end, suffix, describe, today, t)}
              {...errorOf(index === 0 ? 'zone0' : 'zone1')}
              onPress={() => setOpen(index === 0 ? 0 : 1)}
              last={index === draft.zones.length - 1 && draft.zones.length >= MAX_ZONE_THRESHOLDS}
              testID={`widget-zone-${String(index)}`}
            />
          ))}
          <View style={styles.actions}>
            {draft.zones.length < MAX_ZONE_THRESHOLDS ? (
              <Button kind="secondary" label={t('v2.widgets.create.zone.add')} onPress={() => update({ zones: [...draft.zones, { kind: 'fixed', text: '' }] })} testID="widget-zone-add" />
            ) : null}
            {draft.zones.length > 1 ? (
              <Button kind="secondary" label={t('v2.widgets.create.zone.remove')} onPress={() => update({ zones: draft.zones.slice(0, -1) })} testID="widget-zone-remove" />
            ) : null}
          </View>
        </Section>
      ) : null}
      {sheet()}
    </>
  )
}

/** The window a trend or a chart looks back over. */
export function TrendWindowRow({ draft, update }: Pick<SectionProps, 'draft' | 'update'>): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <SelectRow<TrendWindow>
      label={t('v2.widgets.create.window.label')}
      options={TREND_WINDOWS.map((id) => ({ value: id, label: t(`v2.widgets.create.window.${id}`) }))}
      value={draft.trendWindow}
      onChange={(trendWindow) => update({ trendWindow })}
    />
  )
}

type ScaleMode = DraftScale['mode']

function roleChoices(t: (key: string) => string): readonly { readonly id: PaletteRoleId; readonly role: PaletteRoleId; readonly label: string }[] {
  return PALETTE_ROLES.map((role) => ({ id: role, role, label: t(`v2.widgets.create.role.${role}`) }))
}

/**
 * The colour of a ring or a bar: the single look colour, a gradient between roles, or the colour of the value on a
 * scale. Every stop is a shared palette role, never a free colour.
 */
export function ScaleSection({ draft, update }: Pick<SectionProps, 'draft' | 'update'>): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  if (draft.type !== 'gauge' || draft.variant === 'zones' || draft.variant === 'stack') return null
  const { scale } = draft
  const choices = roleChoices(t)
  const setMode = (mode: ScaleMode): void => {
    if (mode === 'single') return update({ scale: SINGLE_SCALE })
    update({ scale: scale.mode === 'single' ? { mode, ...DEFAULT_SCALE_ROLES, mid: null } : { ...scale, mode } })
  }
  const patch = (next: Partial<Omit<Extract<DraftScale, { readonly mode: 'gradient' | 'value' }>, 'mode'>>): void => {
    if (scale.mode !== 'single') update({ scale: { ...scale, ...next } })
  }
  return (
    <Section title={t('v2.widgets.create.scale.title')} testID="widget-section-scale">
      {draft.variant !== 'arc' ? null : (
        <SelectRow<RingFill>
          label={t('v2.widgets.create.fill.label')}
          options={RING_FILLS.map((fill) => ({ value: fill, label: t(`v2.widgets.create.fill.${fill}`) }))}
          value={draft.ringFill}
          onChange={(ringFill) => update({ ringFill })}
        />
      )}
      <SelectRow<ScaleMode>
        label={t('v2.widgets.create.scale.label')}
        options={[
          { value: 'single', label: t('v2.widgets.create.scale.single') },
          { value: 'gradient', label: t('v2.widgets.create.scale.gradient') },
          { value: 'value', label: t('v2.widgets.create.scale.value') },
        ]}
        value={scale.mode}
        onChange={setMode}
        last={scale.mode === 'single'}
      />
      {scale.mode === 'single' ? null : (
        <View style={styles.stops}>
          <Text style={[styles.stop, { color: colors.foregroundMuted }]}>{t('v2.widgets.create.scale.from')}</Text>
          <PaletteRoleSwatches choices={choices} value={scale.from} onChange={(from) => patch({ from })} testID="widget-scale-from" />
          <ToggleRow label={t('v2.widgets.create.scale.mid')} value={scale.mid !== null} onValueChange={(on) => patch({ mid: on ? 'warning' : null })} />
          {scale.mid === null ? null : <PaletteRoleSwatches choices={choices} value={scale.mid} onChange={(mid) => patch({ mid })} testID="widget-scale-mid" />}
          <Text style={[styles.stop, { color: colors.foregroundMuted }]}>{t('v2.widgets.create.scale.to')}</Text>
          <PaletteRoleSwatches choices={choices} value={scale.to} onChange={(to) => patch({ to })} testID="widget-scale-to" />
        </View>
      )}
    </Section>
  )
}

const styles = StyleSheet.create({
  actions: { padding: SPACING.lg, gap: SPACING.md },
  stops: { padding: SPACING.lg, gap: SPACING.lg },
  stop: { fontSize: TYPOGRAPHY.size.sm },
})
