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
  return resolveHeroModel(draft, frameworkCatalogLookup)
}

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

const plug = (deviceId, on, more = {}) =>
  sample(deviceId, 'switch', 'Sample metered plug', {
    role: 'outlet',
    caps: ['switch', 'timed-run', 'power-meter'],
    slices: { switch: power(on), 'timed-run': timer, 'power-meter': { power: 412.6, voltage: 231.4, current: 1.86, powerFactor: 0.957, energy: 42.18, lastFetchedAt: now } },
    cycles: true,
    ...more,
  })

const samples = {
  meteredPlug: plug(9125, true),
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

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/device-page/fixtures/hub-models.generated.json')
writeFileSync(out, `${JSON.stringify({ now, samples }, null, 1)}\n`)
