/**
 * What a device page draws for one kind alone (planning#1422): the colours of a lamp, the axes of a fan, a siren with the
 * time it sounds for. Every value sent is the hub's own; the confirmations and the failures are the page's one sender's.
 */
import React, { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { HeroAction, HeroCall, HeroOscillationAxis } from '@dominevo/types'

import { SegmentedControl } from '../components/ui/SegmentedControl.js'
import { formatRemaining } from '../data/timed-run.js'
import { heroText, type HeroLocale } from '../hero/hero-view.js'
import { Check } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { CONTROL, ICON, SPACING, TABULAR, TYPOGRAPHY } from '../theme/tokens.js'
import { levelText } from './adjust-model.js'
import { ChoiceList, FieldLabel, OnOff, StepLine } from './Adjustments.js'
import { CommandFailure } from './CommandFailure.js'
import { ActionButtons } from './PageButtons.js'
import type { DeviceTone } from '../hero/device-tone.js'
import { AXIS_ID, SWATCH_ID, type ColorSwatch, type SirenView } from './page-model.js'
import type { PageCommands } from './use-page-commands.js'

interface BlockProps {
  readonly locale: HeroLocale
  readonly commands: PageCommands
  readonly offline: boolean
  readonly held: ReadonlySet<string>
}

export function ColorSwatches({ swatches, commands, offline, held }: BlockProps & { readonly swatches: readonly ColorSwatch[] }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const disabled = offline || held.has(SWATCH_ID) || commands.runningId !== null
  return (
    <View style={styles.field} testID="device-page-swatches">
      <FieldLabel text={t('v2.devicePage.light.colour')} busy={commands.runningId === SWATCH_ID} />
      <View style={styles.swatches}>
        {swatches.map(({ rgb, selected, action }) => (
          <Pressable
            key={action.id}
            accessibilityRole="button"
            accessibilityLabel={action.label.en}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => void commands.run(SWATCH_ID, action)}
            testID={`device-page-${action.id}`}
            style={[styles.ring, { borderColor: selected ? colors.foreground : 'transparent' }, disabled ? styles.off : null]}
          >
            <View style={[styles.swatch, { backgroundColor: `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`, borderColor: colors.border }]} /* ui-check-ok: a colour sent to the device (data), not a theme colour */>
              {selected ? <Check size={ICON.md} color={colors.mediaBlack} /> : null}
            </View>
          </Pressable>
        ))}
      </View>
      <CommandFailure id={SWATCH_ID} commands={commands} />
    </View>
  )
}

type AxisPatch = Readonly<Record<string, number | boolean>>

function axisAction(axis: HeroOscillationAxis, patch: AxisPatch): HeroAction {
  const call: HeroCall = { cap: 'fan-control', method: 'setOscillationAxis', args: { axis: axis.axis, ...patch } }
  return { id: `${AXIS_ID}.${axis.axis}`, label: axis.label, icon: axis.icon, call, emphasis: 'normal', confirm: null }
}

export function FanAxes({ axes, ...rest }: BlockProps & { readonly axes: readonly HeroOscillationAxis[] }): React.JSX.Element {
  return (
    <View style={styles.axes}>
      {axes.map((axis) => (
        <FanAxis key={axis.axis} axis={axis} {...rest} />
      ))}
    </View>
  )
}

const ANGLE_UNIT = '°'
const ANGLE_KEYS = { from: 'v2.devicePage.fan.from', to: 'v2.devicePage.fan.to', fixed: 'v2.devicePage.fan.fixed' } as const

function FanAxis({ axis, locale, commands, offline, held }: BlockProps & { readonly axis: HeroOscillationAxis }): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors } = useTheme()
  const id = `${AXIS_ID}.${axis.axis}`
  const disabled = offline || held.has(AXIS_ID) || commands.runningId !== null
  const send = (patch: AxisPatch): void => void commands.run(id, axisAction(axis, patch))
  const word = t('v2.devicePage.fan.oscillation')
  const paint = { fill: colors.background, ink: colors.foreground }
  const spans = axis.spans.map((s) => ({ value: String(s.span), label: levelText(s.span, ANGLE_UNIT, i18n.language) }))
  const angle = (key: 'from' | 'to' | 'fixed', arg: string): React.JSX.Element | null => {
    const step = axis[key]
    if (step === null) return null
    return (
      <StepLine
        id={`${id}.${key}`}
        label={t(ANGLE_KEYS[key])}
        text={levelText(step.value, ANGLE_UNIT, i18n.language)}
        down={step.minus}
        up={step.plus}
        busy={false}
        disabled={disabled}
        onStep={(value) => send({ [arg]: value })}
      />
    )
  }
  return (
    <View style={styles.axis} testID={`device-page-${id}`}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
        {heroText(axis.label, locale)}
      </Text>
      {axis.oscillating === null ? null : (
        <View style={styles.field}>
          <OnOff
            control={{ kind: 'toggle', id, label: { en: word, it: word }, on: axis.oscillating, turnOn: axisAction(axis, { oscillating: true }), turnOff: axisAction(axis, { oscillating: false }) }}
            locale={locale}
            commands={commands}
            disabled={disabled}
            paint={paint}
          />
        </View>
      )}
      {spans.length === 0 ? null : (
        <View style={styles.field}>
          <FieldLabel text={t('v2.devicePage.fan.sweep')} busy={false} />
          <SegmentedControl
            options={spans}
            value={String(axis.spans.find((s) => s.selected)?.span ?? '')}
            onChange={(value) => {
              const span = axis.spans.find((s) => String(s.span) === value)
              if (span !== undefined && !span.selected) send({ sweepFrom: span.sweepFrom, sweepTo: span.sweepTo })
            }}
            paint={paint}
            disabled={disabled}
            label={t('v2.devicePage.fan.sweep')}
            testID={`device-page-${id}.span`}
          />
        </View>
      )}
      {angle('from', 'sweepFrom')}
      {angle('to', 'sweepTo')}
      {angle('fixed', 'angle')}
      <CommandFailure id={id} commands={commands} />
    </View>
  )
}

/** Seconds left, moved on every second; `null` = no end is known. */
function useSecondsLeft(endsAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (endsAt === null) return undefined
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [endsAt])
  return endsAt === null ? null : Math.max(0, Math.ceil((endsAt - now) / 1000))
}

interface Picked {
  readonly arg: string
  readonly value: number
}

const DEFAULT = ''

export function SirenBlock({ siren, tone, ...rest }: BlockProps & { readonly siren: SirenView; readonly tone: DeviceTone }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { commands, offline } = rest
  const left = useSecondsLeft(siren.endsAt)
  // Seconds or plays, never both: the siren takes one.
  const [picked, setPicked] = useState<Picked | null>(null)
  const withAmount = (action: HeroAction): HeroAction =>
    picked === null || action.id !== 'siren.sound' ? action : { ...action, call: { ...action.call, args: { ...action.call.args, [picked.arg]: picked.value } } }
  const amountLabel = (arg: string, value: number): string => (arg === 'plays' ? `${value}×` : t('v2.devicePage.siren.seconds', { count: value }))
  return (
    <View style={styles.axis} testID="device-page-siren">
      {left === null ? null : (
        <Text style={[styles.left, TABULAR, { color: colors.foreground }]} testID="device-page-siren-left">
          {t('v2.devicePage.timerLeft', { time: `${siren.estimated ? '~' : ''}${formatRemaining(left)}` })}
        </Text>
      )}
      <ActionButtons {...rest} tone={tone} actions={siren.actions.map(withAmount)} />
      {siren.amounts.map(({ arg, values }) => {
        const current = picked?.arg === arg ? String(picked.value) : DEFAULT
        const options = [{ value: DEFAULT, label: t('v2.devicePage.siren.default') }, ...values.map((value) => ({ value: String(value), label: amountLabel(arg, value) }))]
        return (
          <View key={arg} style={styles.field}>
            <ChoiceList
              id={`siren.${arg}`}
              label={t(arg === 'plays' ? 'v2.devicePage.siren.plays' : 'v2.devicePage.siren.duration')}
              options={options}
              current={current}
              currentLabel={options.find((o) => o.value === current)?.label ?? ''}
              busy={false}
              disabled={offline || siren.sounding || commands.runningId !== null}
              onChoose={(value) => setPicked(value === DEFAULT ? null : { arg, value: Number(value) })}
            />
          </View>
        )
      })}
    </View>
  )
}

const RING = 2

const styles = StyleSheet.create({
  field: { gap: SPACING.md },
  axes: { gap: SPACING.xl },
  axis: { gap: SPACING.lg },
  title: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  left: { fontSize: TYPOGRAPHY.size.xl, fontWeight: TYPOGRAPHY.weight.bold },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  ring: { width: CONTROL.lg, height: CONTROL.lg, borderRadius: CONTROL.lg / 2, borderWidth: RING, padding: RING, alignItems: 'stretch', justifyContent: 'center' },
  swatch: { flex: 1, borderRadius: CONTROL.lg / 2, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
})
