/**
 * energy-figures — the figures of an energy system that the hub does not send but its web card works out (planning#1422).
 *
 * The hub has these rules (`energyBalance`, `counterDayTotal`, `heatPumpInstantCop`, …), but the types this app may import do
 * not carry them: they are said again here, and a spec holds each to the hub's own. A missing input is `null`, never zero.
 */
import type { EnergyReading, LinkedPump } from './kind-schemas.js'

const DAY_MS = 86_400_000

interface CounterSeries {
  readonly points: readonly { readonly delta: number | null }[]
  readonly before: { readonly t: number; readonly value: number | null } | null
}

/** What a counter grew by since `from`: zero only when it was read shortly before, or is proven to stand (`stillSince`), and has not moved. */
export function counterDayTotal(series: CounterSeries | null, from: number, stillSince: number | null = null): number | null {
  if (series === null) return null
  const grown = series.points.flatMap(({ delta }) => (delta === null ? [] : [delta]))
  if (grown.length > 0) return grown.reduce((sum, delta) => sum + delta, 0)
  const { before } = series
  if (before === null || before.value === null) return null
  return from - before.t <= DAY_MS || (stillSince !== null && stillSince < from) ? 0 : null
}

/** Heat given for each unit of power drawn. */
export const copOf = (thermal: number | null, electrical: number | null): number | null => (thermal === null || electrical === null || electrical <= 0 ? null : thermal / electrical)

const share = (part: number, whole: number): number => Math.max(0, Math.min(100, (part / whole) * 100))
/** Without the residue of the sums (11.299999). */
const settled = (kwh: number | null): number | null => (kwh === null ? null : Math.round(kwh * 1000) / 1000)

export interface EnergySources {
  readonly solar: number
  readonly battery: number
  readonly grid: number
}

export interface EnergyFigures {
  /** Everything used today, the heat pump included, kWh. */
  readonly consumed: number | null
  /** Without the heat pump. */
  readonly household: number | null
  readonly selfSufficiency: number | null
  readonly sources: EnergySources | null
  /** How long the battery lasts at what is drawn now, hours. */
  readonly autonomy: number | null
  /** The heat pump's part of what is drawn now. */
  readonly pumpShare: number | null
}

/** What came in less what went out; a battery that says only one of its two totals leaves it unknown. */
function balance({ solar, grid, storage }: EnergyReading): number | null {
  const [produced, imported, exported] = [solar?.todayKwh ?? null, grid?.importTodayKwh ?? null, grid?.exportTodayKwh ?? null]
  if (produced === null || imported === null || exported === null) return null
  if (storage === null) return produced + imported - exported
  const { chargedTodayKwh, dischargedTodayKwh } = storage
  return chargedTodayKwh === null || dischargedTodayKwh === null ? null : produced + imported - exported + dischargedTodayKwh - chargedTodayKwh
}

/** The house does not include the heat pump: with one, both are needed. */
function withPump(house: number | null, pump: number | null, hasPump: boolean): number | null {
  if (!hasPump) return house
  return house === null || pump === null ? null : house + pump
}

function sourcesOf({ solar, grid, storage }: EnergyReading, consumed: number | null): EnergySources | null {
  const [produced, imported, exported] = [solar?.todayKwh ?? null, grid?.importTodayKwh ?? null, grid?.exportTodayKwh ?? null]
  if (consumed === null || consumed <= 0 || produced === null || imported === null || exported === null) return null
  return { solar: share(Math.max(0, produced - exported - (storage?.chargedTodayKwh ?? 0)), consumed), battery: share(storage?.dischargedTodayKwh ?? 0, consumed), grid: share(imported, consumed) }
}

export function energyFigures(status: EnergyReading): EnergyFigures {
  const { house, heatPump, grid, storage } = status
  const pumpToday = heatPump?.todayKwh ?? null
  const balanced = balance(status)
  const consumed = withPump(house?.todayKwh ?? null, pumpToday, heatPump !== null) ?? balanced
  const imported = grid?.importTodayKwh ?? null
  const rest = heatPump === null ? balanced : balanced === null || pumpToday === null ? null : Math.max(0, balanced - pumpToday)
  // With no house of its own, the heat pump is all that is drawn.
  const drawnW = heatPump !== null && heatPump.powerW !== null && house === null ? heatPump.powerW : withPump(house?.powerW ?? null, heatPump?.powerW ?? null, heatPump !== null)
  const draws = drawnW !== null && drawnW > 0 ? drawnW : null
  const stored = storage?.storedKwh ?? null
  const pumpW = heatPump?.powerW ?? null
  return {
    consumed: settled(consumed),
    household: settled(house?.todayKwh ?? rest),
    selfSufficiency: consumed === null || imported === null || consumed <= 0 ? null : share(consumed - imported, consumed),
    sources: sourcesOf(status, balanced),
    autonomy: stored === null || draws === null ? null : stored / (draws / 1000),
    pumpShare: pumpW === null || draws === null ? null : share(pumpW, draws),
  }
}

/** The system with the linked heat pump in the place of its own. */
export function withLinkedPump(status: EnergyReading, pump: LinkedPump): EnergyReading {
  return pump.deviceId === null ? status : { ...status, heatPump: { powerW: pump.status?.power.electricalW ?? null, todayKwh: pump.electricalKwh } }
}
