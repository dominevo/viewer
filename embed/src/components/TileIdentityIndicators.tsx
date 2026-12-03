/**
 * TileIdentityIndicators — the indicators that say WHICH camera this is and
 * what is pinned to it: the name pill, the doorbell, the operator's readouts,
 * and (single view only) the viewing device's pill. Rows of the same stacks as
 * `TileIndicators`, drawn by `TileOverlayStacks` — the app no longer draws them
 * itself, so the single view and a wall tile show one look.
 *
 * Every value is read from the hub on this page's own connection; the one
 * exception is the viewing device's own facts (`embed/device-info`), which only
 * the app can know.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useLiveEvent } from '@dominevo/ui-library'
import type { System } from '@dominevo/sdk'
import { EventCategory } from '@dominevo/types/enums'
import { ov } from '../embed/overlay-size'
import type { TileReadoutConfig } from '../embed/embed-grid-config'
import { readoutDeviceId, readoutText } from '../embed/readout-values'
import {
  LOW_BATTERY_PCT,
  WEAK_WIFI_PCT,
  type DeviceInfo,
} from '../embed/device-info'
import { fetchDeviceLiveFields, type DeviceLiveField, type LiveQuery } from '../../../src/data/live-fields'
import {
  RING_WINDOW_MS,
  formatRingAgo,
  parseDoorbellEvent,
  readDoorbellStatus,
} from '../../../src/data/doorbell-status'
import { formatClock, msToNextMinute } from '../../../src/data/host-clock'
import type { RecordingMode } from '../../../src/data/use-recording'
import { emitHost } from '../embed/host-bridge'
import { fillLabel, type TileLabels } from '../embed/tile-labels'
import { cameraStatusKind, statusDotColor } from '../embed/status-dot'

const NAME_REFRESH_MS = 30_000
const FIELDS_REFRESH_MS = 300_000
const AGO_TICK_MS = 60_000

/** A row of a stack: never pins itself (the stack box places it). */
const ROW: CSSProperties = { display: 'flex', pointerEvents: 'none' }

const pillBase: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: ov(6),
  padding: `${ov(3)} ${ov(8)}`,
  borderRadius: ov(8),
  fontFamily: 'system-ui, sans-serif',
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
}

// ── Camera name ──────────────────────────────────────────────────────────────

export interface DeviceIdentity {
  readonly name: string
  readonly online: boolean
  readonly disabled: boolean
  /** The device's feature tags (`doorbell-button`, `battery-operated`, ...). */
  readonly features: readonly string[]
  /** The recorder's mode; null = could not be read (never "off"). */
  readonly recordingMode: RecordingMode | null
  /** A battery camera that is asleep: the moon replaces the dot. */
  readonly sleeping: boolean
}

interface IdentityRow {
  readonly id: number
  readonly name?: string
  readonly online?: boolean
  readonly disabled?: boolean
  readonly features?: readonly string[]
}

const FEATURE_DOORBELL = 'doorbell-button'
const FEATURE_BATTERY = 'battery-operated'

/** True when the camera has a doorbell button. Unknown (not yet answered) is
 *  not "no": the caller waits for an answer before drawing or hiding. */
export function hasDoorbellFeature(identity: DeviceIdentity | null): boolean | null {
  return identity === null ? null : identity.features.includes(FEATURE_DOORBELL)
}

function recordingModeOf(raw: unknown): RecordingMode | null {
  if (typeof raw !== 'object' || raw === null) return null
  const mode: unknown = 'mode' in raw ? raw.mode : undefined
  return mode === 'continuous' || mode === 'events' ? mode : 'off'
}

function isSleeping(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw === null) return false
  return 'sleeping' in raw && raw.sleeping === true
}

/** What the camera IS right now: its name and reachability (the hub's slim
 *  row), its recording mode and, for a battery camera, whether it sleeps —
 *  re-read every 30 s. Null until answered. `enabled` false = never asks. */
export function useDeviceIdentity(system: System, deviceId: number, enabled = true): DeviceIdentity | null {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    const read = async (): Promise<void> => {
      try {
        const rows: readonly IdentityRow[] = await system.trpcClient.deviceManager.listAll.query({
          deviceIds: [deviceId],
          projection: 'slim',
        })
        const row = rows.find((r) => r.id === deviceId)
        if (row === undefined || cancelled) return
        const features = row.features ?? []
        const online = row.online ?? false
        const disabled = row.disabled ?? false
        const ask = liveQueryOf(system)
        // The mode only matters (and only polls) while online and enabled; a
        // failed read stays null, never "off".
        const recordingMode =
          online && !disabled ? recordingModeOf(await ask('recordingArchive', 'getDeviceConfig', { deviceId })) : null
        const sleeping = features.includes(FEATURE_BATTERY)
          ? isSleeping(await ask('battery', 'getStatus', { deviceId }))
          : false
        if (cancelled) return
        setIdentity({ name: row.name ?? '', online, disabled, features, recordingMode, sleeping })
      } catch {
        /* best-effort: the pill stays as it was */
      }
    }
    void read()
    const timer = setInterval(() => void read(), NAME_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [system, deviceId, enabled])
  return identity
}

export function TileCameraName({
  deviceId,
  identity,
  text,
  fallbackPrefix,
}: {
  readonly deviceId: number
  readonly identity: DeviceIdentity | null
  /** The name the client shows when it differs from the hub's (a local rename). */
  readonly text: string | undefined
  /** The word before the id when neither name is known ("Camera 5"). */
  readonly fallbackPrefix: string
}) {
  if (identity === null && text === undefined) return null
  const name =
    text ?? (identity !== null && identity.name !== '' ? identity.name : `${fallbackPrefix} ${String(deviceId)}`)
  const asleep = identity !== null && identity.sleeping && !identity.disabled
  const kind = cameraStatusKind({
    disabled: identity?.disabled ?? false,
    online: identity?.online ?? false,
    recordingMode: identity?.recordingMode ?? null,
  })
  return (
    <div style={ROW} data-testid="tile-camera-name">
      <span
        className="cs-glass"
        style={{ ...pillBase, fontSize: ov(11), fontWeight: 600, maxWidth: '100%' }}
      >
        {asleep ? (
          <svg
            style={{ width: ov(10), height: ov(10), flex: 'none' }}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            data-testid="tile-camera-name-moon"
          >
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </svg>
        ) : (
          <span
            data-testid="tile-camera-name-dot"
            data-kind={kind}
            style={{
              width: ov(8),
              height: ov(8),
              borderRadius: ov(4),
              flex: 'none',
              background: statusDotColor(kind),
            }}
          />
        )}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
      </span>
    </div>
  )
}

// ── Doorbell ─────────────────────────────────────────────────────────────────

interface DoorbellFacts {
  readonly lastPressedAt: number | null
  readonly ringingNow: boolean
}

function useDoorbellFacts(system: System, deviceId: number): DoorbellFacts {
  const [lastPressedAt, setLastPressedAt] = useState<number | null>(null)
  const [ringingUntil, setRingingUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  // The cap's slice seeds the last ring and self-heals a missed event; a camera
  // without the cap answers nothing, which reads as "never rang".
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      void system.trpcClient.doorbell.getStatus
        .query({ deviceId })
        .then((status: unknown) => {
          if (!cancelled) setLastPressedAt(readDoorbellStatus(status).lastPressedAt)
        })
        .catch(() => {
          /* no doorbell cap: never rang */
        })
    }
    read()
    const timer = setInterval(read, FIELDS_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [system, deviceId])

  useLiveEvent<unknown>(EventCategory.DoorbellOnPressed, (evt) => {
    const parsed = parseDoorbellEvent(evt.data)
    if (parsed === null || parsed.deviceId !== deviceId) return
    setLastPressedAt(parsed.timestamp)
    setRingingUntil(Date.now() + RING_WINDOW_MS)
  })

  // The tick expires the ringing window and refreshes the "N ago" label.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ringingUntil > Date.now() ? 500 : AGO_TICK_MS)
    return () => clearInterval(timer)
  }, [ringingUntil])

  return { lastPressedAt, ringingNow: now < ringingUntil }
}

export function TileDoorbell({
  system,
  deviceId,
  labels,
}: {
  readonly system: System
  readonly deviceId: number
  readonly labels: TileLabels
}) {
  const { lastPressedAt, ringingNow } = useDoorbellFacts(system, deviceId)
  const ago = formatRingAgo(lastPressedAt, Date.now())
  if (!ringingNow && ago === null) return null
  return (
    <div style={ROW} data-testid="tile-doorbell">
      <span
        style={{
          ...pillBase,
          gap: ov(4),
          fontSize: ov(11),
          fontWeight: 700,
          background: ringingNow
            ? 'color-mix(in srgb, var(--color-primary) 15%, transparent)'
            : 'color-mix(in srgb, var(--color-background) 80%, transparent)',
          color: ringingNow ? 'var(--color-primary)' : 'var(--color-foreground-muted)',
        }}
      >
        <svg
          style={{ width: ov(13), height: ov(13) }}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10.268 21a2 2 0 0 0 3.464 0" />
          <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
        </svg>
        {ringingNow ? labels.ringing : fillLabel(labels.lastRing, { time: ago ?? '' })}
      </span>
    </div>
  )
}

// ── Readouts ─────────────────────────────────────────────────────────────────

const inFlight = new Map<string, Promise<readonly DeviceLiveField[]>>()

function isObjectLike(v: unknown): v is Record<string, unknown> {
  return (typeof v === 'object' || typeof v === 'function') && v !== null
}

/** The SDK client is a proxy over every router, and the router a field lives
 *  under is data (the cap's own name), so a procedure is found by name and
 *  narrowed step by step — no cast. A failed read is logged with the device
 *  and answers null (unknown), never an empty list. */
export function liveQueryOf(system: System): LiveQuery {
  return async (router, method, input) => {
    const client: unknown = system.trpcClient
    const routerNode = isObjectLike(client) ? client[router] : undefined
    const procedure = isObjectLike(routerNode) ? routerNode[method] : undefined
    const query = isObjectLike(procedure) ? procedure.query : undefined
    if (typeof query !== 'function') return null
    try {
      return await Reflect.apply(query, procedure, [input])
    } catch (error) {
      emitHost({
        type: 'log',
        scope: 'readouts',
        msg: `live field read failed: ${router}.${method}`,
        data: { deviceId: input.deviceId, error: error instanceof Error ? error.message : String(error) },
      })
      return null
    }
  }
}

/** One device's live rows, shared by every chip that reads from it: a second
 *  chip asking inside a second joins the read already in flight. */
function readDeviceFields(system: System, deviceId: number): Promise<readonly DeviceLiveField[]> {
  const key = String(deviceId)
  const pending = inFlight.get(key)
  if (pending !== undefined) return pending
  const read = fetchDeviceLiveFields(liveQueryOf(system), deviceId).finally(() => {
    setTimeout(() => inFlight.delete(key), 1000)
  })
  inFlight.set(key, read)
  return read
}

function useDeviceFields(system: System, deviceId: number): readonly DeviceLiveField[] {
  const [fields, setFields] = useState<readonly DeviceLiveField[]>([])
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      void readDeviceFields(system, deviceId).then((rows) => {
        if (!cancelled) setFields(rows)
      })
    }
    read()
    const timer = setInterval(read, FIELDS_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [system, deviceId])
  // A sensor's slice write is announced as `device.state-changed`: re-read then.
  const source = deviceId
  useLiveEvent<{ deviceId?: number }>(EventCategory.DeviceStateChanged, (evt) => {
    if (evt.data?.deviceId !== source) return
    void readDeviceFields(system, deviceId).then(setFields)
  })
  return fields
}

export function TileReadout({
  system,
  deviceId,
  readout,
  labels,
}: {
  readonly system: System
  readonly deviceId: number
  readonly readout: TileReadoutConfig
  readonly labels: TileLabels
}) {
  const fields = useDeviceFields(system, readoutDeviceId(readout, deviceId))
  const text = useMemo(
    () => readoutText(readout, fields, { on: labels.on, off: labels.off }),
    [readout, fields, labels.on, labels.off],
  )
  return (
    <div style={ROW} data-testid={`tile-readout-${readout.id}`}>
      <span
        style={{
          ...pillBase,
          gap: ov(5),
          padding: `${ov(3)} ${ov(7)}`,
          borderRadius: ov(6),
          alignItems: 'baseline',
          background: 'color-mix(in srgb, var(--color-background) 55%, transparent)',
          color: 'var(--color-foreground)',
        }}
      >
        {readout.showLabel === false ? null : (
          <span style={{ fontSize: ov(10), fontWeight: 600, color: 'var(--color-foreground-muted)' }}>
            {readout.label}
          </span>
        )}
        <span style={{ fontSize: ov(12), fontWeight: 700 }}>{text}</span>
      </span>
    </div>
  )
}

// ── The viewing device ───────────────────────────────────────────────────────

function useClock(locale: string): string {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), msToNextMinute(Date.now()))
    return () => clearTimeout(timer)
  }, [now])
  return formatClock(now, locale)
}

// ── Device info glyphs ───────────────────────────────────────────────────────
// The same icons the app's own pill draws (lucide paths, inline: the embed has
// no icon set). Each row of the pill is a glyph plus its value (planning#865).

type DeviceInfoGlyph =
  | 'clock'
  | 'batteryFull'
  | 'batteryLow'
  | 'batteryCharging'
  | 'wifi'
  | 'wifiOff'
  | 'cellular'
  | 'ethernet'

const DEVICE_INFO_GLYPHS: Readonly<Record<DeviceInfoGlyph, readonly string[]>> = {
  clock: ['M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z', 'M12 6v6l4 2'],
  batteryFull: ['M4 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z', 'M22 11v2', 'M6 11v2', 'M10 11v2', 'M14 11v2'],
  batteryLow: ['M4 7h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z', 'M22 11v2', 'M6 11v2'],
  batteryCharging: ['M15 7h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-2', 'M6 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h1', 'm11 7-3 5h4l-3 5', 'M22 11v2'],
  wifi: ['M12 20h.01', 'M2 8.82a15 15 0 0 1 20 0', 'M5 12.859a10 10 0 0 1 14 0', 'M8.5 16.429a5 5 0 0 1 7 0'],
  wifiOff: ['M12 20h.01', 'M8.5 16.429a5 5 0 0 1 7 0', 'M5 12.859a10 10 0 0 1 5.17-2.69', 'M19 12.859a10 10 0 0 0-2.007-1.523', 'M2 8.82a15 15 0 0 1 4.177-2.643', 'M22 8.82a15 15 0 0 0-11.288-3.764', 'm2 2 20 20'],
  cellular: ['M2 20h.01', 'M7 20v-4', 'M12 20v-8', 'M17 20V8'],
  ethernet: ['m15 20 3-3h2a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2l3 3z', 'M6 8v1', 'M10 8v1', 'M14 8v1', 'M18 8v1'],
}

function DeviceInfoIcon({ glyph, color }: { readonly glyph: DeviceInfoGlyph; readonly color: string }) {
  return (
    <svg
      style={{ width: ov(14), height: ov(14), flex: 'none', color }}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-glyph={glyph}
    >
      {DEVICE_INFO_GLYPHS[glyph].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

function networkGlyph(kind: NonNullable<DeviceInfo['network']>['kind']): DeviceInfoGlyph {
  if (kind === 'offline') return 'wifiOff'
  if (kind === 'cellular') return 'cellular'
  if (kind === 'ethernet') return 'ethernet'
  return 'wifi'
}

export function TileDeviceInfo({ info, labels }: { readonly info: DeviceInfo | undefined; readonly labels: TileLabels }) {
  const clock = useClock(info?.locale ?? 'en')
  if (info === undefined) return null
  const muted = 'var(--color-foreground-muted)'
  const batteryColor =
    info.battery?.charging === true
      ? 'var(--color-info)'
      : info.battery !== null && info.battery !== undefined && info.battery.percentage <= LOW_BATTERY_PCT
        ? 'var(--color-danger)'
        : muted
  const batteryGlyph: DeviceInfoGlyph =
    info.battery?.charging === true
      ? 'batteryCharging'
      : info.battery !== null && info.battery !== undefined && info.battery.percentage <= LOW_BATTERY_PCT
        ? 'batteryLow'
        : 'batteryFull'
  const net = info.network
  const netColor =
    net === null || net === undefined
      ? muted
      : net.kind === 'offline'
        ? 'var(--color-danger)'
        : net.strengthPct !== null && net.strengthPct < WEAK_WIFI_PCT
          ? 'var(--color-warning)'
          : muted
  // Each metric's glyph wears its own token; the value keeps the muted / state tone.
  const clockIcon = 'var(--color-primary)'
  const batteryIcon =
    info.battery?.charging === true
      ? 'var(--color-info)'
      : batteryColor === muted
        ? 'var(--color-success)'
        : batteryColor
  const netIcon = netColor === muted ? 'var(--color-info)' : netColor
  const item: CSSProperties = { display: 'flex', alignItems: 'center', gap: ov(2) }
  return (
    <div style={ROW} data-testid="tile-device-info">
      <span
        style={{
          ...pillBase,
          gap: ov(4),
          padding: `${ov(2)} ${ov(4)}`,
          borderRadius: ov(6),
          fontSize: ov(11),
          fontWeight: 600,
          background: 'var(--color-surface)',
          color: muted,
        }}
      >
        <span style={item} data-testid="tile-device-info-clock">
          <DeviceInfoIcon glyph="clock" color={clockIcon} />
          {clock}
        </span>
        {info.battery ? (
          <span style={{ ...item, color: batteryColor }} data-testid="tile-device-info-battery">
            <DeviceInfoIcon glyph={batteryGlyph} color={batteryIcon} />
            {`${String(info.battery.percentage)}%`}
          </span>
        ) : null}
        {net ? (
          <span
            style={item}
            role="img"
            aria-label={net.kind === 'offline' ? labels.offline : (net.label ?? net.kind)}
            data-testid="tile-device-info-network"
          >
            <DeviceInfoIcon glyph={networkGlyph(net.kind)} color={netIcon} />
          </span>
        ) : null}
      </span>
    </div>
  )
}
