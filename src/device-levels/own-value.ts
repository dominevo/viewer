/**
 * The state line of a row whose person chose its value (planning#1543): the device's state and that ONE reading; the
 * design's other readings leave the line. The hub fills `tile.value` on its own for many devices, so a value there says
 * nothing about a choice: this runs only for a choice of the person's own that the device offers now
 * (`LevelRowData.ownValue`). Without one the row is the hub's design, unchanged.
 */
import type { StateSpec } from './row-spec.js'

/** The binds of a Row design that carry each reading a value key may name (`measurement:<quantity>`). */
const QUANTITY_BINDS: Readonly<Record<string, readonly string[]>> = {
  temperature: ['temperature', 'climateTemp', 'stationTemp', 'waterHeaterTemp', 'workloadTemp'],
  humidity: ['humidity', 'climateHumidity', 'stationHumidity', 'humidifierHumidity'],
  power: ['power'],
  illuminance: ['illuminance'],
}

/** The same for the level a control sets (`control:<action>`). */
const CONTROL_BINDS: Readonly<Record<string, readonly string[]>> = {
  setLevel: ['tile.secondary.level.value'],
  setSpeed: ['tile.secondary.speed.value'],
  setPosition: ['tile.secondary.position.value'],
  setSetpoint: ['tile.secondary.setpoint.value'],
}

/** The same for a value named by its label (`side:<label key>`). */
const SIDE_BINDS: Readonly<Record<string, readonly string[]>> = {
  'vocab:hero.core.powerMeter.tiles.right.label': ['power'],
  'vocab:hero.core.powerMeter.tiles.left.label.else': ['energy'],
  'vocab:hero.climate.temperature': QUANTITY_BINDS['temperature'] ?? [],
  'vocab:hero.climate.humidity': QUANTITY_BINDS['humidity'] ?? [],
  'vocab:hero.actuators.brightness.tiles.left.label.else': ['tile.secondary.level.value'],
}

/** The binds a value key names, `[]` for a value no design carries. */
export function bindsOfValue(key: string): readonly string[] {
  const at = key.indexOf(':')
  const rest = key.slice(at + 1)
  const table = { measurement: QUANTITY_BINDS, control: CONTROL_BINDS, side: SIDE_BINDS }[key.slice(0, at)]
  return table?.[rest] ?? []
}

/** The design's own part for a chosen value: it has the unit and the precision the row always drew it with. */
export function partOfValue(key: string, state: readonly StateSpec[]): StateSpec | undefined {
  const binds = bindsOfValue(key)
  return state.find((part) => binds.includes(part.bind))
}

const SEPARATOR = ' · '
const UNREAD = '\u2014'

/** A value the device has not reported (`\u2014`, `\u2014 °C`). */
export const isUnread = (text: string): boolean => text.startsWith(UNREAD)

/**
 * The state already says the value: the same words, or the same number with its unit cut short (`21.5°` beside
 * `21.5 °C`). A number with another unit is another reading.
 */
export function saysValue(state: string, value: string): boolean {
  const bare = (text: string): string => text.replace(/\s/g, '')
  const wanted = bare(value)
  return state.split(SEPARATOR).some((said) => {
    const have = bare(said)
    return have === wanted || (/\d°?$/.test(have) && wanted.startsWith(have) && /^\p{L}+$/u.test(wanted.slice(have.length)))
  })
}
