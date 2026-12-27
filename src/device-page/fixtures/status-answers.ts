// i18n-ok-file: invented answers for the specs and the screenshots of the device page; never shown to an operator
/** What `getStatus` answers for invented devices of the kinds the page reads from their own capability. */
export const stationStatus = (now: number) => ({
  temperature: 18.4, humidity: 61, pressure: 1014.2, windSpeed: 3.2, windGust: 6.1, windBearing: 225, rainRate: 0, rainDaily: 2.4, rainEvent: 2.4,
  uv: 3.1, solarRadiation: 412, dewPoint: 10.8, feelsLike: 18.1, vpd: 0.82, windGustMax: 9.4, windBearingAvg: 210, rain24h: 3.1, rainWeekly: 12.6, rainMonthly: 41.2, rainYearly: 502.8,
  lastFetchedAt: now - 600_000,
})
export const feederStatus = (now: number) => ({
  foodLevel: 64, bowlFood: 0.012, eating: false, supportsMarkRefilled: false, food1: null, food2: null, lowFood: false, batteryPower: null, powerSource: null, desiccantLeftDays: 21,
  feeding: false, status: 'normal', error: null, errorCode: null, isDualHopper: false, childLock: false, indicatorLight: true, feedSound: true, volume: 4,
  lastFeedGrams: 20, lastFeedHopper1: null, lastFeedHopper2: null, lastFetchedAt: now - 120_000,
})
export const fountainStatus = (now: number) => ({ waterLevel: 72, waterVolume: 1.45, empty: false, pumpRunning: true, error: null, lastFetchedAt: now - 120_000 })
export const cycleStatus = { enabled: true, onTime: 300, offTime: 900 }
export const updateStatus = { currentVersion: '1.4.0', availableVersion: '1.5.2', updatable: true, updateAvailable: true, state: 'NEW_FIRMWARE_AVAILABLE', inProgress: false }
export const eventStatus = (now: number) => ({
  eventTypes: ['PRESS_SHORT', 'PRESS_LONG'],
  vocabulary: [
    { id: 'PRESS_SHORT', label: 'Short press', source: { id: '1', label: 'Button 1' } },
    { id: 'PRESS_LONG', label: 'Long press', source: { id: '1', label: 'Button 1' } },
    { id: 'PRESS_SHORT', label: 'Short press', source: { id: '2', label: 'Button 2' } },
  ],
  lastEvent: { deviceId: 1, eventType: 'PRESS_SHORT', sourceId: '2', data: null, timestamp: now - 300_000, seq: 7 },
  eventCountSinceStart: 7,
})
