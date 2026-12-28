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

const GB = 1024 ** 3

export const WORKLOAD_CAN = { supportsStart: true, supportsStop: true, supportsRestart: true, supportsPause: true, supportsForceStop: true, hasResources: true, hasPorts: true, hasAddresses: true, hasAutostart: true, hasUpdateCheck: true }

export const workloadStatus = (now: number) => ({
  state: 'running',
  since: now - 76 * 3_600_000,
  hostDeviceId: 9302,
  image: 'sample/library:2.4',
  os: null,
  version: '2.4.1',
  autostart: true,
  resources: { cpuPercent: 23.4, memoryUsedBytes: 1.5 * GB, memoryPercent: null, memoryLimitBytes: 4 * GB, vcpus: null, diskUsedBytes: null, diskTotalBytes: null, netRxKbps: 1840, netTxKbps: 96, load1: null, temperature: null },
  ports: [
    { port: 8096, hostPort: 18096, hostIp: null, protocol: 'tcp' },
    { port: 1900, hostPort: null, hostIp: null, protocol: 'udp' },
  ],
  addresses: ['192.0.2.40'],
  updateAvailable: true,
  lastFetchedAt: now,
})

/** A machine: it reports its disk, its load and its temperature, and has no ports of its own. */
export const hostStatus = (now: number) => ({
  ...workloadStatus(now),
  since: now - 41 * 86_400_000,
  hostDeviceId: null,
  image: null,
  os: 'Sample OS 12',
  version: null,
  autostart: null,
  resources: { cpuPercent: 11, memoryUsedBytes: 21 * GB, memoryPercent: null, memoryLimitBytes: 64 * GB, vcpus: 16, diskUsedBytes: 310 * GB, diskTotalBytes: 1000 * GB, netRxKbps: 240, netTxKbps: 5200, load1: 1.27, temperature: 52 },
  ports: [],
  addresses: ['192.0.2.10', 'sample-host.invalid'],
  updateAvailable: null,
})
export const HOST_CAN = { ...WORKLOAD_CAN, supportsPause: false, supportsForceStop: false, hasPorts: false, hasAutostart: false, hasUpdateCheck: false }

/** `deviceManager.getDevice`, as far as the pages read it. */
export const deviceRow = (id: number, type: string, name: string, more: Readonly<Record<string, unknown>> = {}) => ({ id, type, name, online: true, features: [], metadata: null, ...more })
export const GATEWAY_FACTS = { model: 'Sample Hub 2', firmware: '3.1.8', ip: '192.0.2.20' }
export const GATEWAY_PAGE = { url: 'http://192.0.2.20/', label: 'Sample Hub page', target: 'device', host: '192.0.2.20' }

export const CONTAINER_CHILDREN = [
  { id: 9322, name: 'Sample socket', type: 'switch', online: true, battery: 'none' },
  { id: 9323, name: 'Sample thermometer', type: 'sensor', online: true, battery: 14 },
  { id: 9324, name: 'Sample window', type: 'sensor', online: false, battery: 71 },
] as const

export const energyStatus = (now: number) => ({
  solar: { powerW: 3240, energyKwh: 9120, todayKwh: 12.4 },
  grid: { powerW: -620, importKwh: 4210, exportKwh: 3990, importTodayKwh: 3.1, exportTodayKwh: 4.6 },
  house: { powerW: 780, energyKwh: 8800, todayKwh: 6.2 },
  heatPump: { powerW: 940, energyKwh: 2100, todayKwh: 3.4 },
  storage: { stateOfChargePct: 74, storedKwh: 7.4, capacityKwh: 10, powerW: 900, chargedKwh: 1800, dischargedKwh: 1700, chargedTodayKwh: 5.1, dischargedTodayKwh: 3.8, healthPct: 97 },
  lastFetchedAt: now,
})
export const linkedPump = { deviceId: 9333, status: { power: { thermalW: 3760, electricalW: 940 } }, thermalKwh: 13.9, electricalKwh: 3.4 }

export const weatherStatus = (now: number) => ({ condition: 'partlycloudy', temperature: 17.6, humidity: 58, pressure: 1016, windSpeed: 4.2, windBearing: 300, lastFetchedAt: now - 300_000 })
export const notifierStatus = (now: number) => ({ lastSentAt: now - 2 * 3_600_000, lastError: null, queueDepth: 0, supports: {} })

const DOORS = { frontLeft: false, frontRight: false, rearLeft: false, rearRight: false }
/** A car that does not say whether its bonnet is open. */
export const vehicleStatus = (now: number) => ({
  odometer: 42_150_000, range: 318_000, engineOn: false, doors: DOORS, windows: DOORS, trunkOpen: true, hoodOpen: null, sunroofOpen: null, tyreWarnings: DOORS,
  auxBatteryLevel: 81, auxBatteryVoltage: 12.6, reportedAt: now - 25 * 60_000, lastChangedAt: now - 25 * 60_000,
})
