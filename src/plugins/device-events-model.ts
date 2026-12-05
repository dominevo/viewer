/**
 * device-events-model — a device's recent events as the kit draws them, from the hub's
 * `deviceTransitions.listTransitions` rows. Pure: no React, no I/O.
 *
 * One row is one thing that happened to the device: a command somebody sent (outcome `ok` /
 * `failed`, with an actor) or a change the device made on its own (outcome `device`).
 * The hub is a different version from this app at times, so the rows are narrowed here
 * and a row that does not read is dropped, never drawn half.
 */
import type { DataListStatusTone } from '../components/ui/DataListRow.js'

export type DeviceEventActorKind = 'user' | 'addon' | 'action' | 'scheduler' | 'composition' | 'node' | 'device' | 'unknown'

export interface DeviceEventRow {
  readonly id: string
  readonly at: number
  /** `<cap>.<field>`, or the command's method for a command with no field effect. */
  readonly what: string
  /** The value before and after, already text; `null` when the row carries no value (a command with no effect). */
  readonly from: string | null
  readonly to: string | null
  readonly tone: DataListStatusTone
  readonly actorKind: DeviceEventActorKind
  /** The person's name for `user`, the addon id for `addon` / `action` / `scheduler`; null otherwise. */
  readonly actorName: string | null
}

export interface DeviceEventsPage {
  readonly rows: readonly DeviceEventRow[]
}

const ACTOR_KINDS: readonly DeviceEventActorKind[] = ['user', 'addon', 'action', 'scheduler', 'composition', 'node', 'device']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A transition value as one short line. */
export function formatEventValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return '{...}'
}

function actorOf(raw: unknown): { readonly kind: DeviceEventActorKind; readonly name: string | null } {
  if (!isRecord(raw) || typeof raw.kind !== 'string') return { kind: 'unknown', name: null }
  const kind = ACTOR_KINDS.find((k) => k === raw.kind)
  if (kind === undefined) return { kind: 'unknown', name: null }
  if (kind === 'user') return { kind, name: typeof raw.username === 'string' ? raw.username : null }
  if (kind === 'addon' || kind === 'action' || kind === 'scheduler') {
    return { kind, name: typeof raw.addonId === 'string' ? raw.addonId : null }
  }
  return { kind, name: null }
}

function toneOf(outcome: unknown): DataListStatusTone {
  if (outcome === 'failed') return 'danger'
  if (outcome === 'ok') return 'success'
  return 'neutral'
}

function parseRow(raw: unknown): DeviceEventRow | null {
  if (!isRecord(raw)) return null
  const { id, at, capName, field } = raw
  if (typeof id !== 'string' || typeof at !== 'number' || typeof capName !== 'string' || typeof field !== 'string') return null
  const command = isRecord(raw.command) ? raw.command : null
  const method = command !== null && typeof command.method === 'string' ? command.method : null
  const noEffect = field === '*'
  const actor = actorOf(raw.actor)
  return {
    id,
    at,
    what: noEffect ? (method ?? capName) : `${capName}.${field}`,
    from: noEffect ? null : formatEventValue(raw.from),
    to: noEffect ? null : formatEventValue(raw.to),
    tone: toneOf(raw.outcome),
    actorKind: actor.kind,
    actorName: actor.name,
  }
}

/** `listTransitions`' answer, newest first as the hub sent it; `null` when it is not that shape. */
export function parseDeviceEvents(raw: unknown): DeviceEventsPage | null {
  if (!isRecord(raw) || !Array.isArray(raw.transitions)) return null
  const rows = raw.transitions.flatMap((row: unknown) => {
    const parsed = parseRow(row)
    return parsed === null ? [] : [parsed]
  })
  return { rows }
}
