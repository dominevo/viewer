/**
 * energy-day — a day of an energy system from what the hub recorded (planning#1422): the totals of a past day, and where the
 * energy came from and went to. Pure. A day nothing recorded is `null`, never zero.
 *
 * The rules are the hub's (`stillCounters`, `lastReadingOf`, …), said again for the reason given in `energy-figures.ts`; a
 * spec holds them to the hub's own.
 */
import type { CapOutput } from '../data/cap-types.js'
import { counterDayTotal } from './energy-figures.js'
import type { HistoryAnswer, HistoryPoint } from './history/charts/series.js'
import type { TimeWindow } from './history/charts/chart-window.js'
import { EnergyNowSchema, type EnergyNow, type EnergyReading, type LinkedPump } from './kind-schemas.js'

export type DayResult = CapOutput<'deviceHistory', 'query'>

/** Each meter of the system: the power it reports, and what it has counted since it was fitted. */
export const DAY_PARTS = [
  { power: 'solar.powerW', counters: ['solar.energyKwh'] },
  { power: 'grid.powerW', counters: ['grid.importKwh', 'grid.exportKwh'] },
  { power: 'heatPump.powerW', counters: ['heatPump.energyKwh'] },
  { power: 'storage.powerW', counters: ['storage.chargedKwh', 'storage.dischargedKwh'] },
] as const
export type DayCounter = (typeof DAY_PARTS)[number]['counters'][number]
export type DayPower = (typeof DAY_PARTS)[number]['power']
/** By the field it records; absent = the system records no such value. */
export type DayResults = Readonly<Partial<Record<DayCounter | DayPower, DayResult>>>

const HOUR_MS = 3_600_000
/** A status read earlier than this before the end of the day says nothing about it. */
const READ_BEFORE_END_MS = 600_000
/** Counters are decimals that went through a store and a wire. */
const SAME_KWH = 1e-6

interface Reading {
  readonly value: number
  readonly t: number
}

function lastReading(result: DayResult | undefined): Reading | null {
  const series = result?.series[0]
  const row = [...(series?.points ?? [])].reverse().find((point) => point.last !== null)
  if (row !== undefined && row.last !== null) return { value: row.last, t: row.t }
  const before = series?.before ?? null
  return before === null || before.value === null ? null : { value: before.value, t: before.t }
}

const lastMove = (result: DayResult | undefined): number | null => [...(result?.series[0]?.points ?? [])].reverse().find((point) => point.delta !== null)?.t ?? null

function readingNow(now: EnergyNow, field: DayCounter | DayPower): number | null {
  const { solar, grid, heatPump, storage } = now
  switch (field) {
    case 'solar.powerW':
      return solar?.powerW ?? null
    case 'solar.energyKwh':
      return solar?.energyKwh ?? null
    case 'grid.powerW':
      return grid?.powerW ?? null
    case 'grid.importKwh':
      return grid?.importKwh ?? null
    case 'grid.exportKwh':
      return grid?.exportKwh ?? null
    case 'heatPump.powerW':
      return heatPump?.powerW ?? null
    case 'heatPump.energyKwh':
      return heatPump?.energyKwh ?? null
    case 'storage.powerW':
      return storage?.powerW ?? null
    case 'storage.chargedKwh':
      return storage?.chargedKwh ?? null
    case 'storage.dischargedKwh':
      return storage?.dischargedKwh ?? null
  }
}

/**
 * Since when a counter stands where it stands now; `null` = that is not proven. The history writes a counter only when it
 * moves, so one that rested for days looks like one that died: it rested when it says the same value now, and its meter was
 * heard in the last hour of the day.
 */
function stillSince(results: DayResults, now: EnergyNow | null, counter: DayCounter, until: number): number | null {
  const part = DAY_PARTS.find(({ counters }) => counters.some((own) => own === counter))
  const last = lastReading(results[counter])
  if (now === null || part === undefined || last === null) return null
  const power = lastReading(results[part.power])
  const said = readingNow(now, counter)
  if (power === null || readingNow(now, part.power) === null || said === null || Math.abs(said - last.value) >= SAME_KWH) return null
  const heard = [power.t, ...part.counters.map((own) => lastMove(results[own]))].some((t) => t !== null && t >= until - HOUR_MS)
  return heard ? last.t : null
}

/** `pump`: the linked heat pump, which stands in place of the system's own. `null` = no counter says anything of the day. */
export function dayReading(results: DayResults, status: unknown, pump: Pick<LinkedPump, 'electricalKwh'> | null, { from, to }: TimeWindow): EnergyReading | null {
  const parsed = EnergyNowSchema.safeParse(status)
  const now = parsed.success && parsed.data.lastFetchedAt >= to - READ_BEFORE_END_MS ? parsed.data : null
  const total = (counter: DayCounter): number | null => {
    const result = results[counter]
    // What is left of a cut answer is not the day.
    return result === undefined || result.truncated === true ? null : counterDayTotal(result.series[0] ?? null, from, stillSince(results, now, counter, to))
  }
  const has = (...counters: readonly DayCounter[]): boolean => counters.some((counter) => results[counter] !== undefined)
  const reading: EnergyReading = {
    solar: has('solar.energyKwh') ? { powerW: null, todayKwh: total('solar.energyKwh') } : null,
    grid: has('grid.importKwh', 'grid.exportKwh') ? { powerW: null, importTodayKwh: total('grid.importKwh'), exportTodayKwh: total('grid.exportKwh') } : null,
    // The web card works the house out from the others too.
    house: null,
    heatPump: pump !== null ? { powerW: null, todayKwh: pump.electricalKwh } : has('heatPump.energyKwh') ? { powerW: null, todayKwh: total('heatPump.energyKwh') } : null,
    storage: has('storage.chargedKwh', 'storage.dischargedKwh') ? { stateOfChargePct: null, storedKwh: null, powerW: null, chargedTodayKwh: total('storage.chargedKwh'), dischargedTodayKwh: total('storage.dischargedKwh'), healthPct: null } : null,
  }
  const { solar, grid, heatPump, storage } = reading
  const known = [solar?.todayKwh, grid?.importTodayKwh, grid?.exportTodayKwh, heatPump?.todayKwh, storage?.chargedTodayKwh, storage?.dischargedTodayKwh]
  return known.some((kwh) => typeof kwh === 'number') ? reading : null
}

/** Below this a branch is at rest, as on the web card. */
export const STILL_W = 50

export type FlowSide = 'grid' | 'storage'
export type Flow = 'fromGrid' | 'toGrid' | 'fromBattery' | 'toBattery'
/** By the sign of the power: the grid gives with a positive one, a battery takes with it. */
const FLOWS: Readonly<Record<FlowSide, { readonly over: Flow; readonly under: Flow }>> = {
  grid: { over: 'fromGrid', under: 'toGrid' },
  storage: { over: 'toBattery', under: 'fromBattery' },
}

function flowOf(watts: number | null, side: FlowSide): Flow | null {
  if (watts === null || Math.abs(watts) < STILL_W) return null
  return watts > 0 ? FLOWS[side].over : FLOWS[side].under
}

/** The powers of the day as states over it. A reading stands until the next one, so a coarser part does too. */
export function flowAnswer(answer: HistoryAnswer, side: FlowSide): HistoryAnswer {
  const said = (point: HistoryPoint): HistoryPoint => ({ ...point, state: flowOf(point.mean, side) })
  return { ...answer, resolution: 'raw', before: answer.before === null ? null : { value: null, state: flowOf(answer.before.value, side) }, points: answer.points.map(said) }
}
