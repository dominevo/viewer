/** An energy system on its page (planning#1422): what flows now, and what the day added up to. It takes no command. */
import { STILL_W } from './energy-day.js'
import { copOf, energyFigures, withLinkedPump } from './energy-figures.js'
import { DEVICE_ROW, HEAT_PUMP } from './kind-reads.js'
import { DeviceRowSchema, EnergySchema, LinkedPumpSchema, type EnergyReading, type LinkedPump } from './kind-schemas.js'
import type { StatusAnswer } from './kind-status.js'
import { DASH, kindRow, percent, type KindContext, type KindGroup, type KindPart, type KindRow } from './kind-view.js'

const DECIMALS = 2

type Figure = (value: number | null, unit: string) => string | null

/** As precise as the operator chose for this device; else at most two decimals, and a trace is never written as zero. */
function figureIn(language: string, precision: number | undefined): Figure {
  const format = new Intl.NumberFormat(language, precision === undefined ? { maximumFractionDigits: DECIMALS } : { minimumFractionDigits: precision, maximumFractionDigits: precision })
  const least = 10 ** -DECIMALS
  return (value, unit) => {
    if (value === null) return null
    const trace = precision === undefined && value !== 0 && Math.abs(value) < least / 2
    return [trace ? `<${format.format(least)}` : format.format(value), unit].filter((part) => part !== '').join(' ')
  }
}

const joined = (parts: readonly (string | null)[]): string => parts.filter((part) => part !== null).join(' · ')

type Statuses = Pick<StatusAnswer, 'status'>

function precisionIn(status: StatusAnswer['status']): number | undefined {
  const device = DeviceRowSchema.safeParse(status[DEVICE_ROW])
  return device.success ? device.data.display?.precision : undefined
}

/** The heat pump the operator linked the system to; `null` = none, or that is not known. */
export function linkedPumpOf({ status }: Statuses): LinkedPump | null {
  const read = LinkedPumpSchema.safeParse(status[HEAT_PUMP])
  return read.success && read.data.deviceId !== null ? read.data : null
}

/** The groups that belong to a day: those of a past one take their place. */
const DAY_GROUPS: readonly string[] = ['today', 'sources', 'heatPump', 'storage']
export const isOfTheDay = ({ key }: KindGroup): boolean => DAY_GROUPS.includes(key)

/** The words of today that a past day says without "today". */
const PAST_WORDS: Readonly<Record<string, string>> = { today: 'totals', sources: 'sourcesDay', copToday: 'copDay', charged: 'chargedDay', discharged: 'dischargedDay' }

/** What a past day added up to, in the groups of today; what only holds now is left out. */
export function pastDayGroups(reading: EnergyReading, pump: LinkedPump | null, { status }: Statuses, { word, language }: Pick<KindContext, 'word' | 'language'>): readonly KindGroup[] {
  const figure = figureIn(language, precisionIn(status))
  const say = (key: string): string => word(`v2.devicePage.energy.${PAST_WORDS[key] ?? key}`)
  const groups = [todayGroup(reading, figure, say), sourcesGroup(reading, say), pumpGroup(reading, pump, figure, say, true), storageGroup(reading, figure, say)]
  return groups.filter((group) => group.rows.length > 0)
}

export function energyView(raw: unknown, { status }: StatusAnswer, { word, language }: KindContext): KindPart | undefined {
  const parsed = EnergySchema.safeParse(raw)
  if (!parsed.success) return undefined
  const pump = linkedPumpOf({ status })
  const system = pump === null ? parsed.data : withLinkedPump(parsed.data, pump)
  const figure = figureIn(language, precisionIn(status))
  const say = (key: string): string => word(`v2.devicePage.energy.${key}`)
  const producing = flows(system.solar?.powerW ?? null)
  const unknown = system.solar !== null && system.solar.powerW === null
  const groups = [nowGroup(system, figure, say), todayGroup(system, figure, say), sourcesGroup(system, say), pumpGroup(system, pump, figure, say), storageGroup(system, figure, say)]
  return {
    headline: unknown ? DASH : say(producing ? 'producing' : 'notProducing'),
    subline: sublineOf(system, figure, say),
    look: producing ? { state: 'on', tone: 'primary' } : { state: unknown ? 'unknown' : 'idle', tone: 'muted' },
    groups: groups.filter((group) => group.rows.length > 0),
  }
}

type Say = (key: string) => string
const flows = (watts: number | null): boolean => watts !== null && Math.abs(watts) >= STILL_W
const kw = (watts: number | null, figure: Figure): string | null => figure(watts === null ? null : Math.abs(watts) / 1000, 'kW')

function sublineOf({ solar, storage, grid }: EnergyReading, figure: Figure, say: Say): string {
  if (flows(solar?.powerW ?? null)) return kw(solar?.powerW ?? null, figure) ?? ''
  if ((storage?.powerW ?? 0) <= -STILL_W) return say('fromBattery')
  return (grid?.powerW ?? 0) >= STILL_W ? say('fromGrid') : ''
}

/** A branch the system does not have is left out; one it has and does not report is a dash. */
function nowGroup({ solar, grid, storage, house, heatPump }: EnergyReading, figure: Figure, say: Say): KindGroup {
  const gridW = grid?.powerW ?? null
  const storageW = storage?.powerW ?? null
  const way = !flows(gridW) ? null : say((gridW ?? 0) > 0 ? 'import' : 'export')
  const doing = storageW === null ? null : say(!flows(storageW) ? 'batteryIdle' : storageW > 0 ? 'charging' : 'discharging')
  const charge = percent(storage?.stateOfChargePct ?? null)
  const rows: readonly (KindRow | null)[] = [
    solar === null ? null : kindRow('solar', say('solar'), kw(solar.powerW, figure)),
    grid === null ? null : kindRow('grid', say('grid'), gridW === null ? null : joined([way, kw(gridW, figure)])),
    storage === null ? null : kindRow('storage', say('battery'), storageW === null && charge === null ? null : joined([doing, kw(storageW, figure) ?? DASH, charge])),
    house === null ? null : kindRow('house', say('house'), kw(house.powerW, figure)),
    heatPump === null ? null : kindRow('heatPump', say('heatPump'), kw(heatPump.powerW, figure)),
  ]
  return { key: 'now', title: say('now'), rows: rows.filter((r) => r !== null) }
}

function todayGroup(system: EnergyReading, figure: Figure, say: Say): KindGroup {
  const { solar, grid, house, heatPump } = system
  const { consumed, household, selfSufficiency } = energyFigures(system)
  const uses = solar !== null || grid !== null || house !== null || heatPump !== null
  const rows: readonly (KindRow | null)[] = [
    solar === null ? null : kindRow('produced', say('produced'), figure(solar.todayKwh, 'kWh')),
    uses ? kindRow('consumed', say('consumed'), figure(consumed, 'kWh')) : null,
    // With no heat pump it is what was used, said twice.
    heatPump === null ? null : kindRow('household', say('household'), figure(household, 'kWh')),
    grid === null ? null : kindRow('imported', say('imported'), figure(grid.importTodayKwh, 'kWh')),
    grid === null ? null : kindRow('exported', say('exported'), figure(grid.exportTodayKwh, 'kWh')),
    grid === null ? null : kindRow('selfSufficiency', say('selfSufficiency'), percent(selfSufficiency)),
  ]
  return { key: 'today', title: say('today'), rows: rows.filter((r) => r !== null) }
}

function sourcesGroup(system: EnergyReading, say: Say): KindGroup {
  const { sources } = energyFigures(system)
  const rows = sources === null ? [] : [kindRow('fromSolar', say('solar'), percent(sources.solar)), ...(system.storage === null ? [] : [kindRow('fromBattery', say('battery'), percent(sources.battery))]), kindRow('fromGrid', say('grid'), percent(sources.grid))]
  return { key: 'sources', title: say('sources'), rows }
}

function pumpGroup(system: EnergyReading, pump: LinkedPump | null, figure: Figure, say: Say, past = false): KindGroup {
  if (system.heatPump === null) return { key: 'heatPump', title: say('heatPump'), rows: [] }
  const { pumpShare } = energyFigures(system)
  const power = pump?.status?.power
  return {
    key: 'heatPump',
    title: say('heatPump'),
    rows: [
      kindRow('pumpToday', say(past ? 'used' : 'today'), figure(system.heatPump.todayKwh, 'kWh')),
      ...(past ? [] : [kindRow('pumpShare', say('pumpShare'), percent(pumpShare))]),
      // Only a heat pump that is a device of its own says the heat it gives.
      ...(pump === null ? [] : [kindRow('copToday', say('copToday'), figure(copOf(pump.thermalKwh, pump.electricalKwh), ''))]),
      ...(pump === null || past ? [] : [kindRow('copNow', say('copNow'), figure(copOf(power?.thermalW ?? null, power?.electricalW ?? null), ''))]),
    ],
  }
}

function storageGroup(system: EnergyReading, figure: Figure, say: Say): KindGroup {
  const { storage } = system
  const { autonomy } = energyFigures(system)
  const rows: readonly KindRow[] =
    storage === null
      ? []
      : [
          kindRow('charged', say('charged'), figure(storage.chargedTodayKwh, 'kWh')),
          kindRow('discharged', say('discharged'), figure(storage.dischargedTodayKwh, 'kWh')),
          // Few systems report these two.
          ...(autonomy === null ? [] : [kindRow('autonomy', say('autonomy'), `≈ ${figure(autonomy, 'h') ?? DASH}`)]),
          ...(storage.healthPct === null ? [] : [kindRow('health', say('health'), percent(storage.healthPct))]),
        ]
  return { key: 'storage', title: say('battery'), rows }
}
