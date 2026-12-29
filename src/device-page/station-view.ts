/** The readings of a weather station in the groups of its web card (planning#1422), in the units of the person. */
import type { UnitPreference } from '../account/use-unit-preference.js'
import { withUnit } from './adjust-model.js'
import { get, isNumber, type Reading } from './page-parts.js'
import { STATION_READINGS } from './station-readings.generated.js'

export interface StationReading {
  readonly label: { readonly key: string; readonly en: string }
  /** The choice of the person that decides the unit. */
  readonly by: 'temperature' | 'system'
  readonly decimals: number
  readonly metric: Reading
  readonly imperial: Reading
}
export type StationField = keyof typeof STATION_READINGS

export const STATION_CAP = 'weather-station'
/** The large words of the page. */
export const STATION_LEAD: StationField = 'temperature'

export type StationGroup = 'climate' | 'wind' | 'rain' | 'sun' | 'pressure'
interface GroupFields {
  readonly key: StationGroup
  /** On the web card: a gap in a group that has something is a dash. */
  readonly always: readonly StationField[]
  /** Not on the web card: drawn only when the station reports it. */
  readonly more: readonly StationField[]
}
export const STATION_GROUPS: readonly GroupFields[] = [
  { key: 'climate', always: ['humidity', 'dewPoint'], more: ['feelsLike', 'windChill', 'heatIndex', 'vpd', 'blackGlobe', 'wbgt'] },
  { key: 'wind', always: ['windSpeed', 'windGust', 'windBearing'], more: ['windGustMax', 'windBearingAvg'] },
  { key: 'rain', always: ['rainRate', 'rainDaily', 'rainEvent'], more: ['rainHourly', 'rain24h', 'rainWeekly', 'rainMonthly', 'rainYearly', 'rainTotal'] },
  { key: 'sun', always: ['solarRadiation', 'uv'], more: ['illuminance'] },
  { key: 'pressure', always: ['pressure'], more: [] },
]

const BEARINGS: ReadonlySet<StationField> = new Set<StationField>(['windBearing', 'windBearingAvg'])
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
const compassOf = (bearing: number): string => COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % COMPASS.length] ?? COMPASS[0]

/** `null` = the station does not report it. */
export function stationValue(status: unknown, field: StationField, units: UnitPreference, language: string): string | null {
  const value = get(status, field)
  if (!isNumber(value)) return null
  if (BEARINGS.has(field)) return compassOf(value)
  const { by, decimals, metric, imperial }: StationReading = STATION_READINGS[field]
  const { unit, scale, offset } = (by === 'temperature' ? units.temperature === 'fahrenheit' : units.system === 'imperial') ? imperial : metric
  return withUnit(new Intl.NumberFormat(language, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value * scale + offset), unit)
}
