/**
 * The adjustments of a device page: a level is a slider, a temperature a stepper, a choice a row of segments (or a list
 * when it is long), an on / off a pair of segments, a free number or text a field. The first choice of the page wears the
 * device's tone; the others are neutral. A value the device has not reported marks nothing.
 */
import type { ViewInstance } from 'react-native'
import React, { useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroControl } from '@dominevo/types'

import { CatalogIcon } from '../components/CatalogIcon.js'
import { AnchoredDropdown } from '../components/ui/AnchoredDropdown.js'
import type { AnchorRect } from '../components/ui/dropdown-placement.js'
import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import { Slider } from '../components/ui/Slider.js'
import { snapValue } from '../components/ui/slider-model.js'
import { tilePaint } from '../device-levels/row-paint.js'
import { HeroValueEditor } from '../hero/HeroValueEditor.js'
import { deviceTone, type DeviceTone } from '../hero/device-tone.js'
import { heroText, toneColor, type HeroLocale } from '../hero/hero-view.js'
import type { HeroCaller } from '../hero/use-hero.js'
import { ChevronDown, Minus, Plus } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { fitsSegments, isStepped, levelText, optionLabel, pickerOptions } from './adjust-model.js'
import { CommandFailure } from './CommandFailure.js'
import type { AdjustBlock, AdjustControl, HeroPill, PageLabel } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

export interface AdjustmentsProps {
  readonly blocks: readonly AdjustBlock[]
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly tone: DeviceTone
  readonly lit: boolean
  readonly offline: boolean
}

interface ControlProps<C> {
  readonly control: C
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly disabled: boolean
  /** The fill and ink of the chosen part. */
  readonly paint: { readonly fill: string; readonly ink: string }
}

type Kind<K extends HeroControl['kind']> = Extract<HeroControl, { readonly kind: K }>

export function Adjustments({ blocks, locale, commands, tone, lit, offline }: AdjustmentsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const words = (label: PageLabel): string => ('text' in label ? label.text : t(label.key))
  const litPaint = tilePaint({ tone: tone === 'muted' ? 'primary' : tone, lit: true, offline: false }, colors)
  const toned = { fill: litPaint.background, ink: litPaint.foreground }
  const neutral = { fill: colors.background, ink: colors.foreground }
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
                disabled={offline || commands.runningId !== null}
                paint={control.kind === 'slider' || (control.id === firstPicker && lit) ? toned : neutral}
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
      return isStepped(control) ? <Stepped control={control} {...rest} /> : <Level control={control} {...rest} />
    case 'picker':
      return <Choice control={control} {...rest} />
    case 'toggle':
      return <OnOff control={control} {...rest} />
    case 'number':
    case 'text':
      return <Typed control={control} {...rest} />
  }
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
  // The chosen value stays under the thumb until the device has been read back.
  const [sent, setSent] = useState<number | null>(null)
  const shown = preview ?? sent ?? control.value
  const text = levelText(shown, control.unit, i18n.language)
  const commit = (value: number): void => {
    setSent(value)
    void commands.set(control, value).finally(() => setSent(null))
  }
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
        onCommit={commit}
        disabled={disabled}
        fill={paint.fill}
        testID={`device-page-${control.id}`}
      />
    </>
  )
}

function Stepped({ control, locale, commands, disabled }: ControlProps<Kind<'slider'>>): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const label = heroText(control.label, locale)
  const { value } = control
  const button = (direction: -1 | 1): React.JSX.Element => {
    const next = value === null ? null : snapValue(value + direction * control.step, control)
    const off = disabled || next === null || next === value
    const Icon = direction === 1 ? Plus : Minus
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(direction === 1 ? 'v2.hero.stepUp' : 'v2.hero.stepDown', { name: label })}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => next !== null && void commands.set(control, next)}
        testID={`device-page-${control.id}-${direction === 1 ? 'up' : 'down'}`}
        style={[styles.step, off ? styles.off : null]}
      >
        <Icon size={ICON.lg} color={colors.foreground} />
      </Pressable>
    )
  }
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View style={[styles.stepper, { backgroundColor: colors.surfaceHover }]}>
        {button(-1)}
        <View style={styles.stepValue}>
          {commands.runningId === control.id ? (
            <ActivityIndicator size="small" color={colors.foreground} />
          ) : (
            <Text style={[styles.value, TABULAR, { color: colors.foreground }]}>{levelText(value, control.unit, i18n.language)}</Text>
          )}
        </View>
        {button(1)}
      </View>
    </View>
  )
}

function Choice({ control, locale, commands, disabled, paint }: ControlProps<Kind<'picker'>>): React.JSX.Element {
  const label = heroText(control.label, locale)
  const options = pickerOptions(control, locale)
  const choose = (value: string): void => {
    if (value !== control.current) void commands.set(control, value)
  }
  const known = control.current === null || options.some((o) => o.value === control.current)
  const busy = commands.runningId === control.id
  if (!fitsSegments(options)) {
    return <ChoiceList id={control.id} label={label} options={options} current={control.current} currentLabel={control.current === null ? '—' : optionLabel(control, control.current, locale)} busy={busy} disabled={disabled} onChoose={choose} />
  }
  return (
    <>
      <FieldLabel text={known || control.current === null ? label : `${label} · ${optionLabel(control, control.current, locale)}`} busy={busy} />
      <SegmentedControl options={options} value={control.current} onChange={choose} paint={paint} disabled={disabled} label={label} testID={`device-page-${control.id}`} />
    </>
  )
}

function FieldLabel({ text, busy }: { readonly text: string; readonly busy: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.fieldLabel}>
      <Text style={[styles.muted, { color: colors.foregroundMuted }]}>{text}</Text>
      {busy ? <ActivityIndicator size="small" color={colors.foregroundMuted} /> : null}
    </View>
  )
}

interface ChoiceListProps {
  readonly id: string
  readonly label: string
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly current: string | null
  readonly currentLabel: string
  readonly busy: boolean
  readonly disabled: boolean
  readonly onChoose: (value: string) => void
}

function ChoiceList({ id, label, options, current, currentLabel, busy, disabled, onChoose }: ChoiceListProps): React.JSX.Element {
  const { colors } = useTheme()
  const box = useRef<ViewInstance>(null)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const open = (): void => {
    box.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }))
  }
  return (
    <>
      <FieldLabel text={label} busy={busy} />
      <View ref={box} collapsable={false}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${currentLabel}`}
          accessibilityState={{ disabled, expanded: anchor !== null }}
          disabled={disabled}
          onPress={open}
          testID={`device-page-${id}`}
          style={[styles.select, { backgroundColor: colors.surfaceHover }, disabled ? styles.off : null]}
        >
          <Text style={[styles.value, styles.grow, { color: colors.foreground }]} numberOfLines={1}>
            {currentLabel}
          </Text>
          <ChevronDown size={ICON.lg} color={colors.foregroundMuted} />
        </Pressable>
      </View>
      <AnchoredDropdown visible={anchor !== null} onRequestClose={() => setAnchor(null)} anchor={anchor} options={options} value={current ?? ''} onChange={onChoose} />
    </>
  )
}

const ON = 'on'
const OFF = 'off'

function OnOff({ control, locale, commands, disabled, paint }: ControlProps<Kind<'toggle'>>): React.JSX.Element {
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
  const caller: Pick<HeroCaller, 'pending' | 'runValue'> = {
    pending: commands.runningId === control.id,
    runValue: (_call, value) => commands.set(control, value),
  }
  return (
    <View style={styles.head}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <HeroValueEditor
        spec={{
          id: control.id,
          label,
          kind: control.kind,
          value: control.value,
          unit: control.kind === 'number' ? control.unit : '',
          step: control.kind === 'number' ? control.step : null,
          call: { cap: control.call.cap, method: control.call.method, valueArg: control.valueArg },
        }}
        caller={caller}
        disabled={disabled}
      />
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
