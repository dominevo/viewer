/**
 * `deviceTransitions.listTransitions` as the page reads it: one row is a command somebody sent, a change the device reported,
 * or an event it fired. A hub of another version may send a row that does not read: it is dropped, never drawn half.
 */
import { isRecord } from '../../data/cap-query.js'
import type { PastValue } from './cap-words.js'

export interface LockPerson {
  readonly name: string | null
  /** The lock's own slot for a person it has no name of. */
  readonly userRef: string | null
  readonly method: string
}

export type OperationActor =
  | { readonly kind: 'user'; readonly id: string; readonly name: string }
  | { readonly kind: 'addon'; readonly addonId: string; readonly behalf: string | null }
  | { readonly kind: 'action'; readonly actionId: string; readonly automationId: string | null }
  | { readonly kind: 'scheduler' | 'composition' | 'node'; readonly id: string }
  | { readonly kind: 'device'; readonly person: LockPerson | null }
  | { readonly kind: 'unknown' }

export interface Operation {
  readonly id: string
  readonly at: number
  readonly cap: string
  /** `null` = a command that names no field. */
  readonly field: string | null
  readonly from: PastValue
  readonly to: PastValue
  readonly outcome: 'ok' | 'failed' | 'device'
  readonly actor: OperationActor
  readonly command: { readonly method: string; readonly args: Readonly<Record<string, unknown>>; readonly error: string | null } | null
  readonly fire: { readonly event: string; readonly source: string | null; readonly count: number } | null
}

export interface OperationsPage {
  readonly operations: readonly Operation[]
  readonly nextCursor: string | null
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)

function pastValue(raw: unknown): PastValue {
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') return raw
  return isRecord(raw) ? raw : null
}

function personOf(raw: unknown): LockPerson | null {
  return isRecord(raw) ? { name: text(raw.name), userRef: text(raw.userRef), method: text(raw.method) ?? 'unknown' } : null
}

function behalfOf(raw: unknown): string | null {
  return isRecord(raw) ? (text(raw.principalName) ?? text(raw.principalId)) : null
}

function actorOf(raw: unknown): OperationActor {
  if (!isRecord(raw)) return { kind: 'unknown' }
  switch (raw.kind) {
    case 'user': {
      const name = text(raw.username)
      return name === null ? { kind: 'unknown' } : { kind: 'user', id: text(raw.userId) ?? name, name }
    }
    case 'addon':
      return { kind: 'addon', addonId: text(raw.addonId) ?? '', behalf: behalfOf(raw.onBehalf) }
    case 'action':
      return { kind: 'action', actionId: text(raw.actionId) ?? '', automationId: text(raw.automationId) }
    case 'scheduler':
      return { kind: 'scheduler', id: text(raw.schedulerId) ?? '' }
    case 'composition':
      return { kind: 'composition', id: text(raw.owner) ?? '' }
    case 'node':
      return { kind: 'node', id: text(raw.nodeId) ?? '' }
    case 'device':
      return { kind: 'device', person: personOf(raw.principal) }
    default:
      return { kind: 'unknown' }
  }
}

function operationOf(raw: unknown): readonly Operation[] {
  if (!isRecord(raw)) return []
  const { id, at, capName, field, outcome } = raw
  if (typeof id !== 'string' || typeof at !== 'number' || typeof capName !== 'string' || typeof field !== 'string') return []
  const command = isRecord(raw.command) && typeof raw.command.method === 'string' ? raw.command : null
  const fire = isRecord(raw.fire) && typeof raw.fire.eventType === 'string' ? raw.fire : null
  const actor = actorOf(raw.actor)
  return [
    {
      id,
      at,
      cap: capName,
      field: field === '*' ? null : field,
      from: pastValue(raw.from),
      to: pastValue(raw.to),
      outcome: outcome === 'ok' || outcome === 'failed' ? outcome : 'device',
      // Who pressed a keypad travels on the event it fired.
      actor: fire !== null && isRecord(fire.principal) ? { kind: 'device', person: personOf(fire.principal) } : actor,
      command: command === null ? null : { method: String(command.method), args: isRecord(command.args) ? command.args : {}, error: text(command.error) },
      fire: fire === null ? null : { event: String(fire.eventType), source: text(fire.sourceId), count: typeof fire.count === 'number' ? fire.count : 1 },
    },
  ]
}

/** `null` = not the shape of an answer: unreadable, never an empty past. */
export function parseOperations(raw: unknown): OperationsPage | null {
  if (!isRecord(raw) || !Array.isArray(raw.transitions)) return null
  return { operations: raw.transitions.flatMap(operationOf), nextCursor: text(raw.nextCursor) }
}
