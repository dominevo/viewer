/**
 * Accessory cap status hooks + a shared mutation runner.
 *
 * Each hook reads one cap's `getStatus({ deviceId })` via `useCapStatus` and
 * narrows the payload with a local type guard (no `any` — `unknown` in, typed
 * out). Shapes mirror the server `*StatusSchema`s in
 * `dominevo-server/packages/types/src/capabilities/*.cap.ts`:
 *   - switch          → { on, lastChangedAt }
 *   - brightness      → { percentage(0..100), lastChangedAt }
 *   - lock-control    → { state: 'locked'|'unlocked'|'locking'|'unlocking'|'jammed', … }
 *   - cover           → { state, position|null, tiltPosition|null, … }
 *   - alarm-panel     → { state, availableModes, codeRequired (older hub: requiresCode), … }
 *   - temperature-sensor → { celsius, unit?, precision? }
 *   - humidity-sensor    → { percent, unit?, precision? }
 *   - numeric-sensor     → { value, unit?, precision? }
 *   - enum-sensor        → { value, format? }
 *   - ambient-light-sensor → { lux, unit? }
 *
 * The camelCase `capKey` passed to `useCapStatus` is the tRPC client router key
 * (`lockControl`, `alarmPanel`, `temperatureSensor`…), distinct from the
 * kebab-case `features` name the registry keys on.
 */
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type UseQueryResult } from '@tanstack/react-query'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useCapStatus, useCapStatusParsed } from './use-cap-status.js'
import {
  ALARM_CODE_REQUIRED,
  BRIGHTNESS_LEVEL,
  FAN_SPEED,
  HUMIDITY,
  ILLUMINANCE,
  type QuantityField,
  readQuantity,
  readQuantityNumber,
  readQuantityNullable,
  TEMPERATURE,
} from './quantity-fields.js'
import { NcLocalizedError, ncNotConnectedError } from './nc-errors.js'
import { refusalOf } from './command-refusal.js'
import { isHubNotConnectedError } from '@dominevo/sdk'
import { isForbiddenError } from '../auth/forbidden.js'
import { isCommandOutcomeUnknown } from '../lib/command-error-text.js'
import { useNcErrorText } from '../components/notifications/use-nc-error-text.js'

// ── status shapes (UI subset of the server *StatusSchema) ────────────────────

export interface SwitchStatus {
  readonly on: boolean
}
export interface MotionTriggerStatus {
  readonly enabled: boolean
}
export interface BrightnessStatus {
  /** 0–100 (`level` on the hub; an older hub calls it `percentage`). */
  readonly level: number
}
export type LockState = 'locked' | 'unlocked' | 'locking' | 'unlocking' | 'jammed'
export interface LockStatus {
  readonly state: LockState
}
export type CoverState = 'open' | 'opening' | 'closing' | 'closed' | 'stopped'
export interface CoverStatus {
  readonly state: CoverState
  readonly position: number | null
}
export type AlarmArmMode = 'home' | 'away' | 'night' | 'vacation' | 'custom_bypass'
export type AlarmState =
  | 'disarmed'
  | 'armed_home'
  | 'armed_away'
  | 'armed_night'
  | 'armed_vacation'
  | 'armed_custom_bypass'
  | 'arming'
  | 'disarming'
  | 'pending'
  | 'triggered'
export interface AlarmStatus {
  readonly state: AlarmState
  readonly availableModes: readonly AlarmArmMode[]
  /** True unless the hub said `false`: an unknown (`null`) PIN flag is a coded panel. */
  readonly codeRequired: boolean
}
export type HvacMode = 'off' | 'heat' | 'cool' | 'auto' | 'heat_cool' | 'fan_only' | 'dry'
export interface ClimateStatus {
  readonly mode: HvacMode | null
  readonly availableModes: readonly HvacMode[]
  readonly fanMode: string
  readonly availableFanModes: readonly string[]
  readonly preset: string
  readonly availablePresets: readonly string[]
  readonly target: number | null
  readonly targetLow: number | null
  readonly targetHigh: number | null
  readonly targetHumidity: number | null
  readonly currentTemp: number | null
  /** Current measured relative humidity (0..100), read-only. Null when the
   *  thermostat exposes no humidity reading (no `climate-humidity` feature). */
  readonly currentHumidity: number | null
  readonly swingVertical: boolean | null
  readonly swingHorizontal: boolean | null
}
export type FanDirection = 'forward' | 'reverse'
export interface FanStatus {
  /** 0–100, `null` when unknown (`speed` on the hub; an older hub calls it `percentage`). */
  readonly speed: number | null
  readonly percentageStep?: number
  readonly preset: string
  readonly availablePresets: readonly string[]
  readonly direction: FanDirection | null
  readonly oscillating: boolean | null
}
/** Unified read-only sensor value: a number plus its display unit, or a raw
 *  enum string. Each sensor cap maps onto this for the read-only row. */
export interface SensorValue {
  readonly kind: 'number' | 'enum'
  readonly value: number | string
  readonly unit?: string
  readonly precision?: number
}

// ── guards ───────────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}
function isSwitchStatus(v: unknown): v is SwitchStatus {
  return isRecord(v) && typeof v.on === 'boolean'
}
function isMotionTriggerStatus(v: unknown): v is MotionTriggerStatus {
  return isRecord(v) && typeof v.enabled === 'boolean'
}
export function toBrightnessStatus(v: unknown): BrightnessStatus | null {
  if (!isRecord(v)) return null
  const level = readQuantityNumber(v, BRIGHTNESS_LEVEL)
  return level === undefined ? null : { level }
}
const LOCK_STATES: readonly LockState[] = ['locked', 'unlocked', 'locking', 'unlocking', 'jammed']
function isLockStatus(v: unknown): v is LockStatus {
  return isRecord(v) && typeof v.state === 'string' && (LOCK_STATES as readonly string[]).includes(v.state)
}
const COVER_STATES: readonly CoverState[] = ['open', 'opening', 'closing', 'closed', 'stopped']
function isCoverStatus(v: unknown): v is CoverStatus {
  if (!isRecord(v) || typeof v.state !== 'string') return false
  if (!(COVER_STATES as readonly string[]).includes(v.state)) return false
  return v.position === null || typeof v.position === 'number'
}
const ALARM_STATES: readonly AlarmState[] = [
  'disarmed', 'armed_home', 'armed_away', 'armed_night', 'armed_vacation',
  'armed_custom_bypass', 'arming', 'disarming', 'pending', 'triggered',
]
const ALARM_MODES: readonly AlarmArmMode[] = ['home', 'away', 'night', 'vacation', 'custom_bypass']
function isAlarmMode(m: unknown): m is AlarmArmMode {
  return typeof m === 'string' && (ALARM_MODES as readonly string[]).includes(m)
}
function isAlarmState(v: unknown): v is AlarmState {
  return typeof v === 'string' && (ALARM_STATES as readonly string[]).includes(v)
}
/**
 * The PIN flag under either hub name (`codeRequired`, older `requiresCode`).
 * `null` — the hub does not know — reads as coded, never as code-less; a slice
 * that names neither is malformed.
 */
function toAlarmStatus(v: unknown): AlarmStatus | null {
  if (!isRecord(v) || !isAlarmState(v.state)) return null
  const flag = readQuantity(v, ALARM_CODE_REQUIRED)
  if (flag !== null && typeof flag !== 'boolean') return null
  if (!Array.isArray(v.availableModes) || !v.availableModes.every(isAlarmMode)) return null
  return { state: v.state, availableModes: v.availableModes.filter(isAlarmMode), codeRequired: flag !== false }
}

const HVAC_MODES: readonly HvacMode[] = ['off', 'heat', 'cool', 'auto', 'heat_cool', 'fan_only', 'dry']
function isHvacMode(v: unknown): v is HvacMode {
  return typeof v === 'string' && (HVAC_MODES as readonly string[]).includes(v)
}
function isNumOrNull(v: unknown): v is number | null {
  return v === null || typeof v === 'number'
}
function isClimateStatus(v: unknown): v is ClimateStatus {
  if (!isRecord(v) || !(v.mode === null || isHvacMode(v.mode))) return false
  if (!Array.isArray(v.availableModes) || !v.availableModes.every(isHvacMode)) return false
  if (typeof v.fanMode !== 'string' || !Array.isArray(v.availableFanModes)) return false
  if (!v.availableFanModes.every((mode) => typeof mode === 'string')) return false
  if (typeof v.preset !== 'string' || !Array.isArray(v.availablePresets)) return false
  if (!v.availablePresets.every((preset) => typeof preset === 'string')) return false
  return (
    isNumOrNull(v.target) &&
    isNumOrNull(v.targetLow) &&
    isNumOrNull(v.targetHigh) &&
    isNumOrNull(v.targetHumidity) &&
    isNumOrNull(v.currentTemp) &&
    isNumOrNull(v.currentHumidity) &&
    (v.swingVertical === null || typeof v.swingVertical === 'boolean') &&
    (v.swingHorizontal === null || typeof v.swingHorizontal === 'boolean')
  )
}
export function toFanStatus(v: unknown): FanStatus | null {
  if (!isRecord(v)) return null
  const speed = readQuantityNullable(v, FAN_SPEED)
  if (speed === undefined) return null
  if (!(v.oscillating === null || typeof v.oscillating === 'boolean')) return null
  if (typeof v.preset !== 'string' || !Array.isArray(v.availablePresets)) return null
  if (!v.availablePresets.every((preset) => typeof preset === 'string')) return null
  if (!(v.direction === null || v.direction === 'forward' || v.direction === 'reverse')) return null
  if (!(v.percentageStep === undefined || typeof v.percentageStep === 'number')) return null
  return {
    speed,
    ...(v.percentageStep === undefined ? {} : { percentageStep: v.percentageStep }),
    preset: v.preset,
    availablePresets: v.availablePresets,
    direction: v.direction,
    oscillating: v.oscillating,
  }
}

// ── status hooks ──────────────────────────────────────────────────────────────

export function useSwitchStatus(deviceId: number, enabled: boolean): UseQueryResult<SwitchStatus | null> {
  return useCapStatus('switch', deviceId, isSwitchStatus, enabled)
}
/** Read the `motion-trigger` cap status: `{ enabled }` — whether the accessory
 *  auto-activates on the parent camera's motion. tRPC router key is camelCase
 *  `motionTrigger`. */
export function useMotionTriggerStatus(deviceId: number, enabled: boolean): UseQueryResult<MotionTriggerStatus | null> {
  return useCapStatus('motionTrigger', deviceId, isMotionTriggerStatus, enabled)
}
export function useBrightnessStatus(deviceId: number, enabled: boolean): UseQueryResult<BrightnessStatus | null> {
  return useCapStatusParsed('brightness', deviceId, toBrightnessStatus, enabled)
}
export function useLockStatus(deviceId: number, enabled: boolean): UseQueryResult<LockStatus | null> {
  return useCapStatus('lockControl', deviceId, isLockStatus, enabled)
}
export function useCoverStatus(deviceId: number, enabled: boolean): UseQueryResult<CoverStatus | null> {
  return useCapStatus('cover', deviceId, isCoverStatus, enabled)
}
export function useAlarmStatus(deviceId: number, enabled: boolean): UseQueryResult<AlarmStatus | null> {
  return useCapStatusParsed('alarmPanel', deviceId, toAlarmStatus, enabled)
}
/** Read the `climate-control` cap status (thermostat / A-C). Router key is
 *  camelCase `climateControl`. */
export function useClimateStatus(deviceId: number, enabled: boolean): UseQueryResult<ClimateStatus | null> {
  return useCapStatus('climateControl', deviceId, isClimateStatus, enabled)
}
/** Read the `fan-control` cap status (speed / oscillation). On/off is read
 *  separately via the fan's `switch` cap. Router key is camelCase `fanControl`. */
export function useFanStatus(deviceId: number, enabled: boolean): UseQueryResult<FanStatus | null> {
  return useCapStatusParsed('fanControl', deviceId, toFanStatus, enabled)
}

/** A sensor cap → its `(capKey, field, kind, unit)` mapping for the read-only
 *  value row. Kebab cap name is the lookup key the registry resolves. */
interface SensorMapping {
  readonly capKey: string
  readonly field: QuantityField
  readonly fallbackUnit?: string
}
/** `numeric-sensor.value` was never renamed: both names are the same. */
const NUMERIC_SENSOR_VALUE: QuantityField = { name: 'value', legacy: 'value' }
const SENSOR_MAP: Readonly<Record<string, SensorMapping>> = {
  'temperature-sensor': { capKey: 'temperatureSensor', field: TEMPERATURE, fallbackUnit: '°C' },
  'humidity-sensor': { capKey: 'humiditySensor', field: HUMIDITY, fallbackUnit: '%' },
  'ambient-light-sensor': { capKey: 'ambientLightSensor', field: ILLUMINANCE, fallbackUnit: 'lx' },
  'numeric-sensor': { capKey: 'numericSensor', field: NUMERIC_SENSOR_VALUE },
}

function enumSensorValue(raw: unknown): SensorValue | null {
  return isRecord(raw) && typeof raw.value === 'string' ? { kind: 'enum', value: raw.value } : null
}

function numericSensorValue(mapping: SensorMapping): (raw: unknown) => SensorValue | null {
  return (raw) => {
    if (!isRecord(raw)) return null
    const value = readQuantityNumber(raw, mapping.field)
    if (value === undefined) return null
    return {
      kind: 'number',
      value,
      unit: typeof raw.unit === 'string' ? raw.unit : mapping.fallbackUnit,
      precision: typeof raw.precision === 'number' ? raw.precision : undefined,
    }
  }
}

const NO_SENSOR = (): SensorValue | null => null

/** Read-only value for a sensor `feature`. Maps the typed numeric sensors and
 *  the enum sensor onto the unified `SensorValue`. Returns null when the
 *  feature isn't a known sensor. */
export function useSensorValue(feature: string, deviceId: number, enabled: boolean): UseQueryResult<SensorValue | null> {
  const mapping = SENSOR_MAP[feature]
  const isEnum = feature === 'enum-sensor'
  const parse = useMemo(
    () => (isEnum ? enumSensorValue : mapping !== undefined ? numericSensorValue(mapping) : NO_SENSOR),
    [isEnum, mapping],
  )
  const capKey = isEnum ? 'enumSensor' : (mapping?.capKey ?? '')
  return useCapStatusParsed(capKey, deviceId, parse, enabled && capKey.length > 0)
}

// ── mutation runner ───────────────────────────────────────────────────────────

/**
 * How a command ended. `not-sent`: it certainly did nothing (no connection, a method this hub does not have, an account that
 * may not). `failed`: the hub answered with an error, and the device may still have acted. `unanswered`: no answer came.
 */
export type CommandOutcome = 'done' | 'not-sent' | 'failed' | 'unanswered'

/** A cap mutation invoker bound to the live tRPC client. Resolves the router by
 *  camelCase key and calls `<method>.mutate(args)`. */
export interface CapMutator {
  /** True while a mutation is in-flight — controls disable themselves. */
  readonly pending: boolean
  /**
   * Why the LAST call did not happen, as text a person can read — the hub's
   * refusal verbatim, the app's own failures translated. Null after a call
   * that went through, and while one is in flight.
   */
  readonly error: string | null
  /** Invoke `<capKey>.<method>.mutate({ deviceId, ...args })`. Never rethrows:
   *  a failure lands in `error` and answers `false`; the caller refetches status either way. */
  readonly run: (capKey: string, method: string, args: Record<string, unknown>) => Promise<boolean>
  /** `run`, for a caller to whom "failed" and "may have happened" are not the same. */
  readonly send: (capKey: string, method: string, args: Record<string, unknown>) => Promise<CommandOutcome>
}

/** The hub has no such router / method — the call was never sent. */
function capUnsupportedError(capKey: string, method: string): NcLocalizedError {
  return new NcLocalizedError('v2.accessories.unsupported', `${capKey}.${method} is not available on this hub`)
}

/**
 * Shared mutation runner for accessory controls. Disables the control while a
 * call is in-flight and surfaces a `pending` flag. The control's status hook
 * refetches after `run` resolves.
 *
 * A failure used to be swallowed ("best-effort"), so a panel that REFUSED to
 * arm looked exactly like a press that did nothing. It is kept now, as text.
 */
export function useCapMutator(deviceId: number): CapMutator {
  const { controller } = useConnection()
  const errorText = useNcErrorText('command')
  const { t } = useTranslation()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const send = useCallback(
    async (capKey: string, method: string, args: Record<string, unknown>): Promise<CommandOutcome> => {
      setError(null)
      const system = controller.getSystem()
      if (!system) {
        setError(errorText(ncNotConnectedError()))
        return 'not-sent'
      }
      const router = (system.trpcClient as Record<string, unknown>)[capKey]
      const fn = resolveMutate(router, method)
      if (!fn) {
        setError(errorText(capUnsupportedError(capKey, method)))
        return 'not-sent'
      }
      setPending(true)
      try {
        const refused = refusalOf(await fn({ deviceId, ...args }), t)
        if (refused !== null) setError(refused)
        return refused === null ? 'done' : 'failed'
      } catch (err: unknown) {
        setError(errorText(err instanceof Error ? err : new Error(String(err))))
        if (isHubNotConnectedError(err) || isForbiddenError(err)) return 'not-sent'
        return isCommandOutcomeUnknown(err) ? 'unanswered' : 'failed'
      } finally {
        setPending(false)
      }
    },
    [controller, deviceId, errorText, t],
  )
  const run = useCallback(async (...call: Parameters<CapMutator['send']>): Promise<boolean> => (await send(...call)) === 'done', [send])
  return { pending, error, run, send }
}

/** True when a value is a navigable node: a plain object OR a tRPC v11 client
 *  proxy node (a callable `Proxy(noop)` → `typeof === 'function'`, NOT an
 *  object). The old `typeof === 'object'`-only check REJECTED every real client
 *  proxy, so `resolveMutate` returned null and EVERY control was a silent
 *  no-op (siren/switch/lock/… never called the cap). */
function isNode(value: unknown): value is Record<string, unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function')
}

/** Resolve `router.<method>.mutate` to a callable, or null. */
export function resolveMutate(
  router: unknown,
  method: string,
): ((input: Record<string, unknown>) => Promise<unknown>) | null {
  if (!isNode(router)) return null
  const proc = router[method]
  if (!isNode(proc)) return null
  const mutate = proc.mutate
  return typeof mutate === 'function'
    ? (mutate as (input: Record<string, unknown>) => Promise<unknown>)
    : null
}
