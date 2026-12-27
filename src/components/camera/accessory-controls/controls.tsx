/**
 * Per-cap COMPACT inline accessory controls (RN, lucide, dominevo theme).
 *
 * Each control:
 *   - reads its cap status via the matching hook (refetch ~5s)
 *   - renders a compact, state-aware affordance on the row's right edge
 *   - mutates the cap on interaction via `useCapMutator`, disabling itself
 *     while the call is in-flight, then refetching status
 *
 * Offline accessories pass `online === false`; controls render disabled.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  Power, Lock, LockOpen, DoorOpen, ChevronUp, ChevronDown, Square,
  Sun, Fan, Zap,
} from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { SPACING } from '../../../theme/tokens.js'
import {
  useSwitchStatus, useBrightnessStatus, useLockStatus, useCoverStatus,
  useSensorValue, useCapMutator,
  useClimateStatus, useFanStatus,
} from '../../../data/use-accessory-controls.js'
import {
  NO_SETPOINT, buildModeOptions, formatSetpoint, formatTemp, setpointModel,
  setpointWrite, stepSetpoint, type SetpointModel,
} from './climate-logic.js'
import { createTrailingCommit, type TrailingCommit } from './trailing-commit.js'
import { FAN_DEFAULT_STEP, stepPercentage } from './fan-logic.js'
import { formatCoverPosition } from './cover-position.js'
import { PillButton, IconButton, ControlSpinner, OptionPicker, StepperArrows } from './control-atoms.js'
import { IconButtonGroup } from '../../ui/IconButtonGroup.js'
import { UnknownOnOffPills, UnknownOnOffSegments } from './unknown-state.js'
import type { GroupExtras } from './group-extras.js'
import { useSirenQuestion, type NamedDevice } from '../../../hooks/use-siren-question.js'
import { useRowArm } from '../../../hero/row-arm.js'
import { LOCK_OPEN_ACTION, lockOpenAvailable } from '../../../hero/tile-action.js'
import { BRIGHTNESS_LEVEL, FAN_SPEED, quantityArgs } from '../../../data/quantity-fields.js'

export interface AccessoryControlProps {
  readonly deviceId: number
  /** False when the accessory is offline — controls render disabled. */
  readonly online: boolean
}

const BRIGHTNESS_STEP = 20

// ── Switch (generic on/off — also non-dimmable lights & sirens) ───────────────

export interface GroupedControlProps extends AccessoryControlProps {
  /** The row's "On motion" / timed run, drawn inside this control's button group. */
  readonly extras?: GroupExtras
}

export interface SwitchControlProps extends GroupedControlProps {
  /** What the switch turns on: a siren is asked for first. */
  readonly device: NamedDevice
}

export function SwitchControl({ deviceId, online, device, extras }: SwitchControlProps) {
  const { t } = useTranslation()
  const status = useSwitchStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)
  const mayRun = useSirenQuestion(device)
  // `null` = unknown: bound and answered, but no value. Never read as off.
  const on = status.data?.on ?? null
  const send = useCallback(
    async (next: boolean) => {
      const args = { on: next }
      if (!(await mayRun(t(next ? 'v2.accessories.powerOn' : 'v2.accessories.powerOff'), { cap: 'switch', method: 'setState', args }))) return
      await mutator.run('switch', 'setState', args)
      void status.refetch()
    },
    [mayRun, mutator, status, t],
  )
  if (status.isLoading && !status.data) return <ControlSpinner />
  const disabled = !online || mutator.pending
  // A switch that carries the motion toggle or a timed run groups its power with them: [power · timer].
  if (extras !== undefined) {
    return (
      <View style={styles.cluster}>
        <IconButtonGroup>
          {on === null ? (
            <UnknownOnOffSegments disabled={disabled} haptic="action" onOn={() => void send(true)} onOff={() => void send(false)} />
          ) : (
            <IconButton
              icon={Power}
              label={on ? t('v2.accessories.powerOff') : t('v2.accessories.powerOn')}
              active={on}
              disabled={disabled}
              haptic="action"
              onPress={() => void send(!on)}
            />
          )}
          {extras.items}
        </IconButtonGroup>
        {extras.after}
      </View>
    )
  }
  if (on === null) {
    return <UnknownOnOffPills disabled={disabled} haptic="action" onOn={() => void send(true)} onOff={() => void send(false)} />
  }
  return (
    <PillButton
      label={on ? t('v2.accessories.on') : t('v2.accessories.off')}
      icon={Power}
      active={on}
      disabled={disabled}
      // The generic switch is what a SIREN renders as (control-registry maps
      // DeviceType.Siren -> 'switch'), so this one carries the heavier weight.
      haptic="action"
      onPress={() => void send(!on)}
    />
  )
}

// ── Brightness (dimmable light: on/off + −/+ level) ──────────────────────────

export function BrightnessControl({ deviceId, online, extras }: GroupedControlProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const brightness = useBrightnessStatus(deviceId, online)
  // A dimmable light also exposes `switch` for true on/off; read it for state.
  const sw = useSwitchStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)
  // `null` = unknown. A missing level is no number and no stepper; a missing
  // power state is the On / Off pair — never derived from an assumed 0.
  const level = brightness.data?.level ?? null
  const on = sw.data?.on ?? (level === null ? null : level > 0)

  const setLevel = useCallback(
    async (next: number) => {
      const clamped = Math.max(0, Math.min(100, next))
      await mutator.run('brightness', 'setBrightness', quantityArgs(BRIGHTNESS_LEVEL, clamped))
      void brightness.refetch()
      void sw.refetch()
    },
    [mutator, brightness, sw],
  )
  const send = useCallback(
    async (next: boolean) => {
      await mutator.run('switch', 'setState', { on: next })
      void sw.refetch()
      void brightness.refetch()
    },
    [mutator, sw, brightness],
  )

  // The power read decides the form too: while it is still loading and nothing is known, keep the spinner, so the form never goes unknown, then known.
  if ((brightness.isLoading && !brightness.data) || (on === null && sw.isLoading && !sw.data)) return <ControlSpinner />
  const disabled = !online || mutator.pending
  return (
    <View style={styles.cluster}>
      <IconButtonGroup>
        {on === null ? (
          <UnknownOnOffSegments disabled={disabled} onOn={() => void send(true)} onOff={() => void send(false)} />
        ) : (
          <IconButton
            icon={Sun}
            label={on ? t('v2.accessories.off') : t('v2.accessories.on')}
            active={on}
            disabled={disabled}
            onPress={() => void send(!on)}
          />
        )}
        {level !== null ? (
          <>
            <IconButton
              icon={ChevronDown}
              label={t('v2.accessories.dimDown')}
              disabled={disabled}
              onPress={() => void setLevel(level - BRIGHTNESS_STEP)}
            />
            <IconButton
              icon={ChevronUp}
              label={t('v2.accessories.dimUp')}
              disabled={disabled}
              onPress={() => void setLevel(level + BRIGHTNESS_STEP)}
            />
          </>
        ) : null}
        {extras?.items}
      </IconButtonGroup>
      {level !== null ? (
        <Text style={[styles.readout, { color: colors.foregroundMuted }]} numberOfLines={1}>
          {`${Math.round(level)}%`}
        </Text>
      ) : null}
      {extras?.after}
    </View>
  )
}

// ── Lock (lock / unlock) ──────────────────────────────────────────────────────

export interface LockControlProps extends GroupedControlProps {
  /** The device's wire `features`; `lock-open` offers "Open door" (the hero's own condition for `lock.open`). */
  readonly features?: readonly string[]
}

export function LockControl({ deviceId, online, features = [], extras }: LockControlProps) {
  const { t } = useTranslation()
  const status = useLockStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)
  const arm = useRowArm()
  const reported = status.data?.state ?? null
  const state = reported
  const transitioning = state === 'locking' || state === 'unlocking'
  const locked = state === 'locked'
  const run = useCallback(
    async (method: 'lock' | 'unlock' | 'open') => {
      await mutator.run('lockControl', method, {})
      void status.refetch()
    },
    [mutator, status],
  )
  if (status.isLoading && !status.data) return <ControlSpinner />
  const disabled = !online || mutator.pending || transitioning
  const openOffered = lockOpenAvailable(features, reported)
  return (
    <View style={styles.cluster}>
      <IconButtonGroup>
        <IconButton
          icon={Lock}
          label={t('v2.accessories.lock')}
          active={locked}
          disabled={disabled}
          haptic="action"
          onPress={() => void run('lock')}
        />
        <IconButton
          icon={LockOpen}
          label={t('v2.accessories.unlock')}
          active={reported !== null && !locked}
          disabled={disabled}
          haptic="action"
          onPress={() => void run('unlock')}
        />
        {openOffered ? (
          // Releasing the latch is asked like an unlock: no dialog, a second tap inside the window sends it.
          <IconButton
            icon={DoorOpen}
            label={t('v2.accessories.openDoor')}
            warn={arm.armedId === LOCK_OPEN_ACTION.id}
            disabled={disabled}
            haptic="action"
            onPress={() => arm.press(LOCK_OPEN_ACTION.id, true, () => void run('open'))}
          />
        ) : null}
        {extras?.items}
      </IconButtonGroup>
      {extras?.after}
    </View>
  )
}

// ── Cover & Valve (open / stop / close) ───────────────────────────────────────

export interface PositionControlProps extends GroupedControlProps {
  /** `cover` or `valve` — both share the open/close/stop method surface. */
  readonly capKey: 'cover' | 'valve'
}

export function CoverControl({ deviceId, online, capKey, extras }: PositionControlProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // valve status shape ⊆ cover status (state + position) — useCoverStatus guards
  // both safely (it only requires state ∈ lifecycle + optional position).
  const status = useCoverStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)
  const state = status.data?.state ?? 'stopped'
  const run = useCallback(
    async (method: 'open' | 'close' | 'stop') => {
      await mutator.run(capKey, method, {})
      void status.refetch()
    },
    [mutator, status, capKey],
  )
  if (status.isLoading && !status.data) return <ControlSpinner />
  const disabled = !online || mutator.pending
  // How far open, when the hardware reports it. A shutter that only opens and
  // closes has no intermediate surface and shows nothing here — `null` is not
  // "0 % open". Direction is the cap's, verbatim (0 closed → 100 open), the
  // same number admin-ui prints.
  const openPct = formatCoverPosition(status.data?.position)
  return (
    <View style={styles.cluster}>
      {openPct !== null ? (
        <Text
          style={[styles.coverPct, { color: colors.foregroundMuted }]}
          numberOfLines={1}
          accessibilityLabel={t('v2.accessories.openPercent', { percent: openPct })}
        >
          {openPct}
        </Text>
      ) : null}
      <IconButtonGroup>
        <IconButton
          icon={ChevronUp}
          label={t('v2.accessories.open')}
          active={state === 'open' || state === 'opening'}
          // The move takes ten to twenty seconds, and until it ends this button
          // is the only evidence the command landed.
          pulsing={state === 'opening'}
          disabled={disabled}
          onPress={() => void run('open')}
        />
        <IconButton
          icon={Square}
          label={t('v2.accessories.stop')}
          disabled={disabled}
          onPress={() => void run('stop')}
        />
        <IconButton
          icon={ChevronDown}
          label={t('v2.accessories.close')}
          active={state === 'closed' || state === 'closing'}
          pulsing={state === 'closing'}
          disabled={disabled}
          onPress={() => void run('close')}
        />
        {extras?.items}
      </IconButtonGroup>
      {extras?.after}
    </View>
  )
}

// ── Alarm — see `controls-alarm.tsx` (mode picker, refusal, Arm anyway) ──────

export { AlarmControl } from './controls-alarm.js'

// ── Sensor (read-only value) ──────────────────────────────────────────────────

export interface SensorValueProps extends AccessoryControlProps {
  readonly feature: string
}

export function SensorValueControl({ deviceId, online, feature }: SensorValueProps) {
  const { colors } = useTheme()
  const query = useSensorValue(feature, deviceId, online)
  const value = query.data
  if (query.isLoading && !value) return <ControlSpinner />
  if (!value) return null
  const text =
    value.kind === 'number'
      ? formatNumber(value.value as number, value.precision) + (value.unit ? ` ${value.unit}` : '')
      : String(value.value)
  return (
    <Text style={[styles.sensor, { color: colors.foreground }]} numberOfLines={1}>
      {text}
    </Text>
  )
}

/** Format a sensor number with optional fixed precision, else trim to 1 dp. */
function formatNumber(value: number, precision?: number): string {
  if (typeof precision === 'number') return value.toFixed(precision)
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

// ── Climate (thermostat / A-C: mode select + setpoint + ▲▼) ───────────────────

/** Title-case a token while preserving underscores as spaces. */
function formatToken(token: string): string {
  const spaced = token.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/** Trailing window a burst of arrow taps folds into ONE setpoint write. */
const SETPOINT_COMMIT_MS = 400

/**
 * The compact climate row: mode dropdown, setpoint readout, ▲▼ — and nothing
 * else. The current temperature rides along as small secondary text under the
 * setpoint when the device reports one.
 *
 * Fan mode, preset, swing axes and target humidity are cap surfaces this row
 * deliberately does NOT render (see `climate-logic.ts`); they belong to a
 * wider surface, not to a strip shared with the device name.
 *
 * Arrow taps are optimistic: the readout moves at once, ONE `setTarget` /
 * `setTargetRange` lands `SETPOINT_COMMIT_MS` after the last tap, and the
 * optimistic value is dropped after the post-write refetch — so a rejected
 * value reverts to whatever the device actually holds.
 */
export function ClimateControl({ deviceId, online }: AccessoryControlProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const status = useClimateStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)

  const data = status.data
  // `null` = unknown: no mode is drawn as selected, and "off" is never assumed.
  const mode = data?.mode ?? null
  const modeOptions = buildModeOptions(data?.availableModes ?? [], mode, (candidate) =>
    t(`v2.accessories.climateModes.${candidate}`, { defaultValue: formatToken(candidate) }),
  )
  const serverModel = data ? setpointModel(data) : NO_SETPOINT

  // Optimistic setpoint: what the arrows have moved to but the device has not
  // confirmed yet. Null once the post-write refetch has reconciled the row.
  const [optimistic, setOptimistic] = useState<SetpointModel | null>(null)
  const shown = optimistic ?? serverModel

  // Refs so the debounced commit always sees the LATEST optimistic value and
  // the latest query/mutator, without re-arming the timer on every render.
  const optimisticRef = useRef<SetpointModel | null>(optimistic)
  const commitRef = useRef<() => void>(() => {})
  // A tap counter: the post-write reconcile must not discard a tap that landed
  // WHILE the write was in flight (that tap has its own commit coming).
  const tapSeq = useRef(0)
  useEffect(() => {
    optimisticRef.current = optimistic
    commitRef.current = () => {
      const write = setpointWrite(optimisticRef.current ?? serverModel)
      if (write === null) {
        setOptimistic(null)
        return
      }
      const seq = tapSeq.current
      void (async () => {
        await mutator.run('climateControl', write.method, { ...write.args })
        await status.refetch()
        if (tapSeq.current === seq) setOptimistic(null)
      })()
    }
  })

  // Built on the FIRST tap, never during render (a ref read in render is what
  // `react-hooks/purity` forbids), and torn down on unmount.
  const trailing = useRef<TrailingCommit | null>(null)
  const getTrailing = useCallback((): TrailingCommit => {
    const existing = trailing.current
    if (existing !== null) return existing
    const created = createTrailingCommit(SETPOINT_COMMIT_MS, () => commitRef.current())
    trailing.current = created
    return created
  }, [])
  useEffect(() => () => trailing.current?.cancel(), [])

  const setMode = useCallback(
    async (next: string) => {
      // A pending optimistic setpoint belongs to the OUTGOING mode — the new
      // mode may not even have a single target. Drop it and let the refetch
      // paint what the device reports.
      trailing.current?.cancel()
      tapSeq.current += 1
      setOptimistic(null)
      await mutator.run('climateControl', 'setMode', { mode: next })
      void status.refetch()
    },
    [mutator, status],
  )
  const adjustSetpoint = useCallback(
    (direction: 1 | -1) => {
      tapSeq.current += 1
      setOptimistic((current) => stepSetpoint(current ?? serverModel, direction))
      getTrailing().schedule()
    },
    [getTrailing, serverModel],
  )

  if (status.isLoading && !data) return <ControlSpinner />
  // An answered read with no status: no mode list to offer, no mode to draw as "off", no setpoint.
  if (data === null || data === undefined) {
    return <Text style={[styles.readout, styles.unknownText, { color: colors.foregroundSubtle }]} numberOfLines={1}>{t('v2.accessories.stateUnknown')}</Text>
  }
  // The arrows stay live while a write is in flight — the whole point of the
  // trailing commit is that a burst of taps is uninterrupted.
  const canAdjust = shown.kind !== 'none'
  const currentTemp = data?.currentTemp ?? null

  return (
    <View style={styles.cluster}>
      <OptionPicker
        label={t('v2.accessories.mode')}
        selected={mode}
        neutralValue="off"
        options={modeOptions}
        disabled={!online || mutator.pending}
        onSelect={(next) => void setMode(next)}
      />
      <View style={styles.setpoint}>
        {canAdjust ? (
          <Text
            accessibilityLabel={t('v2.accessories.setTemperature')}
            style={[styles.readout, { color: colors.foreground }]}
            numberOfLines={1}
          >
            {formatSetpoint(shown)}
          </Text>
        ) : null}
        {currentTemp !== null ? (
          <Text
            accessibilityLabel={t('v2.accessories.currentTemperature')}
            style={[styles.currentTemp, { color: colors.foregroundSubtle }]}
            numberOfLines={1}
          >
            {formatTemp(currentTemp)}
          </Text>
        ) : null}
      </View>
      {canAdjust ? (
        <StepperArrows
          upLabel={t('v2.accessories.warmer')}
          downLabel={t('v2.accessories.cooler')}
          disabled={!online}
          onUp={() => adjustSetpoint(1)}
          onDown={() => adjustSetpoint(-1)}
        />
      ) : null}
    </View>
  )
}

// ── Fan (on/off via switch + speed stepper; the other fan settings live on the device page) ──

export function FanControl({ deviceId, online, extras }: GroupedControlProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const sw = useSwitchStatus(deviceId, online)
  const fan = useFanStatus(deviceId, online)
  const mutator = useCapMutator(deviceId)

  // `null` = unknown: no number, no speed stepper, no assumed power state.
  const speed = fan.data?.speed ?? null
  const step = fan.data?.percentageStep ?? FAN_DEFAULT_STEP
  const on = sw.data?.on ?? (speed === null ? null : speed > 0)

  const send = useCallback(
    async (next: boolean) => {
      await mutator.run('switch', 'setState', { on: next })
      void sw.refetch()
      void fan.refetch()
    },
    [mutator, sw, fan],
  )

  const setSpeed = useCallback(
    async (directionDelta: 1 | -1) => {
      if (speed === null) return
      await mutator.run(
        'fanControl',
        'setPercentage',
        quantityArgs(FAN_SPEED, stepPercentage(speed, directionDelta, step)),
      )
      void fan.refetch()
      void sw.refetch()
    },
    [mutator, speed, step, fan, sw],
  )

  if ((fan.isLoading && !fan.data) || (on === null && sw.isLoading && !sw.data)) return <ControlSpinner />
  const disabled = !online || mutator.pending
  return (
    <View style={styles.cluster}>
      <IconButtonGroup>
        {on === null ? (
          <UnknownOnOffSegments disabled={disabled} onOn={() => void send(true)} onOff={() => void send(false)} />
        ) : (
          <IconButton
            icon={Fan}
            label={on ? t('v2.accessories.off') : t('v2.accessories.on')}
            active={on}
            disabled={disabled}
            onPress={() => void send(!on)}
          />
        )}
        {speed !== null ? (
          <>
            <IconButton icon={ChevronDown} label={t('v2.accessories.speedDown')} disabled={disabled} onPress={() => void setSpeed(-1)} />
            <IconButton icon={ChevronUp} label={t('v2.accessories.speedUp')} disabled={disabled} onPress={() => void setSpeed(1)} />
          </>
        ) : null}
        {extras?.items}
      </IconButtonGroup>
      {speed !== null ? (
        <Text style={[styles.readout, { color: colors.foregroundMuted }]} numberOfLines={1}>
          {`${Math.round(speed)}%`}
        </Text>
      ) : null}
      {extras?.after}
    </View>
  )
}

// ── Button (fire-only actuator: HA button / input_button "Press") ─────────────

export function ButtonControl({ deviceId, online }: AccessoryControlProps) {
  const { t } = useTranslation()
  const mutator = useCapMutator(deviceId)
  const press = useCallback(async () => {
    await mutator.run('button', 'press', {})
  }, [mutator])
  return (
    <PillButton
      label={t('v2.accessories.press')}
      icon={Zap}
      disabled={!online || mutator.pending}
      onPress={() => void press()}
    />
  )
}

const styles = StyleSheet.create({
  cluster: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  wrapCluster: { flexWrap: 'wrap', justifyContent: 'flex-end' },
  coverPct: { fontSize: 12, fontWeight: '600', minWidth: 34, textAlign: 'right' },
  readout: { fontSize: 12, fontWeight: '600', minWidth: 34, textAlign: 'center' },
  /** Setpoint over the current temperature — two short lines that together stay
   *  inside the row height the devices panel already sets. */
  setpoint: { alignItems: 'center', minWidth: 42 },
  currentTemp: { fontSize: 9, fontWeight: '500' },
  sensor: { fontSize: 14, fontWeight: '600' },
  unknownText: { minWidth: 0 },
})
