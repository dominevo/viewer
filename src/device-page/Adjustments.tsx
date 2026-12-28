/**
 * The adjustments of a device page: a level is a slider, a temperature a stepper, a choice a row of segments (or a list
 * when it is long), an on / off a pair of segments, a free number or text a field. The first choice of the page wears the
 * device's tone; the others are neutral. A value the device has not reported marks nothing.
 */
import React, { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroControl } from '@dominevo/types'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { RowsMenu } from '../components/ui/RowsMenu.js'
import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import { SELECT_MENU_MIN_WIDTH } from '../components/ui/SelectRow.js'
import { Slider } from '../components/ui/Slider.js'
import { useMenuAnchor } from '../components/ui/use-menu-anchor.js'
import { tilePaint } from '../device-levels/row-paint.js'
import { HeroValueEditor } from '../hero/HeroValueEditor.js'
import { deviceTone, type DeviceTone } from '../hero/device-tone.js'
import { heroText, toneColor, type HeroLocale } from '../hero/hero-view.js'
import type { HeroCaller } from '../hero/use-hero.js'
import { ChevronDown, ChevronLeft, ChevronRight, Minus, Plus } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { fitsSegments, isStepped, levelText, numberRange, stepBy, stepFrom, optionLabel, pickerOptions } from './adjust-model.js'
import { CommandFailure } from './CommandFailure.js'
import { SETTING_ID } from './page-compose.js'
import { statedControl } from './page-parts.js'
import type { AdjustBlock, AdjustControl, HeroPill, PageLabel } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

export interface AdjustmentsProps {
  readonly blocks: readonly AdjustBlock[]
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly lit: boolean
  readonly offline: boolean
  /** The controls that are drawn and take no press now. */
  readonly held: ReadonlySet<string>
}

export interface ControlProps<C> {
  readonly control: C
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly disabled: boolean
  /** The fill and ink of the chosen part. */
  readonly paint: { readonly fill: string; readonly ink: string }
}

type Kind<K extends HeroControl['kind']> = Extract<HeroControl, { readonly kind: K }>

export function Adjustments({ blocks, locale, commands, tone, lit, offline, held }: AdjustmentsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const words = (label: PageLabel): string => ('text' in label ? label.text : t(label.key))
  const litPaint = tilePaint({ tone: tone === 'muted' ? 'primary' : tone, lit: true, offline: false }, colors)
  const toned = { fill: litPaint.background, ink: litPaint.foreground }
  const neutral = { fill: colors.background, ink: colors.foreground }
  // A level of a device that is off, or may be, is still set: it only does not look lit.
  const { ownPower } = commands.shown
  const level = ownPower !== null && ownPower.on !== true ? { ...toned, fill: colors.foregroundMuted } : toned
  const firstPicker = blocks.flatMap((b) => b.controls).find((c) => c.kind === 'picker')?.id
  return (
    <View style={styles.list}>
      {blocks.map((block, index) => (
        <View key={block.key} style={styles.block}>
          {block.group !== null && block.group !== blocks[index - 1]?.group ? (
            <Text accessibilityRole="header" style={[styles.group, { color: colors.foreground }]}>
              {block.group}
            </Text>
          ) : null}
          {block.heading === null ? null : (
            <View style={styles.head}>
              <Text style={[styles.label, { color: colors.foreground }]}>{words(block.heading.label)}</Text>
              {block.heading.value === null ? null : <Text style={[styles.value, TABULAR, { color: colors.foreground }]}>{block.heading.value}</Text>}
            </View>
          )}
          {block.pills.length === 0 ? null : <Pills pills={block.pills} locale={locale} />}
          {block.controls.map((control) => (
            <View key={control.id} style={styles.control}>
              <AdjustControlView
                control={control}
                locale={locale}
                commands={commands}
                disabled={offline || held.has(control.id) || commands.runningId !== null}
                paint={control.kind === 'slider' ? level : control.id === firstPicker && lit ? toned : neutral}
              />
              <CommandFailure id={control.id} commands={commands} />
            </View>
          ))}
        </View>
      ))}
    </View>
  )
}

function AdjustControlView({ control, ...rest }: ControlProps<AdjustControl>): React.JSX.Element {
  switch (control.kind) {
    case 'slider':
      if (isStepped(control)) return <Stepped control={control} {...rest} />
      return control.id === SETTING_ID ? <SteppedLevel control={control} {...rest} /> : <Level control={control} {...rest} />
    case 'picker':
      return <Choice control={control} {...rest} />
    case 'toggle':
      return <OnOff control={control} {...rest} />
    case 'number':
    case 'text':
      return <Typed control={control} {...rest} />
  }
}

/** The decimals the hub states for a setting; every other level has as many as it needs. */
function precisionOf(control: AdjustControl, commands: PageCommands): number | null {
  return control.id === SETTING_ID ? (statedControl(commands.shown)?.precision ?? null) : null
}

function Label({ text, value, busy = false }: { readonly text: string; readonly value?: string; readonly busy?: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: colors.foreground }]}>{text}</Text>
      {busy ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : null}
      {value === undefined ? null : <Text style={[styles.value, TABULAR, { color: colors.foreground }]}>{value}</Text>}
    </View>
  )
}

function Level({ control, locale, commands, disabled, paint }: ControlProps<Kind<'slider'>>): React.JSX.Element {
  const { i18n } = useTranslation()
  const [preview, setPreview] = useState<number | null>(null)
  const shown = preview ?? control.value
  const text = levelText(shown, control.unit, i18n.language, control.step, precisionOf(control, commands))
  const label = heroText(control.label, locale)
  return (
    <>
      <Label text={label} value={text} busy={commands.runningId === control.id} />
      <Slider
        label={label}
        valueText={text}
        value={shown}
        min={control.min}
        max={control.max}
        step={control.step}
        onPreview={setPreview}
        onCommit={(value) => void commands.set(control, value)}
        disabled={disabled}
        fill={paint.fill}
        testID={`device-page-${control.id}`}
      />
    </>
  )
}

export interface StepLineProps {
  readonly id: string
  readonly label: string
  readonly text: string
  /** Where a press down or up goes; `null` = no further that way. */
  readonly down: number | null
  readonly up: number | null
  readonly busy: boolean
  readonly disabled: boolean
  readonly onStep: (value: number) => void
  /** What the two buttons do, where they move along something and not up and down an amount: arrows then. */
  readonly names?: StepNames
}

interface StepNames {
  readonly down: string
  readonly up: string
}

/** A value between a minus and a plus. */
export function StepLine({ id, label, text, down, up, busy, disabled, onStep, names }: StepLineProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={[styles.stepper, { backgroundColor: colors.surfaceHover }]}>
        <StepButton id={id} label={label} direction="down" next={down} disabled={disabled} onStep={onStep} names={names} />
        <View style={styles.stepValue}>
          {busy ? <ActivityIndicator size="small" color={colors.foreground} /> : <Text style={[styles.value, TABULAR, { color: colors.foreground }]}>{text}</Text>}
        </View>
        <StepButton id={id} label={label} direction="up" next={up} disabled={disabled} onStep={onStep} names={names} />
      </View>
    </View>
  )
}

function StepButton({ id, label, direction, next, disabled, onStep, names }: Pick<StepLineProps, 'id' | 'label' | 'disabled' | 'onStep' | 'names'> & { readonly direction: 'down' | 'up'; readonly next: number | null }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const off = disabled || next === null
  const Icon = names === undefined ? (direction === 'up' ? Plus : Minus) : direction === 'up' ? ChevronRight : ChevronLeft
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={names?.[direction] ?? t(direction === 'up' ? 'v2.hero.stepUp' : 'v2.hero.stepDown', { name: label })}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={() => next !== null && onStep(next)}
      testID={`device-page-${id}-${direction}`}
      style={[styles.step, off ? styles.off : null]}
    >
      <Icon size={ICON.lg} color={colors.foreground} />
    </Pressable>
  )
}

function Stepped({ control, locale, commands, disabled }: ControlProps<Kind<'slider'>>): React.JSX.Element {
  const { i18n } = useTranslation()
  return (
    <StepLine
      id={control.id}
      label={heroText(control.label, locale)}
      text={levelText(control.value, control.unit, i18n.language, control.step, precisionOf(control, commands))}
      down={stepFrom(control, -1)}
      up={stepFrom(control, 1)}
      busy={commands.runningId === control.id}
      disabled={disabled}
      onStep={(value) => void commands.set(control, value)}
    />
  )
}

/** A number of a setting: exact steps, and the whole range under them. */
function SteppedLevel(props: ControlProps<Kind<'slider'>>): React.JSX.Element {
  const { control, locale, commands, disabled, paint } = props
  const { i18n } = useTranslation()
  const [preview, setPreview] = useState<number | null>(null)
  const shown = preview ?? control.value
  return (
    <>
      <Stepped {...props} control={{ ...control, value: shown }} />
      <Slider
        label={heroText(control.label, locale)}
        valueText={levelText(shown, control.unit, i18n.language, control.step, precisionOf(control, commands))}
        value={shown}
        min={control.min}
        max={control.max}
        step={control.step}
        onPreview={setPreview}
        onCommit={(value) => void commands.set(control, value)}
        disabled={disabled}
        fill={paint.fill}
        testID={`device-page-${control.id}`}
      />
    </>
  )
}

function Choice({ control, locale, commands, disabled, paint }: ControlProps<Kind<'picker'>>): React.JSX.Element {
  const label = heroText(control.label, locale)
  const options = pickerOptions(control, locale)
  const choose = (value: string): void => {
    if (value !== control.current) void commands.set(control, value)
  }
  // A setting nobody chose yet reports an empty word: that is no choice, not one missing from the list.
  const current = control.current === '' ? null : control.current
  const currentLabel = current === null ? '—' : optionLabel(control, current, locale)
  const known = current === null || options.some((o) => o.value === current)
  const busy = commands.runningId === control.id
  if (!fitsSegments(options)) {
    return <ChoiceList id={control.id} label={label} options={options} current={current} currentLabel={currentLabel} busy={busy} disabled={disabled} onChoose={choose} />
  }
  return (
    <>
      <FieldLabel text={known ? label : `${label} · ${currentLabel}`} busy={busy} />
      <SegmentedControl options={options} value={current} onChange={choose} paint={paint} disabled={disabled} label={label} testID={`device-page-${control.id}`} />
    </>
  )
}

export function FieldLabel({ text, busy }: { readonly text: string; readonly busy: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.fieldLabel}>
      <Text style={[styles.muted, { color: colors.foregroundMuted }]}>{text}</Text>
      {busy ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : null}
    </View>
  )
}

export interface ChoiceListProps {
  readonly id: string
  readonly label: string
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly current: string | null
  readonly currentLabel: string
  readonly busy: boolean
  readonly disabled: boolean
  readonly onChoose: (value: string) => void
}

export function ChoiceList({ id, label, options, current, currentLabel, busy, disabled, onChoose }: ChoiceListProps): React.JSX.Element {
  const { colors } = useTheme()
  const { ref, anchor, visible, show, onClose } = useMenuAnchor()
  return (
    <>
      <FieldLabel text={label} busy={busy} />
      <View ref={ref} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${currentLabel}`}
          accessibilityState={{ disabled, expanded: visible }}
          disabled={disabled}
          onPress={show}
          testID={`device-page-${id}`}
          style={[styles.select, { backgroundColor: colors.surfaceHover }, disabled ? styles.off : null]}
        >
          <Text style={[styles.value, styles.grow, { color: colors.foreground }]} numberOfLines={1}>
            {currentLabel}
          </Text>
          <ChevronDown size={ICON.lg} color={colors.foregroundMuted} />
        </Pressable>
      </View>
      <RowsMenu
        visible={visible}
        onClose={onClose}
        label={label}
        anchor={anchor}
        minWidth={Math.max(SELECT_MENU_MIN_WIDTH, anchor?.width ?? 0)}
        rows={options.map((option) => ({
          id: option.value,
          label: option.label,
          selected: option.value === current,
          onPress: () => onChoose(option.value),
        }))}
      />
    </>
  )
}

const ON = 'on'
const OFF = 'off'

export function OnOff({ control, locale, commands, disabled, paint }: ControlProps<Kind<'toggle'>>): React.JSX.Element {
  const { t } = useTranslation()
  const label = heroText(control.label, locale)
  return (
    <>
      <FieldLabel text={label} busy={commands.runningId === control.id} />
      <SegmentedControl
        options={[
          { value: OFF, label: t('v2.devicePage.off') },
          { value: ON, label: t('v2.devicePage.on') },
        ]}
        value={control.on === null ? null : control.on ? ON : OFF}
        onChange={(next) => {
          const wanted = next === ON
          if (wanted !== control.on) void commands.run(control.id, wanted ? control.turnOn : control.turnOff)
        }}
        paint={paint}
        disabled={disabled}
        label={label}
        testID={`device-page-${control.id}`}
      />
    </>
  )
}

function Typed({ control, locale, commands, disabled }: ControlProps<Kind<'number'> | Kind<'text'>>): React.JSX.Element {
  const { colors } = useTheme()
  const label = heroText(control.label, locale)
  const step = control.kind === 'number' ? (control.step ?? 1) : null
  const value = typeof control.value === 'number' ? control.value : null
  const range = control.kind === 'number' ? numberRange(control) : null
  const next = (by: number, direction: -1 | 1): number | null => (range !== null ? stepFrom({ ...range, value }, direction) : value === null ? null : stepBy(value, by, direction))
  const stepper = (direction: 'down' | 'up'): React.JSX.Element | null =>
    step === null ? null : <StepButton id={control.id} label={label} direction={direction} next={next(step, direction === 'up' ? 1 : -1)} disabled={disabled} onStep={(to) => void commands.set(control, to)} />
  const caller: Pick<HeroCaller, 'pending' | 'runValue'> = {
    pending: commands.runningId === control.id,
    runValue: (_call, value) => commands.set(control, value),
  }
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      {stepper('down')}
      <HeroValueEditor
        spec={{
          id: control.id,
          label,
          kind: control.kind,
          value: control.value,
          unit: control.kind === 'number' ? control.unit : '',
          step: control.kind === 'number' ? control.step : null,
          precision: precisionOf(control, commands),
          range,
          call: { cap: control.call.cap, method: control.call.method, valueArg: control.valueArg },
        }}
        caller={caller}
        disabled={disabled}
      />
      {stepper('up')}
    </View>
  )
}

function Pills({ pills, locale }: { readonly pills: readonly HeroPill[]; readonly locale: HeroLocale }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.pills}>
      {pills.map((pill, index) => (
        <View key={index} style={[styles.pill, { backgroundColor: colors.surfaceHover }]}>
          {pill.icon === null ? null : <CatalogIcon iconKey={pill.icon} size={ICON.sm} color={toneColor(deviceTone(pill.tone, true), colors)} />}
          <Text style={[styles.pillText, TABULAR, { color: colors.foreground }]}>{heroText(pill.text, locale)}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: SPACING.xl },
  block: { gap: SPACING.lg },
  control: { gap: SPACING.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  group: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold, paddingTop: SPACING.md },
  label: { flex: 1, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.regular },
  fieldLabel: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  muted: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.regular },
  value: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  grow: { flex: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.xl },
  step: { width: CONTROL.lg, height: CONTROL.lg, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 56, alignItems: 'center' },
  off: { opacity: 0.4 },
  select: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: CONTROL.lg, paddingHorizontal: SPACING.xl, borderRadius: RADIUS.xl },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  pill: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill },
  pillText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
