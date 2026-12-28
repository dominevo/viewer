#!/usr/bin/env node
/**
 * The device page's samples (specs and screenshots), as the hub's own hero builder writes them: a sample made by hand hides
 * what the hub really sends. The devices, their names and their values are invented; everything else is the hub's.
 *
 *   npx tsx <this file> <server checkout>      run from the server checkout, whose sources it imports
 *
 * Times are kept against `now` and moved to the present when a sample is read (`fixtures/kind-models.ts`).
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const server = process.argv[2]
if (server === undefined) throw new Error('usage: npx tsx generate-device-page-samples.mjs <server checkout>')
const load = (file) => import(pathToFileURL(path.resolve(server, 'packages/types/src', file)).href)
const { buildHeroModel } = await load('device/hero/build-hero-model.ts')
const { resolveHeroModel } = await load('device/hero/hero-resolve.ts')
const { frameworkCatalogLookup } = await load('node.ts')
const CAPS = new Map(Object.values(await load('index.ts')).filter((c) => typeof c?.name === 'string' && typeof c.methods === 'object').map((c) => [c.name, c]))

const now = 1_800_000_000_000
const ago = now - 40 * 60_000
const ACTUATE = { canActuate: true }

function sample(deviceId, type, name, { role = null, caps, features = [], slices, page = {}, quantity = null, online = true, access = ACTUATE, cycles = false }) {
  const draft = buildHeroModel({
    device: { id: deviceId, name, type, role, online, integration: null, quantity },
    caps, features, slices, page, access, now,
    remoteCommands: null,
    switchOptions: { supportsPowerCycle: cycles, supportsSetState: true },
  })
  recorded.set(deviceId, recordedBy(caps))
  return resolveHeroModel(draft, frameworkCatalogLookup)
}

/** What the hub records for a device with these caps: the fields its capabilities declare, and the energy it works out from a power. */
function recordedBy(caps) {
  const declared = caps.flatMap((cap) => Object.entries(CAPS.get(cap)?.history?.fields ?? {}).map(([field, { kind, unit = null, values = null, displayName = field }]) => ({ key: `cap:${cap}.${field}`, kind, unit, displayName, source: 'cap', values })))
  return declared.some((s) => s.key === 'cap:power-meter.power') ? [...declared, { key: 'derived:energy.kwh', kind: 'counter', unit: 'kWh', displayName: 'kWh used', source: 'derived', values: null }] : declared
}
const recorded = new Map()

const timer = { activeUntil: null, requestedBy: null, quickRun: { duration: 30, unit: 'min' }, lastFetchedAt: now }
const power = (on) => ({ on, lastChangedAt: ago })
const READ_ONLY = { access: { canActuate: false } }

const light = (deviceId, on, color, more = {}) =>
  sample(deviceId, 'light', 'Sample lamp', {
    caps: ['switch', 'timed-run', 'brightness', 'color'],
    features: ['light-color-mired', 'light-color-rgb'],
    slices: on === null ? { 'timed-run': timer } : { switch: power(on), 'timed-run': timer, brightness: { level: 72, lastChangedAt: ago }, color: { ...color, lastChangedAt: ago } },
    ...more,
  })
// One of the hub's own colours, so the page shows it chosen.
const CORAL = { mode: 'rgb', rgb: { r: 255, g: 107, b: 107 } }
const WHITE = { mode: 'mired', colorTemperature: 370 }

const DOOR = { deviceId: 9149, name: 'Sample contact' }
const lock = (deviceId, state, lockDoor, more = {}) =>
  sample(deviceId, 'lock', 'Sample lock', {
    caps: ['lock-control', 'battery'],
    features: ['lock-open'],
    slices: { ...(state === null ? {} : { 'lock-control': { state, lastChangedAt: ago } }), battery: { level: 64, voltage: 5.62, charging: 'none', sleeping: false, lastUpdated: ago } },
    page: { lockDoor },
    ...more,
  })

const setting = (deviceId, control, page = {}, quantity = null, more = {}) =>
  sample(deviceId, 'control', 'Sample setting', { caps: ['control'], slices: { control: { options: [], lastChangedAt: ago, ...control } }, page, quantity, ...more })

const axis = (part) => ({ oscillating: true, sweepFrom: -45, sweepTo: 45, angle: null, min: -75, max: 75, step: 5, minSpan: 30, spanOptions: [30, 60, 90, 120], ...part })
const fan = (deviceId, on, more = {}, oscillationAxes = { horizontal: axis({}), vertical: axis({ oscillating: false, sweepFrom: null, sweepTo: null, angle: 15, min: -30, max: 90, spanOptions: [] }) }) =>
  sample(deviceId, 'fan', 'Sample fan', {
    caps: ['switch', 'timed-run', 'fan-control', 'temperature-sensor', 'humidity-sensor'],
    features: ['fan-speed', 'fan-preset', 'fan-direction', 'fan-oscillating'],
    slices: {
      'timed-run': timer,
      ...(on === null ? {} : { switch: power(on) }),
      ...(on === null ? {} : { 'fan-control': { speed: 40, percentageStep: 5, preset: 'natural', availablePresets: ['natural', 'sleep', 'auto'], direction: 'forward', oscillating: true, ...(oscillationAxes === null ? {} : { oscillationAxes }), lastChangedAt: ago } }),
      'temperature-sensor': { temperature: 23.4, unit: '°C', lastFetchedAt: now },
      'humidity-sensor': { humidity: 48, lastFetchedAt: now },
    },
    page: { fanPresets: [{ id: 'night', name: 'Quiet night' }] },
    ...more,
  })

const SIREN_OPTIONS = { allowedSeconds: [5, 10, 30, 60], rangeSeconds: null, defaultSeconds: 10, allowedPlays: [1, 2, 3], rangePlays: null, defaultPlays: 1, unit: 'seconds', secondsPerPlay: 4, source: 'camera' }
const siren = (deviceId, active, more = {}) =>
  sample(deviceId, 'siren', 'Sample siren', {
    caps: ['switch', 'siren'],
    slices: active === null ? {} : { switch: { on: active, lastChangedAt: active ? now - 80_000 : ago }, siren: { active, activeUntil: active ? now + 100_000 : null, durationSeconds: active ? 180 : null, plays: null, activeUntilEstimated: active, lastTriggeredAt: active ? now - 80_000 : 0 } },
    page: { sirenOptions: SIREN_OPTIONS },
    ...more,
  })

const METER = { power: 412.6, voltage: 231.4, current: 1.86, powerFactor: 0.957, energy: 42.18, lastFetchedAt: now }
const plug = (deviceId, on, more = {}) =>
  sample(deviceId, 'switch', 'Sample plug', {
    role: 'outlet',
    caps: ['switch', 'timed-run', 'power-meter'],
    slices: on === null ? { 'timed-run': timer } : { switch: power(on), 'timed-run': timer, 'power-meter': on ? METER : { power: 0, voltage: METER.voltage, current: 0, energy: METER.energy, lastFetchedAt: now } },
    cycles: true,
    ...more,
  })

// The roles of a switch that the web card draws as a plug, whatever scene the hub gives them.
const PLUG_ROLES = [null, 'outlet', 'poe-port', 'binary-helper', 'floodlight', 'spotlight', 'pir-sensor', 'chime', 'autotrack', 'nightvision', 'privacy-mask', 'doorbell']
const ARMED = { ...timer, activeUntil: now + 12 * 60_000 }
const WITH_MOTION = { caps: ['switch', 'motion-trigger'], slices: { switch: power(true), 'motion-trigger': { enabled: true, lastChangedAt: ago } } }
const WITH_TAMPER = (tampered) => ({ caps: ['switch', 'tamper'], slices: { switch: power(true), tamper: { tampered, lastChangedAt: now - 5 * 60_000 } } })

const HEATING = {
  mode: 'heat', action: 'heating', availableModes: ['off', 'heat', 'cool', 'auto', 'dry', 'fan_only'], fanMode: 'auto', availableFanModes: ['auto', 'low', 'medium', 'high'], preset: 'eco', availablePresets: ['eco', 'away', 'sleep'],
  target: 22, targetHigh: null, targetLow: null, targetHumidity: null, currentTemp: 19.5, currentHumidity: 48, swingVertical: true, swingHorizontal: false, minTemp: 7, maxTemp: 30, tempStep: 0.5, lastActiveMode: 'heat', lastFetchedAt: now,
}
const climate = (deviceId, status, more = {}) =>
  sample(deviceId, 'climate', 'Sample thermostat', {
    caps: ['climate-control'],
    features: ['climate-swing-vertical', 'climate-swing-horizontal'],
    slices: status === null ? {} : { 'climate-control': { ...HEATING, ...status } },
    ...more,
  })
const BAND = { mode: 'heat_cool', action: 'cooling', availableModes: ['off', 'heat_cool', 'heat', 'cool'], target: null, targetLow: 20, targetHigh: 24, currentTemp: 25.5, lastActiveMode: 'heat_cool' }

const [ECO, AUTO, FAST] = ['Eco50', 'Auto2', 'Quick65'].map((name) => `Dishcare.Dishwasher.Program.${name}`)
const DISH = {
  availability: 'available', state: 'idle', operationState: 'Ready', program: null, selectedProgram: ECO, availablePrograms: [ECO, AUTO, FAST], remaining: null, delayedStart: null, progress: null, doorOpen: false, doorLocked: null, remoteStartAllowed: true, remoteControlActive: true, localControlActive: null,
  powerOn: true, powerState: 'On', filterCleaningDue: null, machineCareDue: null, machineCareRemainingRuns: null, halfLoad: null, hygienePlus: null, extraDry: null, intensiveZone: null, varioSpeedPlus: null, childLock: null, activeEvents: [], errorCode: null, errorLabel: null, lastFetchedAt: now,
}
const dish = (deviceId, status, more = {}) =>
  sample(deviceId, 'dishwasher', 'Sample dishwasher', {
    caps: ['dishwasher'],
    slices: status === null ? {} : { dishwasher: { ...DISH, ...status } },
    page: { dishwasherPrograms: [{ key: AUTO, name: 'Auto 45-65' }] },
    ...more,
  })
const RUNS = { state: 'running', operationState: 'Run', program: ECO, progress: 42, remaining: 5880 }
const washer = (deviceId, type, running, on, more = {}) =>
  sample(deviceId, type, `Sample ${type}`, {
    caps: ['running-state', 'switch', 'timed-run', 'power-meter'],
    slices: {
      'timed-run': timer,
      ...(running === undefined ? {} : { 'running-state': { running, since: running === null ? null : ago, source: 'assigned', phase: null, lastFetchedAt: now } }),
      ...(on === null ? {} : { switch: power(on), 'power-meter': METER }),
    },
    ...more,
  })

const MEDIA_FEATURES = ['power', 'previous', 'next', 'volume', 'volume-step', 'mute', 'seek', 'select-source', 'shuffle', 'repeat'].map((name) => `media-player-${name}`)
const PLAYS = {
  state: 'playing', stateSource: 'reported', assumedFields: [], volumeLevel: 35, isMuted: false, muteReadback: true, source: 'Radio', availableSources: ['Radio', 'Bluetooth', 'Line in'], sources: [], keys: [],
  currentMedia: { type: 'music', title: 'Night train', artist: 'The Sample Band' }, position: 62_000, duration: 214_000, shuffle: false, repeat: 'off', positionUpdatedAt: now, contentId: null, idleReason: null, lastChangedAt: ago,
}
const STILL = { currentMedia: null, position: null, duration: null, positionUpdatedAt: null, shuffle: null, repeat: null }
const media = (deviceId, status, more = {}) =>
  sample(deviceId, 'media-player', 'Sample speaker', { caps: ['media-player'], features: MEDIA_FEATURES, slices: status === null ? {} : { 'media-player': { ...PLAYS, ...status } }, ...more })

const alarm = (deviceId, status, more = {}) =>
  sample(deviceId, 'alarm-panel', 'Sample alarm', { caps: ['alarm-panel'], slices: status === null ? {} : { 'alarm-panel': { state: 'disarmed', targetMode: null, availableModes: ['home', 'away', 'night', 'vacation', 'custom_bypass'], codeRequired: false, lastChangedAt: ago, ...status } }, ...more })

const samples = {
  alarm: alarm(9240, {}),
  alarmArmed: alarm(9241, { state: 'armed_away' }),
  alarmArming: alarm(9242, { state: 'arming', targetMode: 'home' }),
  alarmTriggered: alarm(9243, { state: 'triggered', targetMode: 'away' }),
  alarmCode: alarm(9244, { codeRequired: true, availableModes: ['home', 'away'] }),
  alarmArmedCode: alarm(9245, { state: 'armed_home', codeRequired: true, availableModes: ['home', 'away'] }),
  alarmUnknown: alarm(9246, null),
  alarmOffline: alarm(9247, { state: 'armed_home' }, { online: false }),
  alarmGated: alarm(9248, { state: 'armed_home' }, READ_ONLY),
  media: media(9220, {}),
  mediaPaused: media(9221, { state: 'paused' }),
  mediaOff: media(9222, { state: 'off', ...STILL, shuffle: false, repeat: 'off' }),
  mediaUnknown: media(9223, { state: 'off', ...STILL, volumeLevel: null, isMuted: null, source: '', availableSources: [], lastChangedAt: 0 }),
  mediaKeys: media(9224, { state: 'on', ...STILL, volumeLevel: null, isMuted: null, muteReadback: false, source: 'Antenna', availableSources: [], currentMedia: { type: 'channel', title: 'News 7' } }, { features: ['power', 'volume-step', 'mute', 'channel-step'].map((name) => `media-player-${name}`) }),
  mediaOn: media(9228, { ...STILL, state: 'on', volumeLevel: null, source: '', availableSources: [] }, { features: [] }),
  mediaReports: media(9229, { state: 'paused' }, { features: [] }),
  mediaPlain: media(9225, { ...STILL, volumeLevel: null, source: '', availableSources: [] }, { features: [] }),
  mediaOffline: media(9226, {}, { online: false }),
  mediaGated: media(9227, {}, READ_ONLY),
  dish: dish(9200, {}),
  dishRuns: dish(9201, RUNS),
  dishPaused: dish(9202, { ...RUNS, state: 'paused', operationState: 'Pause' }),
  dishDoorOpen: dish(9203, { doorOpen: true }),
  dishNoRemote: dish(9204, { remoteStartAllowed: false }),
  dishDelayed: dish(9205, { operationState: 'DelayedStart', delayedStart: 5400 }),
  dishFault: dish(9206, { state: 'error', operationState: 'Error', errorLabel: 'Water drain blocked' }),
  dishUnknown: dish(9207, null),
  dishOffline: dish(9208, {}, { online: false }),
  dishGated: dish(9209, RUNS, READ_ONLY),
  washer: washer(9210, 'washer', true, true),
  washerDone: washer(9211, 'washer', false, true),
  washerOff: washer(9212, 'washer', false, false),
  washerUnknown: washer(9213, 'washer', undefined, null),
  dryer: washer(9214, 'dryer', true, true),
  climate: climate(9180, {}),
  climateWaits: climate(9181, { action: 'idle', currentTemp: 21.5 }),
  climateCools: climate(9182, { mode: 'cool', action: 'cooling', target: 23, currentTemp: 27 }),
  climateBand: climate(9183, BAND),
  climateHumidity: climate(9191, { targetHumidity: 55 }),
  climateDry: climate(9184, { mode: 'dry', action: 'drying', target: null }),
  climateOff: climate(9185, { mode: 'off', action: 'off' }),
  climateOffNoMemory: climate(9186, { mode: 'off', action: 'off', lastActiveMode: undefined }),
  climateUnknown: climate(9187, null),
  climateOffline: climate(9188, {}, { online: false }),
  climateGated: climate(9189, {}, READ_ONLY),
  climateValve: climate(9190, null, { role: 'climate-radiator', caps: ['heating-valve'], features: [], slices: { 'heating-valve': { position: 40, lastChangedAt: ago, lastFetchedAt: now } } }),
  plug: plug(9120, true),
  plugOff: plug(9121, false),
  plugUnknown: plug(9122, null),
  plugOffline: plug(9123, true, { online: false }),
  plugGated: plug(9124, true, READ_ONLY),
  // A role of a newer hub, which its web card draws as the plug it is.
  plugNewRole: plug(9125, true, { role: 'irrigation-pump' }),
  floodlight: plug(9126, true, { role: 'floodlight', caps: ['switch', 'timed-run'], cycles: false }),
  ...Object.fromEntries(PLUG_ROLES.map((role, i) => [`role:${role ?? 'none'}`, plug(9401 + i, true, { role, caps: ['switch'], slices: { switch: power(true) }, cycles: false })])),
  plugArmed: plug(9421, true, { slices: { switch: power(true), 'timed-run': ARMED } }),
  plugArmedGated: plug(9422, true, { slices: { switch: power(true), 'timed-run': ARMED }, ...READ_ONLY }),
  plugMotion: plug(9423, true, WITH_MOTION),
  plugMotionGated: plug(9424, true, { ...WITH_MOTION, ...READ_ONLY }),
  plugTampered: plug(9425, true, WITH_TAMPER(true)),
  plugTamperedGated: plug(9426, true, { ...WITH_TAMPER(true), ...READ_ONLY }),
  plugUntouched: plug(9427, true, WITH_TAMPER(false)),
  lamp: light(9130, true, CORAL),
  lampWhite: light(9136, true, WHITE),
  lampOff: light(9131, false, CORAL),
  lampUnknown: light(9132, null, {}),
  lampOffline: light(9133, true, CORAL, { online: false }),
  lampGated: light(9134, true, CORAL, READ_ONLY),
  lock: lock(9140, 'locked', { ...DOOR, open: false }),
  lockedOpenDoor: lock(9146, 'locked', { ...DOOR, open: true }),
  lockOpenDoor: lock(9141, 'unlocked', { ...DOOR, open: true }),
  lockSaysOpen: lock(9147, 'door-open', null),
  lockJammed: lock(9142, 'jammed', null),
  lockJammedOpenDoor: lock(9148, 'jammed', { ...DOOR, open: true }),
  lockUnknownOpenDoor: lock(9149, null, { ...DOOR, open: true }),
  lockClosing: lock(9150, 'locking', null),
  lockMoving: lock(9143, 'unlocking', null),
  lockUnknown: lock(9144, null, { ...DOOR, open: null }),
  lockGated: lock(9145, 'locked', { ...DOOR, open: false }, READ_ONLY),
  number: setting(9150, { kind: 'numeric', value: 45, min: 30, max: 80, step: 5 }, {}, 'humidity'),
  temperature: setting(9155, { kind: 'numeric', value: 21.46, min: 5, max: 30, step: 0.5 }, { display: { precision: 0 } }, 'temperature'),
  freeNumber: setting(9151, { kind: 'numeric', value: 120, step: 10 }, {}, 'duration'),
  select: setting(9152, { kind: 'select', value: 'Eco', options: ['Eco', 'Comfort', 'Away', 'Boost', 'Night'] }),
  selectEmpty: setting(9156, { kind: 'select', value: '', options: ['Eco', 'Comfort'] }),
  text: setting(9153, { kind: 'text', value: 'Welcome home' }),
  textEmpty: setting(9157, { kind: 'text', value: '' }),
  numberGated: setting(9154, { kind: 'numeric', value: 45, min: 30, max: 80, step: 5 }, {}, 'humidity', READ_ONLY),
  fan: fan(9160, true),
  fanOneSwitch: fan(9164, true, {}, null),
  fanOff: fan(9161, false),
  fanUnknown: fan(9162, null),
  fanGated: fan(9163, true, READ_ONLY),
  siren: siren(9170, false),
  sirenSounding: siren(9171, true),
  sirenUnknown: siren(9172, null),
  sirenGated: siren(9173, false, READ_ONLY),
  sirenSwitch: sample(9174, 'siren', 'Sample siren on a switch', { caps: ['switch', 'timed-run'], slices: { switch: power(false), 'timed-run': timer } }),
}

// The kinds the page reads from their own capability; what that answers is in `fixtures/status-answers.ts`.
const { stationStatus, feederStatus, fountainStatus, cycleStatus, updateStatus, eventStatus, workloadStatus, hostStatus, energyStatus, weatherStatus, notifierStatus, vehicleStatus } = await import('../src/device-page/fixtures/status-answers.ts')
const REMOTE = { state: 'home', location: null, gps: null, lastChangedAt: ago }
const status = {
  station: sample(9180, 'weather-station', 'Sample station', { caps: ['weather-station'], slices: { 'weather-station': stationStatus(now) } }),
  feeder: sample(9181, 'pet-feeder', 'Sample feeder', { caps: ['pet-feeder', 'consumables'], slices: { 'pet-feeder': feederStatus(now), consumables: { items: [{ key: 'filter', label: 'Desiccant', level: 70, status: 'ok', kind: 'wear', lastResetAt: null, resettable: true }], lastChangedAt: ago } } }),
  feederDual: sample(9182, 'pet-feeder', 'Sample feeder with two hoppers', { caps: ['pet-feeder'], slices: { 'pet-feeder': { ...feederStatus(now), isDualHopper: true, food1: 70, food2: 12, lowFood: true, error: 'Outlet blocked' } } }),
  feederFeeding: sample(9183, 'pet-feeder', 'Sample feeder at work', { caps: ['pet-feeder'], slices: { 'pet-feeder': { ...feederStatus(now), feeding: true } } }),
  fountain: sample(9184, 'pet-fountain', 'Sample fountain', { caps: ['pet-fountain', 'pump-cycle'], slices: { 'pet-fountain': fountainStatus(now), 'pump-cycle': cycleStatus } }),
  update: sample(9185, 'update', 'Sample firmware', { caps: ['update'], slices: { update: updateStatus } }),
  events: sample(9186, 'event-emitter', 'Sample buttons', { caps: ['event-emitter'], slices: { 'event-emitter': eventStatus(now) } }),
  presence: sample(9187, 'presence', 'Sample person', { caps: ['presence'], slices: { presence: REMOTE } }),
  phone: sample(9188, 'personal-device', 'Sample phone', { role: 'phone', caps: ['battery'], slices: { battery: { level: 82, charging: 'none', sleeping: false, lastUpdated: ago } } }),
  workload: sample(9301, 'workload', 'Sample library', { role: 'app-container', caps: ['workload'], slices: { workload: workloadStatus(now) } }),
  workloadHost: sample(9302, 'workload', 'Sample host', { role: 'host', caps: ['workload'], slices: { workload: hostStatus(now) } }),
  workloadCrashed: sample(9303, 'workload', 'Sample mail server', { role: 'vm', caps: ['workload'], slices: { workload: { ...workloadStatus(now), state: 'crashed' } } }),
  gateway: sample(9311, 'gateway', 'Sample hub', { caps: ['reboot', 'device-admin-link'], slices: {} }),
  container: sample(9321, 'container', 'Sample window set', { caps: [], slices: {} }),
  energy: sample(9331, 'energy-system', 'Sample energy', { caps: ['energy-system'], slices: { 'energy-system': energyStatus(now) } }),
  weather: sample(9341, 'weather', 'Sample weather', { caps: ['weather'], slices: { weather: weatherStatus(now) } }),
  notifier: sample(9342, 'notifier', 'Sample messages', { caps: ['notifier'], slices: { notifier: notifierStatus(now) } }),
  vehicle: sample(9351, 'vehicle', 'Sample car', { caps: ['vehicle', 'consumables'], slices: { vehicle: vehicleStatus(now), consumables: { items: [{ key: 'service', label: 'Service', level: 40, status: 'ok', kind: 'wear', lastResetAt: null, resettable: false }], lastChangedAt: ago } } }),
  vehicleOffline: sample(9352, 'vehicle', 'Sample van', { caps: ['vehicle'], slices: { vehicle: vehicleStatus(now) }, online: false }),
  // What the hub's own card draws of a generic device: whatever its capabilities put in the model.
  generic: sample(9361, 'generic', 'Sample box', {
    caps: ['switch', 'timed-run', 'battery', 'temperature-sensor'],
    slices: { switch: power(true), 'timed-run': timer, battery: { level: 58, charging: 'none', sleeping: false, lastUpdated: ago }, 'temperature-sensor': { temperature: 21.4, unit: '°C', lastFetchedAt: now } },
    cycles: true,
  }),
  genericBare: sample(9362, 'generic', 'Sample silent box', { caps: [], slices: {} }),
  genericOffline: sample(9363, 'generic', 'Sample far box', { caps: ['switch'], slices: { switch: power(true) }, online: false }),
  genericGated: sample(9364, 'generic', 'Sample shared box', { caps: ['switch', 'timed-run'], slices: { switch: power(true), 'timed-run': timer }, ...READ_ONLY }),
  genericArmedGated: sample(9365, 'generic', 'Sample timed box', { caps: ['switch', 'timed-run'], slices: { switch: power(true), 'timed-run': ARMED }, ...READ_ONLY }),
  genericMotion: sample(9366, 'generic', 'Sample alert box', { caps: ['switch', 'motion-trigger'], slices: { switch: power(true), 'motion-trigger': { enabled: true, lastChangedAt: ago } } }),
  genericDoor: sample(9367, 'generic', 'Sample gate box', { caps: ['switch', 'contact'], slices: { switch: power(true), contact: { entryOpen: true, lastChangedAt: ago } } }),
  genericContact: sample(9368, 'generic', 'Sample contact box', { caps: ['contact'], slices: { contact: { entryOpen: true, lastChangedAt: ago } } }),
  genericSiren: sample(9369, 'generic', 'Sample siren box', { role: 'siren', caps: ['switch'], slices: { switch: power(false) } }),
  vehicleSwitched: sample(9353, 'vehicle', 'Sample switched car', { caps: ['vehicle', 'switch'], slices: { vehicle: vehicleStatus(now), switch: power(true) } }),
  energyMeter: sample(9332, 'energy-system', 'Sample meter', { caps: ['energy-system'], slices: {} }),
}

// The kinds the page drew before a hub sent its page parts.
const lastRun = (lastError) => ({ enabled: true, isRunning: false, lastTriggeredAt: now - 2 * 3_600_000, lastError, lastChangedAt: ago })
const garageOrBlind = (deviceId, role, name, state, position) =>
  sample(deviceId, 'cover', name, {
    role,
    caps: ['cover', 'battery'],
    features: ['cover-positionable', ...(role === null ? ['cover-tilt'] : [])],
    slices: { cover: { state, position, tiltPosition: role === null ? 35 : null, lastChangedAt: ago }, battery: { level: 82, charging: 'none', sleeping: false, lastUpdated: ago } },
  })
const earlier = {
  heater: sample(9101, 'switch', 'Study heater', { role: 'switch-heater', caps: ['switch', 'timed-run', 'power-meter'], slices: { switch: power(true), 'timed-run': timer, 'power-meter': { ...METER, power: 1180, current: 5.1 } } }),
  unknownHeater: sample(9110, 'switch', 'Silent heater', { role: 'switch-heater', caps: ['switch'], slices: {} }),
  waterHeater: sample(9102, 'water-heater', 'Sample boiler', {
    caps: ['water-heater', 'consumables'],
    slices: {
      'water-heater': { currentTemp: 48, targetTemp: 55, operationMode: 'eco', availableModes: ['eco', 'comfort', 'boost'], away: false, minTemp: 30, maxTemp: 70, lastActiveMode: 'eco', lastChangedAt: ago },
      consumables: { items: [{ key: 'anode', label: 'Anode', level: 8, status: 'replace', kind: 'wear', lastResetAt: null, resettable: true }, { key: 'filter', label: 'Filter', level: 64, status: 'ok', kind: 'wear', lastResetAt: null, resettable: true }], lastChangedAt: ago },
    },
  }),
  cover: garageOrBlind(9103, null, 'Sample blind', 'open', 60),
  garage: garageOrBlind(9111, 'cover-garage', 'Sample garage', 'closed', 0),
  vacuum: sample(9104, 'vacuum', 'Sample robot', { caps: ['vacuum-control'], slices: { 'vacuum-control': { state: 'cleaning', batteryLevel: 71, fanSpeed: 'standard', availableFanSpeeds: ['quiet', 'standard', 'strong', 'max', 'custom_mode'], progress: 45, errorCode: null, errorLabel: null, lastChangedAt: ago } } }),
  humidifier: sample(9105, 'humidifier', 'Sample humidifier', { caps: ['humidifier'], slices: { humidifier: { on: true, currentHumidity: 48, targetHumidity: 55, mode: 'auto', availableModes: ['auto', 'sleep', 'boost'], action: 'humidifying', minHumidity: 30, maxHumidity: 80, lastChangedAt: ago } } }),
  automation: sample(9107, 'automation', 'Sample routine', { caps: ['automation-control'], slices: { 'automation-control': lastRun(null) } }),
  failedAutomation: sample(9112, 'automation', 'Sample evening routine', { caps: ['automation-control'], slices: { 'automation-control': lastRun('The lamp did not answer') } }),
  button: sample(9108, 'button', 'Sample button', { caps: ['button'], slices: { button: { lastPressedAt: null } } }),
  sensor: sample(9109, 'sensor', 'Sample sensor', {
    caps: ['temperature-sensor', 'humidity-sensor', 'battery'],
    slices: { 'temperature-sensor': { temperature: 19.5, unit: '°C', lastFetchedAt: now }, 'humidity-sensor': { humidity: 48, lastFetchedAt: now }, battery: { level: 82, charging: 'none', sleeping: false, lastUpdated: ago } },
  }),
}

// A camera, in the states its page tells apart. Whether it sleeps or is switched off is not in the model.
const RING_MS = 10_000
const camera = (deviceId, name, { detected = false, lastMotion = now - 12 * 60_000, rungAt, battery = null, link, supply = false, ...more }) =>
  sample(deviceId, 'camera', name, {
    caps: ['snapshot', 'motion', ...(rungAt === undefined ? [] : ['doorbell']), ...(battery === null ? [] : ['battery']), 'network-link', ...(supply ? ['power-source'] : [])],
    slices: {
      motion: { detected, lastDetectedAt: lastMotion, autoClearAfterMs: null, lastChangedAt: ago },
      ...(rungAt === undefined ? {} : { doorbell: { lastPressedAt: rungAt, pressCountSinceStart: rungAt === null ? 0 : 3 } }),
      ...(battery === null ? {} : { battery: { level: battery, voltage: 3.9, charging: 'none', sleeping: false, lastUpdated: ago } }),
      'network-link': { ...link, lastUpdated: now },
      ...(supply ? { 'power-source': { switchOn: true, offSeconds: 5, lastFetchedAt: now } } : {}),
    },
    ...more,
  })
const WIRED = { type: 'ethernet', signal: null }
const WIFI = { type: 'wifi', signal: 71 }
const cameras = {
  camera: camera(9401, 'Sample camera', { link: WIRED, supply: true }),
  cameraMotion: camera(9402, 'Sample camera', { detected: true, lastMotion: now, link: WIRED }),
  cameraDoorbell: camera(9403, 'Sample doorbell', { rungAt: now - 2 * 3_600_000, battery: 64, link: WIFI, lastMotion: now - 18 * 60_000 }),
  cameraRinging: camera(9404, 'Sample doorbell', { rungAt: now - RING_MS / 2, battery: 64, link: WIFI, detected: true, lastMotion: now }),
  cameraNeverRung: camera(9405, 'Sample doorbell', { rungAt: null, battery: 64, link: WIFI, lastMotion: null }),
  cameraOffline: camera(9406, 'Sample camera', { link: WIRED, supply: true, online: false, lastMotion: now - 2 * 3_600_000 }),
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/device-page/fixtures/hub-models.generated.json')
writeFileSync(out, `${JSON.stringify({ now, samples, earlier, status, cameras, recorded: Object.fromEntries(recorded) }, null, 1)}\n`)
