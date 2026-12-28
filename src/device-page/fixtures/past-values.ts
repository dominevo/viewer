// i18n-ok-file: invented hub answers for the specs and the screenshots of a device's charts; never shown to an operator
/** `deviceHistory.listSeries` and `query` as a hub answers them. */
type Raw = Readonly<Record<string, unknown>>

const HOUR = 3_600_000

export function rawSeries(key: string, kind: string, more: Raw = {}): Raw {
  return { key, scope: '', kind, unit: null, displayName: key, source: 'cap', values: null, firstTs: 0, lastTs: 0, ...more }
}

export function rawPoint(t: number, more: Raw = {}): Raw {
  return { t, samples: 1, mean: null, twMean: null, min: 0, max: 0, last: null, delta: null, state: null, states: null, ...more }
}

export function rawAnswer(resolution: string, points: readonly Raw[], before: Raw | null = null, scope = ''): Raw {
  return { resolution, series: [{ scope, before, points, derivedFrom: null }], truncated: false }
}

export function sampleSeries(now: number): readonly Raw[] {
  const span = { firstTs: now - 60 * 24 * HOUR, lastTs: now }
  return [
    rawSeries('cap:switch.on', 'boolean', { displayName: 'On', ...span }),
    rawSeries('cap:climate-control.mode', 'enum', { displayName: 'Mode', values: ['off', 'heat', 'auto'], ...span }),
    rawSeries('cap:humidity-sensor.humidity', 'gauge', { displayName: 'Humidity', unit: '%', ...span }),
    rawSeries('cap:climate-control.currentTemp', 'gauge', { displayName: 'Temperature', unit: '°C', ...span }),
    rawSeries('derived:energy.kwh', 'counter', { displayName: 'kWh used', unit: 'kWh', source: 'derived', ...span }),
  ]
}

/** The middle of a line and how far it goes, for the readings that are not a room's temperature. */
const LINES: Readonly<Record<string, readonly [number, number]>> = {
  'cap:power-meter.power': [410, 60],
  'cap:brightness.level': [64, 20],
  'cap:cover.position': [55, 30],
  'cap:water-heater.currentTemp': [50, 4],
  'cap:humidifier.currentHumidity': [48, 4],
}

const wave = (t: number, hours: number): number => Math.sin((t / (hours * HOUR)) * 2 * Math.PI)

const HALF_HOUR = HOUR / 2
const hourOf = (t: number): number => new Date(t).getHours() + new Date(t).getMinutes() / 60
/** The sun from seven to seven, a battery that takes at noon and gives in the evening. */
const SUN = (h: number): number => Math.max(0, 3600 * Math.sin((Math.PI * (h - 7)) / 12))
const STORED = (h: number): number => (h >= 10 && h < 15 ? 1000 : h >= 18 && h < 23 ? -700 : 0)
const HOUSE = (h: number): number => 420 + (h >= 18 && h < 22 ? 600 : 0)
const PUMP = (h: number): number => (h < 8 || h >= 16 ? 540 : 0)
const FED = (h: number): number => HOUSE(h) + PUMP(h) + STORED(h) - SUN(h)
const ENERGY_LINES: Readonly<Record<string, (h: number) => number>> = {
  'solar.powerW': SUN,
  'grid.powerW': FED,
  'house.powerW': HOUSE,
  'heatPump.powerW': PUMP,
  'storage.powerW': STORED,
  'storage.stateOfChargePct': (h) => (h < 10 ? 30 : h < 15 ? 30 + (h - 10) * 12 : h < 18 ? 90 : h < 23 ? 90 - (h - 18) * 10 : 40),
}
const KWH_LINES: Readonly<Record<string, (h: number) => number>> = {
  'solar.energyKwh': SUN,
  'grid.importKwh': (h) => Math.max(0, FED(h)),
  'grid.exportKwh': (h) => Math.max(0, -FED(h)),
  'heatPump.energyKwh': PUMP,
  'storage.chargedKwh': (h) => Math.max(0, STORED(h)),
  'storage.dischargedKwh': (h) => Math.max(0, -STORED(h)),
}

/** `undefined` = no value of an energy system. */
function energyHistory(field: string, from: number, to: number): Raw | undefined {
  const [power, energy] = [ENERGY_LINES[field], KWH_LINES[field]]
  const times = Array.from({ length: Math.ceil((to - from) / HALF_HOUR) }, (_, i) => from + i * HALF_HOUR)
  if (power !== undefined) return rawAnswer('raw', times.map((t) => rawPoint(t, { last: Math.round(power(hourOf(t))) })))
  return energy === undefined ? undefined : rawAnswer('raw', times.map((t) => rawPoint(t, { last: 0, delta: energy(hourOf(t)) / 2000 })))
}

/** Two warm stretches a day, the same at every width. */
export function sampleHistory(key: string, from: number, to: number): Raw {
  const energy = energyHistory(key.replace('cap:energy-system.', ''), from, to)
  if (energy !== undefined) return energy
  const step = Math.max(HOUR, (to - from) / 40)
  const times = Array.from({ length: Math.floor((to - from) / step) }, (_, i) => from + (i + 0.5) * step)
  const on = (t: number): boolean => wave(t, 12) > 0.3
  switch (key) {
    case 'cap:switch.on':
      return rawAnswer('raw', times.map((t) => rawPoint(t, { last: on(t) ? 1 : 0 })), { t: from - 1, value: 0, state: null })
    case 'cap:climate-control.mode':
      return rawAnswer('raw', times.map((t) => rawPoint(t, { last: 0, state: on(t) ? 'heat' : wave(t, 24) > 0.5 ? 'auto' : 'off' })), { t: from - 1, value: 0, state: 'off' })
    case 'derived:energy.kwh':
      return rawAnswer('1h', times.map((t) => rawPoint(t, { delta: on(t) ? 0.9 + 0.2 * wave(t, 5) : 0.05 })))
    case 'cap:humidity-sensor.humidity':
      return rawAnswer('raw', times.map((t) => rawPoint(t, { last: 48 + 4 * wave(t, 30) })), { t: from - 1, value: 48, state: null })
    default: {
      const line = LINES[key]
      if (line !== undefined) return rawAnswer('raw', times.map((t) => rawPoint(t, { last: Math.round(line[0] + line[1] * wave(t, 12)) })), { t: from - 1, value: line[0], state: null })
      return rawAnswer('raw', times.map((t) => rawPoint(t, { last: 19.5 + 1.5 * wave(t, 12) + wave(t, 40) })), { t: from - 1, value: 19, state: null })
    }
  }
}
