/** `deviceHistory.listSeries` and `query` as the charts read them. A series or an answer that does not read is not drawn as empty. */
import { isRecord } from '../../../data/cap-query.js'
import { fieldName } from '../cap-words.js'

export type SeriesKind = 'gauge' | 'counter' | 'boolean' | 'enum'
export type Resolution = 'raw' | '5m' | '1h' | '1d'

export interface Series {
  /** Key and scope: a key may have several scopes. */
  readonly id: string
  readonly key: string
  readonly scope: string
  readonly kind: SeriesKind
  readonly unit: string | null
  readonly name: string
  /** The capability field it records; `null` for a series an addon declares. */
  readonly source: { readonly cap: string; readonly field: string } | null
  /** Recorded on change and in force until the next one; a producer's silence is a hole instead. */
  readonly held: boolean
  /** Its values are free text the hub keeps for administrators: named, never asked for. */
  readonly withheld: boolean
  /** When it was first recorded; `null` = the hub does not say. */
  readonly since: number | null
}

export interface HistoryPoint {
  readonly t: number
  readonly mean: number | null
  readonly last: number | null
  readonly delta: number | null
  readonly state: string | null
  readonly states: Readonly<Record<string, number>> | null
}

export interface HistoryAnswer {
  readonly resolution: Resolution
  /** The value in force before the window. */
  readonly before: { readonly value: number | null; readonly state: string | null } | null
  readonly points: readonly HistoryPoint[]
  /** Too many points for the window: only the newest are here. */
  readonly cut: boolean
}

const KINDS: readonly string[] = ['gauge', 'counter', 'boolean', 'enum'] satisfies readonly SeriesKind[]
const RESOLUTIONS: readonly string[] = ['raw', '5m', '1h', '1d'] satisfies readonly Resolution[]
const isKind = (v: unknown): v is SeriesKind => typeof v === 'string' && KINDS.includes(v)
const isResolution = (v: unknown): v is Resolution => typeof v === 'string' && RESOLUTIONS.includes(v)
const numberOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const textOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** `cap:<name>.<field>`. */
function sourceOf(key: string): Series['source'] {
  const [, cap, field] = /^cap:([^.]+)\.(.+)$/.exec(key) ?? []
  return cap === undefined || field === undefined ? null : { cap, field }
}

/** Computed by the hub from the power, so no capability names it. */
const ENERGY_KEY = 'derived:energy.kwh'

/** `energy` = the app's word for the energy the hub works out itself. */
export function parseSeries(raw: unknown, language: string, energy: string): readonly Series[] | null {
  if (!Array.isArray(raw)) return null
  return raw.flatMap((entry: unknown): readonly Series[] => {
    if (!isRecord(entry) || typeof entry.key !== 'string' || !isKind(entry.kind)) return []
    const { key, kind } = entry
    const scope = textOf(entry.scope) ?? ''
    const source = sourceOf(key)
    const known = source === null ? null : fieldName(source.cap, source.field, language)
    // The app's word for a field it knows, else the hub's name for the series.
    const name = key === ENERGY_KEY ? energy : known === null || known === source?.field ? (textOf(entry.displayName) ?? key) : known
    return [{ id: `${key}|${scope}`, key, scope, kind, unit: textOf(entry.unit), name: scope === '' ? name : `${name} · ${scope}`, source, held: entry.source === 'cap', withheld: entry.wordsWithheld === true, since: numberOf(entry.firstTs) }]
  })
}

function pointsOf(raw: unknown): readonly HistoryPoint[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((p: unknown): readonly HistoryPoint[] => {
    if (!isRecord(p) || typeof p.t !== 'number') return []
    const states = isRecord(p.states) ? Object.fromEntries(Object.entries(p.states).flatMap(([name, ms]) => (typeof ms === 'number' ? [[name, ms] as const] : []))) : null
    return [{ t: p.t, mean: numberOf(p.twMean) ?? numberOf(p.mean) ?? numberOf(p.last), last: numberOf(p.last), delta: numberOf(p.delta), state: textOf(p.state), states }]
  })
}

/** One scope of an answer; a scope the hub does not name has no points, and that is an answer. */
export function parseHistory(raw: unknown, scope: string): HistoryAnswer | null {
  if (!isRecord(raw) || !isResolution(raw.resolution) || !Array.isArray(raw.series)) return null
  const series = raw.series.find((s: unknown) => isRecord(s) && (textOf(s.scope) ?? '') === scope)
  const cut = raw.truncated === true
  if (!isRecord(series)) return { resolution: raw.resolution, before: null, points: [], cut }
  const before = isRecord(series.before) ? { value: numberOf(series.before.value), state: textOf(series.before.state) } : null
  return { resolution: raw.resolution, before, points: pointsOf(series.points), cut }
}

const MAIN_FIELDS: readonly string[] = ['currentTemp', 'temperature', 'temperatures.supply', 'power', 'power.electricalW', 'humidity', 'currentHumidity', 'value']
/** True of any device, not what this one is about. */
const SIDE_CAPS: readonly string[] = ['battery', 'network-link', 'workload']
const SIDE_FIELDS: readonly string[] = ['batteryLevel', 'voltage', 'current', 'apparentPower', 'powerFactor']
const KIND_ORDER = { gauge: 0, counter: 1, boolean: 2, enum: 2 } as const satisfies Record<SeriesKind, number>

function mainRank(series: Series): number {
  if (SIDE_CAPS.includes(series.source?.cap ?? '')) return MAIN_FIELDS.length + 1
  const at = MAIN_FIELDS.indexOf(series.source?.field ?? '')
  if (at >= 0) return at
  return SIDE_FIELDS.includes(series.source?.field ?? '') ? MAIN_FIELDS.length + 1 : MAIN_FIELDS.length
}

/** The measurement a device is about first, the other lines, what is counted, then the states. */
export function inOrder(series: readonly Series[]): readonly Series[] {
  return [...series].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || mainRank(a) - mainRank(b))
}

/** The one line a device's own page draws; `null` = it records none worth it. */
export function mainSeries(series: readonly Series[]): Series | null {
  const [first] = inOrder(series)
  return first === undefined || first.kind !== 'gauge' || mainRank(first) > MAIN_FIELDS.length ? null : first
}
