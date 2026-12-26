/**
 * Devices for the designer's specs and its dev screen (planning#1617): a weather station whose temperature and its own
 * minimum and maximum are three paths of ONE device, and a second thermometer. Invented data, never imported by the app.
 */
// i18n-ok-file: sample names for specs and the dev-only screen, never shown to an operator
import { DeviceType } from '@dominevo/types/client'
import type { DeviceSearchItem, DeviceSearchResult } from '@dominevo/types'

import type { EditableEnd } from '../create/RangeEndSheet.js'
import { formatsOf, type WidgetFamily, type WidgetPlace } from '../create-flow.js'
import { newDraft, unitsPatch, withSlot, withType, withVariant, type WidgetDraft } from '../widget-draft.js'

export const STATION_ID = 7
export const OUTDOOR_ID = 9

export const EMPTY_SEARCH: DeviceSearchResult = {
  items: [],
  suggested: [],
  missingIds: [],
  total: 0,
  compatibleTotal: 0,
  fleetTotal: 0,
  hiddenIncompatible: 0,
  facets: { areas: [], locations: [], integrations: [], types: [] },
  nextCursor: null,
}

const FACTS = { location: 'Garden', integrationId: 'station', integrationLabel: 'Weather', online: true, disabled: false, compatible: true } as const

/** The hub gives no `unit` for these: only the quantity says what they measure. */
export const STATION: DeviceSearchItem = {
  id: STATION_ID,
  name: 'Weather station',
  type: DeviceType.WeatherStation,
  ...FACTS,
  values: [
    { cap: 'weather-station', path: 'temperature', label: 'Temperature', reading: '12.5 °C', unit: null, quantity: 'temperature' },
    { cap: 'weather-station', path: 'temperatureMin', label: 'Lowest temperature', reading: '5 °C', unit: null, quantity: 'temperature' },
    { cap: 'weather-station', path: 'temperatureMax', label: 'Highest temperature', reading: '20 °C', unit: null, quantity: 'temperature' },
    { cap: 'weather-station', path: 'humidity', label: 'Humidity', reading: '61 %', unit: null, quantity: 'humidity' },
    { cap: 'weather-station', path: 'pressure', label: 'Pressure', reading: '1018 hPa', unit: null, quantity: 'pressure' },
    { cap: 'weather-station', path: 'uvIndex', label: 'UV index', reading: '3', unit: null },
  ],
}

export const OUTDOOR: DeviceSearchItem = {
  id: OUTDOOR_ID,
  name: 'Balcony thermometer',
  type: DeviceType.Sensor,
  ...FACTS,
  values: [{ cap: 'numeric-sensor', path: 'value', label: 'Value', reading: '20 °C', unit: null, quantity: 'temperature' }],
}

export function deviceEnd(deviceId: number, cap: string, path: string): EditableEnd {
  return { kind: 'device', binding: { key: 'main', deviceId, cap, path } }
}

/** The station's temperature with today's minimum and maximum as its ends. */
export function todayGauge(): WidgetDraft {
  return { ...stationGauge(), rangeMin: { kind: 'today', of: 'min' }, rangeMax: { kind: 'today', of: 'max' } }
}

/** The draft as a widget saved before planning#1653: every format of its place, the unit on the value alone. */
export function everyFormat(draft: WidgetDraft, place: WidgetPlace = draft.place): WidgetDraft {
  return { ...draft, place, families: formatsOf(place), showUnit: true }
}

/** Four values as a list, or as a grid, with a title, in every format of the watch. */
export function titledList(count = 4): WidgetDraft {
  const value = (deviceId: number, cap: string, path: string, label: string): WidgetDraft['bindings'][number] => ({ key: 'main', deviceId, cap, path, label })
  return {
    ...everyFormat(newDraft('w1', 'watch', 'list')),
    name: 'Garden',
    title: 'Garden and balcony',
    bindings: [
      value(STATION_ID, 'weather-station', 'temperature', 'Garden'),
      value(OUTDOOR_ID, 'numeric-sensor', 'value', 'Balcony'),
      value(STATION_ID, 'weather-station', 'humidity', 'Humidity'),
      value(STATION_ID, 'weather-station', 'pressure', 'Pressure'),
    ].slice(0, count),
  }
}

/** A gauge over the station's temperature whose ends are the station's own minimum and maximum, in every format of the watch. */
export function stationGauge(): WidgetDraft {
  return {
    ...everyFormat(newDraft('w1', 'watch', 'gauge')),
    name: 'Temperature',
    bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'temperature' }],
    rangeMin: deviceEnd(STATION_ID, 'weather-station', 'temperatureMin'),
    rangeMax: deviceEnd(STATION_ID, 'weather-station', 'temperatureMax'),
  }
}

/** What the create flow makes now: the station's temperature between two typed ends, for one slot, with no unit. */
export function slotGauge(place: WidgetPlace, family: WidgetFamily): WidgetDraft {
  const gauge = withType(withSlot(newDraft('w1'), place, family), 'gauge')
  return { ...gauge, name: 'Temperature', bindings: stationGauge().bindings, rangeMin: { kind: 'fixed', text: '-10' }, rangeMax: { kind: 'fixed', text: '40' } }
}

/** The same temperature as a number, a chart or a trend. */
export function slotValue(place: WidgetPlace, family: WidgetFamily, variant: 'number' | 'trend' | 'area' = 'number', unit = false): WidgetDraft {
  const typed = withType(withSlot(newDraft('w1'), place, family), variant === 'area' ? 'line' : 'value')
  return { ...withVariant(typed, variant), ...unitsPatch(unit), name: 'Temperature', bindings: stationGauge().bindings }
}
