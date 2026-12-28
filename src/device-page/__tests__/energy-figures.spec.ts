/** The figures the page works out itself are the hub's own: each is held here to the hub's function (planning#1422). */
import * as hub from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { copOf, counterDayTotal, energyFigures, withLinkedPump } from '../energy-figures.js'
import { energyStatus, linkedPump } from '../fixtures/status-answers.js'
import { EnergySchema, LinkedPumpSchema, type EnergyReading } from '../kind-schemas.js'

const full = EnergySchema.parse(energyStatus(0))
/** With each reading missing in turn, with each branch missing, and with none of it. */
const cases: readonly EnergyReading[] = [
  full,
  ...(['solar', 'grid', 'house', 'heatPump', 'storage'] as const).map((part) => ({ ...full, [part]: null })),
  { ...full, storage: null, heatPump: null },
  { ...full, house: null, storage: null },
  ...(['importTodayKwh', 'exportTodayKwh'] as const).map((field) => ({ ...full, house: null, grid: full.grid === null ? null : { ...full.grid, [field]: null } })),
  ...(['chargedTodayKwh', 'dischargedTodayKwh', 'storedKwh'] as const).map((field) => ({ ...full, house: null, storage: full.storage === null ? null : { ...full.storage, [field]: null } })),
  { ...full, house: null, heatPump: { powerW: null, todayKwh: null } },
  { ...full, house: { powerW: 0, todayKwh: 0 }, heatPump: null },
  { solar: null, grid: null, house: null, heatPump: null, storage: null },
]

const balanceInput = (s: EnergyReading): hub.EnergyBalanceInput => ({
  producedKwh: s.solar?.todayKwh ?? null,
  importedKwh: s.grid?.importTodayKwh ?? null,
  exportedKwh: s.grid?.exportTodayKwh ?? null,
  chargedKwh: s.storage?.chargedTodayKwh ?? null,
  dischargedKwh: s.storage?.dischargedTodayKwh ?? null,
  heatPumpKwh: s.heatPump?.todayKwh ?? null,
  hasStorage: s.storage !== null,
})
/** As the web card reads it: the totals the system reports, else the balance. */
function consumedByHub(s: EnergyReading): number | null {
  const house = s.house?.todayKwh ?? null
  const pump = s.heatPump?.todayKwh ?? null
  const reported = s.heatPump === null ? house : house === null || pump === null ? null : house + pump
  return reported ?? hub.balanceConsumptionKwh(balanceInput(s))
}

describe('the day of an energy system', () => {
  it.each(cases.map((s, i) => [i, s] as const))('case %i is what the hub works out', (_i, s) => {
    const own = energyFigures(s)
    const balance = hub.energyBalance(balanceInput(s), s.heatPump !== null)
    const consumed = consumedByHub(s)
    expect(own.consumed).toBe(hub.settleKwh(consumed))
    expect(own.household).toBe(hub.settleKwh(s.house?.todayKwh ?? null) ?? balance.householdKwh)
    expect(own.sources).toEqual(balance.sources === null ? null : { solar: balance.sources.solarPct, battery: balance.sources.batteryPct, grid: balance.sources.gridPct })
    const sufficiency = hub.selfSufficiencyPct(consumed, s.grid?.importTodayKwh ?? null)
    if (sufficiency === null) expect(own.selfSufficiency).toBeNull()
    else expect(own.selfSufficiency).toBeCloseTo(sufficiency, 6)
  })

  it('tells how long the battery lasts, and the share of the heat pump', () => {
    const own = energyFigures(full)
    expect(own.autonomy).toBeCloseTo(7.4 / 1.72, 6)
    expect(own.pumpShare).toBeCloseTo((940 / 1720) * 100, 6)
    // Half of what is drawn is not known: neither is told.
    const unknown = energyFigures({ ...full, house: { powerW: null, todayKwh: 1 } })
    expect([unknown.autonomy, unknown.pumpShare]).toEqual([null, null])
  })
})

describe('the linked heat pump', () => {
  const pump = LinkedPumpSchema.parse(linkedPump)
  it('takes the place of the system\'s own, also where it does not answer', () => {
    expect(withLinkedPump(full, pump).heatPump).toEqual({ powerW: 940, todayKwh: 3.4 })
    expect(withLinkedPump(full, { ...pump, status: null, electricalKwh: null }).heatPump).toEqual({ powerW: null, todayKwh: null })
    expect(withLinkedPump(full, { ...pump, deviceId: null })).toBe(full)
  })
  it.each([[3760, 940], [0, 940], [3760, 0], [null, 940], [3760, null]])('%s over %s is the hub\'s ratio', (thermal, electrical) => {
    expect(copOf(thermal, electrical)).toBe(hub.heatPumpInstantCop({ thermalW: thermal, electricalW: electrical, compressorPct: null }))
    expect(copOf(thermal, electrical)).toBe(hub.heatPumpPeriodCop(thermal, electrical))
  })
})

describe('a counter over a day', () => {
  const FROM = 1_800_000_000_000
  const point = (delta: number | null) => ({ t: FROM, samples: 1, delta, last: null, mean: null, min: 0, max: 0, twMean: null, state: null, states: null })
  const answer = (points: readonly (number | null)[], before: { readonly t: number; readonly value: number | null } | null) => ({ points: points.map(point), before: before === null ? null : { ...before, state: null } })
  it.each([
    ['grew', answer([1.5, null, 2], null), 3.5],
    ['was read an hour before and stood', answer([], { t: FROM - 3_600_000, value: 40 }), 0],
    ['was last read days before', answer([], { t: FROM - 3 * 86_400_000, value: 40 }), null],
    ['was never read', answer([], null), null],
    ['holds no value', answer([null], { t: FROM - 1, value: null }), null],
  ])('that %s', (_name, series, expected) => {
    expect(counterDayTotal(series, FROM)).toBe(expected)
    expect(counterDayTotal(series, FROM)).toBe(hub.counterDayTotal({ resolution: '5m', truncated: false, series: [{ scope: '', derivedFrom: null, ...series }] }, FROM))
  })
  it('is not known when there is no such counter', () => expect(counterDayTotal(null, FROM)).toBeNull())
})
