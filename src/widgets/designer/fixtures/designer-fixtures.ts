/**
 * Devices for the designer's specs and its dev screen (planning#1617): a weather station whose temperature and its own
 * minimum and maximum are three paths of ONE device, and a second thermometer. Invented data, never imported by the app.
 */
// i18n-ok-file: sample names for specs and the dev-only screen, never shown to an operator
import { DeviceType } from '@dominevo/types/client'
import type { DeviceSearchItem, DeviceSearchResult } from '@dominevo/types'

import type { EditableEnd } from '../create/RangeEndSheet.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'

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

/** Four values as a list, or as a grid, with a title. */
export function titledList(count = 4): WidgetDraft {
  const value = (deviceId: number, cap: string, path: string, label: string): WidgetDraft['bindings'][number] => ({ key: 'main', deviceId, cap, path, label })
  return {
    ...newDraft('w1', 'watch', 'list'),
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

/** A gauge over the station's temperature whose ends are the station's own minimum and maximum. */
export function stationGauge(): WidgetDraft {
  return {
    ...newDraft('w1', 'watch', 'gauge'),
    name: 'Temperature',
    bindings: [{ key: 'main', deviceId: STATION_ID, cap: 'weather-station', path: 'temperature' }],
    rangeMin: deviceEnd(STATION_ID, 'weather-station', 'temperatureMin'),
    rangeMax: deviceEnd(STATION_ID, 'weather-station', 'temperatureMax'),
  }
}
