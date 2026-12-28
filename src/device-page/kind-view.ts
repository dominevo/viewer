/**
 * kind-view — the page of the kinds read from their own capability (planning#1422), as pure data: the large words, the
 * groups of readings, the food to dispense, and the hero model with the commands as its rows, so that the page's one
 * sender, its held values and its failures serve them like any other control.
 *
 * What the hub's summary says in facts and tiles is dropped: the capability says it in full. Unknown is a dash.
 */
import type { HeroAction, HeroControl, HeroModel, HeroRow, HeroText } from '@dominevo/types'
import { deviceIconKey, vocabTextFor } from '@dominevo/types/client'

import type { UnitPreference } from '../account/use-unit-preference.js'
import '../lib/framework-catalogs.js'
import { CANCEL_FEED_ID } from './command-safety.js'
import { containerView } from './container-view.js'
import { energyView } from './energy-view.js'
import { eventsView } from './events-view.js'
import { gatewayView } from './gateway-view.js'
import type { ContainerPart } from './kind-schemas.js'
import { isStatusKind, STATUS_CAPS, type StatusAnswer } from './kind-status.js'
import { notifierView } from './notifier-view.js'
import { feederView, fountainView } from './pet-view.js'
import { STATION_CAP, STATION_GROUPS, STATION_LEAD, stationValue } from './station-view.js'
import { STATION_READINGS } from './station-readings.generated.js'
import { updateView } from './update-view.js'
import { vehicleView } from './vehicle-view.js'
import { weatherView } from './weather-view.js'
import { workloadView } from './workload-view.js'
import { get, isNumber } from './page-parts.js'

export interface KindRow {
  readonly key: string
  readonly label: string
  /** `null` = not reported. */
  readonly value: string | null
  /** A moment, said by how long ago it was. */
  readonly at: number | null
}
export interface KindGroup {
  readonly key: string
  readonly title: string
  readonly rows: readonly KindRow[]
}
/** Where the food comes from, by the argument the feeder takes it under: `grams` = the one hopper it has. */
export type FeedSource = 'grams' | 'hopper1' | 'hopper2'
export interface FeedView {
  /** Grams it starts at, for each hopper: its own last portion. */
  readonly portions: Readonly<Record<FeedSource, number>>
  readonly min: number
  readonly max: number
  readonly dual: boolean
  readonly held: boolean
  /** The last portion the feeder names, and when that was read; `null` = it names none. */
  readonly last: string | null
  readonly readAt: number | null
}
/** A row that opens another device, or a page outside the app. */
export interface KindLink {
  readonly key: string
  readonly label: string
  readonly value: string | null
  readonly to: { readonly kind: 'device'; readonly deviceId: number; readonly name: string } | { readonly kind: 'url'; readonly url: string }
}
export interface KindContext {
  readonly word: (key: string, values?: Readonly<Record<string, number>>) => string
  readonly language: string
  readonly units: UnitPreference
  readonly now: number
  readonly mayCommand: boolean
  readonly admin: boolean
}
/** What one kind says; the rest is the same for all. */
export interface KindPart {
  readonly headline: string
  readonly subline?: string
  readonly problem?: string | null
  readonly note?: string | null
  readonly since?: { readonly at: number; readonly kind: 'updated' | 'changed' } | null
  readonly groups: readonly KindGroup[]
  readonly rows?: readonly HeroRow[]
  readonly feed?: FeedView | null
  /** The device itself reports it; the hub's own word may only repeat the command it was sent. */
  readonly dispensing?: boolean
  readonly held?: readonly string[]
  readonly links?: readonly KindLink[]
  /** The devices this one is made of, in the hub's order. */
  readonly parts?: readonly ContainerPart[]
  /** How its state is drawn, where the hub's model has no reading of it. */
  readonly look?: { readonly state: HeroModel['state']; readonly tone: HeroModel['look']['tone'] } | null
  /** The hub calls it an alert for a fault that is none. */
  readonly healthy?: boolean
}
export interface KindView extends Required<Omit<KindPart, 'rows' | 'healthy' | 'held' | 'look'>> {
  readonly model: HeroModel
  readonly held: ReadonlySet<string>
}

export const DASH = '—'
export const same = (text: string): HeroText => ({ en: text, it: text })
export const kindRow = (key: string, label: string, value: string | null, at: number | null = null): KindRow => ({ key, label, value, at })
export const actionControl = (action: HeroAction): HeroControl => ({ kind: 'action', action })
export const percent = (value: number | null): string | null => (value === null ? null : `${Math.round(value)}%`)

/** What a person who may not command it still reads: a switch by its word, a number by itself. */
export function blockedRows(controls: readonly HeroControl[], word: KindContext['word'], language: string): readonly KindRow[] {
  return controls.flatMap((c): readonly KindRow[] => {
    if (c.kind === 'toggle') return [kindRow(c.id, c.label.en, c.on === null ? null : word(c.on ? 'v2.devicePage.on' : 'v2.devicePage.off'))]
    if (c.kind === 'number' || c.kind === 'slider') return [kindRow(c.id, c.label.en, c.value === null ? null : [new Intl.NumberFormat(language).format(c.value), c.unit].filter((p) => p !== '').join(' '))]
    return []
  })
}

function stationPart(status: unknown, { word, units, language }: KindContext): KindPart {
  const words = vocabTextFor(language.toLowerCase().startsWith('it') ? 'it' : 'en')
  const at = get(status, 'lastFetchedAt')
  const groups = STATION_GROUPS.flatMap(({ key, always, more }): readonly KindGroup[] => {
    const read = [...always, ...more].map((field) => ({ field, value: stationValue(status, field, units, language) }))
    if (read.every(({ value }) => value === null)) return []
    const drawn = read.filter(({ field, value }) => value !== null || always.includes(field))
    return [{ key, title: word(`v2.devicePage.station.${key}`), rows: drawn.map(({ field, value }) => kindRow(field, words.text(STATION_READINGS[field].label), value)) }]
  })
  return { headline: stationValue(status, STATION_LEAD, units, language) ?? DASH, since: isNumber(at) && at > 0 ? { at, kind: 'updated' } : null, groups }
}

const offers = (model: HeroModel, id: string): boolean => model.rows.some((row) => row.controls.some((c) => c.kind === 'action' && c.action.id === id))

/** `undefined` = the capability has nothing readable. */
function partOf(cap: string, model: HeroModel, answer: StatusAnswer, context: KindContext): KindPart | undefined {
  const status = answer.status[cap] ?? null
  switch (cap) {
    case STATION_CAP:
      return status === null ? undefined : stationPart(status, context)
    case 'pet-feeder':
      return feederView(status, answer, context, offers(model, CANCEL_FEED_ID))
    case 'pet-fountain':
      return fountainView(status, answer, context)
    case 'update':
      return updateView(status, answer, context)
    case 'event-emitter':
      return eventsView(status, context)
    case 'workload':
      return workloadView(status, answer, model.role, context)
    case 'energy-system':
      return energyView(status, answer, context)
    case 'weather':
      return weatherView(status, model, context)
    case 'notifier':
      return notifierView(status, answer, context)
    case 'vehicle':
      return vehicleView(status, context)
    case 'gateway':
      return gatewayView(answer, context)
    case 'container':
      return containerView(answer, context)
    default:
      return undefined
  }
}

/** Of these the hub's summary repeats nothing: whatever it carries besides stays on the page. */
const KEEPS_FACTS: ReadonlySet<string> = new Set(['workload', 'energy-system', 'gateway', 'container', 'notifier', 'vehicle'])
const KEEPS_ROWS: ReadonlySet<string> = new Set([...KEEPS_FACTS, 'weather'])
/** What the hub's model draws a device with when it has no icon for its kind. */
const NO_ICON = 'power'
const withKindIcon = (model: HeroModel): HeroModel => (model.look.icon === NO_ICON ? { ...model, look: { ...model.look, icon: deviceIconKey(model.type, model.role) } } : model)
const NOTHING = { headline: '', subline: '', problem: null, note: null, since: null, groups: [], feed: null, dispensing: false, links: [], parts: [] } as const

/** `null` = the hero model says this kind in full. `answer` is `undefined` while it is read and `null` when it could not be. */
export function kindView(model: HeroModel, answer: StatusAnswer | null | undefined, context: KindContext): KindView | null {
  if (!isStatusKind(model.type)) return null
  const cap = STATUS_CAPS[model.type]?.[0]
  const kept: HeroModel = KEEPS_FACTS.has(model.type) ? withKindIcon(model) : { ...model, facts: [], sideTiles: { left: [], right: [] } }
  const base: HeroModel = { ...kept, ...(KEEPS_ROWS.has(model.type) ? {} : { rows: [] }) }
  const part = answer == null || (cap !== undefined && !answer.methods.has(cap)) ? undefined : partOf(cap ?? model.type, model, answer, context)
  const offline = model.state === 'offline'
  if (part === undefined) {
    const unread = answer !== undefined && !offline ? context.word('v2.devicePage.status.unread') : null
    // The hub's own words stay: they are what is known.
    return { ...NOTHING, model: base, note: unread, held: new Set() }
  }
  const { healthy = false, rows = [], held = [], look = null, ...said } = part
  const calm = healthy && model.state === 'alert' ? { state: 'idle' as const, look: { ...model.look, tone: 'muted' as const } } : {}
  const drawn = look === null || offline ? {} : { state: look.state, look: { ...base.look, tone: look.tone } }
  return {
    ...NOTHING,
    ...said,
    note: offline ? null : (said.note ?? null),
    // An offline device says so; its last words are not what it does now.
    ...(offline ? { headline: '', subline: '', since: null } : {}),
    model: { ...base, ...calm, ...drawn, rows: [...rows, ...base.rows] },
    held: new Set(held),
  }
}
