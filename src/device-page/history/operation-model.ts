/** How an operation reads: what changed, who did it, its details, and the days and the people the list is told by. */
import type { Translate } from '../../data/export-format.js'
import { friendlyDateLabel } from '../../lib/friendly-date.js'
import { commandName, fieldName, valueName, type OnOffWords } from './cap-words.js'
import type { LockPerson, Operation, OperationActor } from './operation-parse.js'

/** Names the hub's ledger does not carry; `undefined` = not known to this person. */
export interface ActorNames {
  readonly action: (id: string) => string | undefined
  readonly automation: (id: string) => string | undefined
  readonly addon: (id: string) => string | undefined
}

export interface Person {
  readonly key: string
  readonly label: string
}

export interface OperationView {
  readonly id: string
  readonly time: string
  readonly what: string
  readonly who: string
  readonly failed: boolean
  readonly person: Person | null
  readonly details: readonly { readonly label: string; readonly value: string }[]
}

export interface OperationDay {
  readonly key: string
  readonly label: string
  readonly rows: readonly OperationView[]
}

export interface OperationWording {
  readonly t: Translate
  readonly language: string
  readonly now: number
  readonly names: ActorNames
  /** The hub's own identifiers under a row: for an administrator. */
  readonly technical: boolean
}

/** The hub runs an automation block as an addon of this name. */
const BLOCK_PREFIX = 'core-block-'
const METHOD_KEYS: Readonly<Record<string, string>> = {
  pin: 'v2.devicePage.history.method.pin',
  rfid: 'v2.devicePage.history.method.rfid',
  fingerprint: 'v2.devicePage.history.method.fingerprint',
  'finger-vein': 'v2.devicePage.history.method.fingerVein',
  face: 'v2.devicePage.history.method.face',
  biometric: 'v2.devicePage.history.method.biometric',
  manual: 'v2.devicePage.history.method.manual',
  remote: 'v2.devicePage.history.method.remote',
  auto: 'v2.devicePage.history.method.auto',
  schedule: 'v2.devicePage.history.method.schedule',
}
const OUTCOME_KEYS = {
  ok: 'v2.devicePage.history.outcome.ok',
  failed: 'v2.devicePage.history.outcome.failed',
  device: 'v2.devicePage.history.outcome.device',
} as const satisfies Record<Operation['outcome'], string>
const WORD_KEYS = {
  scheduler: 'v2.devicePage.history.by.schedule',
  composition: 'v2.devicePage.history.by.composition',
  node: 'v2.devicePage.history.by.node',
  unknown: 'v2.devicePage.history.by.unknown',
} as const

function lockPersonName(person: LockPerson, t: Translate): string | null {
  return person.name ?? (person.userRef === null ? null : t('v2.devicePage.history.by.slot', { slot: person.userRef }))
}

export function actorText(actor: OperationActor, { t, names }: Pick<OperationWording, 't' | 'names'>): string {
  switch (actor.kind) {
    case 'user':
      return actor.name
    case 'action': {
      const name = names.action(actor.actionId) ?? (actor.automationId === null ? undefined : names.automation(actor.automationId))
      return name ?? t('v2.devicePage.history.by.automation')
    }
    case 'addon': {
      if (actor.addonId.startsWith(BLOCK_PREFIX)) return names.automation(actor.addonId.slice(BLOCK_PREFIX.length)) ?? t('v2.devicePage.history.by.automation')
      const addon = names.addon(actor.addonId) ?? (actor.addonId === '' ? t('v2.devicePage.history.by.addon') : actor.addonId)
      return actor.behalf === null ? addon : `${addon} · ${actor.behalf}`
    }
    case 'device': {
      if (actor.person === null) return t('v2.devicePage.history.by.device')
      const method = t(METHOD_KEYS[actor.person.method] ?? 'v2.devicePage.history.method.unknown')
      const name = lockPersonName(actor.person, t)
      return name === null ? method : `${name} · ${method}`
    }
    default:
      return t(WORD_KEYS[actor.kind])
  }
}

/** Whoever the row can be filtered by: a person of the hub, or one the lock names. */
export function personOf(actor: OperationActor, t: Translate): Person | null {
  if (actor.kind === 'user') return { key: `user:${actor.id}`, label: actor.name }
  if (actor.kind !== 'device' || actor.person === null) return null
  const label = lockPersonName(actor.person, t)
  return label === null ? null : { key: `lock:${label}`, label }
}

/** Every person of the loaded rows once, the most recent first. */
export function peopleOf(operations: readonly Operation[], t: Translate): readonly Person[] {
  const people = operations.map((o) => personOf(o.actor, t)).filter((p): p is Person => p !== null)
  return [...new Map(people.map((p) => [p.key, p])).values()]
}

function whatText(op: Operation, { t, language }: OperationWording, words: OnOffWords): string {
  if (op.fire !== null) {
    const event = op.fire.source === null ? op.fire.event : `${op.fire.source} · ${op.fire.event}`
    return op.fire.count > 1 ? `${event} ×${op.fire.count}` : event
  }
  if (op.field === null) {
    const command = op.command
    return command === null ? t('v2.devicePage.history.command') : (commandName(op.cap, command.method, command.args, language) ?? command.method)
  }
  const change = `${valueName(op.cap, op.field, op.from, language, words)} → ${valueName(op.cap, op.field, op.to, language, words)}`
  // "Off → On" says what it is about; every other value needs its name.
  return op.field === 'on' ? change : `${fieldName(op.cap, op.field, language)} ${change}`
}

const clock = (at: number, language: string, seconds: boolean): string =>
  new Date(at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hourCycle: 'h23' })

function detailsOf(op: Operation, wording: OperationWording): OperationView['details'] {
  const { t, language, technical } = wording
  const { command } = op
  const lines: readonly (readonly [string, string | null])[] = [
    ['v2.devicePage.history.detail.command', command === null ? null : (commandName(op.cap, command.method, command.args, language) ?? command.method)],
    ['v2.devicePage.history.detail.outcome', t(OUTCOME_KEYS[op.outcome])],
    ['v2.devicePage.history.detail.reason', command?.error ?? null],
    ['v2.devicePage.history.detail.when', `${new Date(op.at).toLocaleDateString(language, { day: 'numeric', month: 'short' })}, ${clock(op.at, language, true)}`],
    ['v2.devicePage.history.detail.value', technical ? `${op.cap}${op.field === null ? '' : `.${op.field}`}` : null],
    ['v2.devicePage.history.detail.call', technical && command !== null ? `${command.method}(${Object.keys(command.args).length === 0 ? '' : JSON.stringify(command.args)})` : null],
    ['v2.devicePage.history.detail.reference', technical ? op.id : null],
  ]
  return lines.flatMap(([key, value]) => (value === null ? [] : [{ label: t(key), value }]))
}

export function operationView(op: Operation, wording: OperationWording): OperationView {
  const { t, language } = wording
  return {
    id: op.id,
    time: clock(op.at, language, false),
    what: whatText(op, wording, { on: t('v2.devicePage.history.on'), off: t('v2.devicePage.history.off') }),
    who: actorText(op.actor, wording),
    failed: op.outcome === 'failed',
    person: personOf(op.actor, t),
    details: detailsOf(op, wording),
  }
}

/** Pages overlap when something happens between two reads: a row is kept once, the newest first. */
export function mergeOperations(pages: readonly (readonly Operation[])[]): readonly Operation[] {
  return [...new Map(pages.flat().map((op) => [op.id, op])).values()].sort((a, b) => b.at - a.at)
}

/** The rows under their days, for one person or for everyone. */
export function operationDays(operations: readonly Operation[], person: string | null, wording: OperationWording): readonly OperationDay[] {
  const { t, language, now } = wording
  const labels = { today: t('v2.devicePage.history.today'), yesterday: t('v2.devicePage.history.yesterday') }
  const days = new Map<string, OperationDay>()
  for (const op of operations) {
    const view = operationView(op, wording)
    if (person !== null && view.person?.key !== person) continue
    const key = new Date(op.at).toDateString()
    const day = days.get(key)
    days.set(key, day === undefined ? { key, label: friendlyDateLabel(op.at, now, language, labels), rows: [view] } : { ...day, rows: [...day.rows, view] })
  }
  return [...days.values()]
}
