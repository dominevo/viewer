/**
 * native-page — THE decision whether a device's detail is the app's own page or the hub's web card (planning#1422).
 *
 * It is taken here and nowhere else, from what the hero model provides: the kind of the device, and that every row and
 * control the model carries is one the page draws. A model with something the page has no drawing for keeps the web card,
 * so a newer hub never makes a control disappear.
 */
import type { DeviceRole, HeroModel, HeroRow } from '@dominevo/types'
import { isHeroControl } from '../hero/hero-parse.js'
import { STATUS_CAPS } from './kind-status.js'
import { statedAppliance } from './appliance-part.js'
import { statedClimate } from './climate-part.js'
import { statedAlarm } from './alarm-part.js'
import { statedMedia } from './media-part.js'
import { statedControl, statedLight, statedLock, statedPowerCycle, statedSavedPresets, statedSiren } from './page-parts.js'

/** The kinds the model describes in full; every other kind still has something only the web card shows. */
const NATIVE_TYPES: ReadonlySet<string> = new Set([
  'water-heater',
  'cover',
  'valve',
  'vacuum',
  'lawn-mower',
  'humidifier',
  'heat-pump',
  'button',
  'script',
  'automation',
  'image',
  'sensor',
])

/** A person or a phone: with a position, its map and its stays are on the web card alone (`DetailInputs.locates`). */
const PERSONAL_TYPES: ReadonlySet<string> = new Set(['presence', 'personal-device'])
export const mayLocate = (type: string): boolean => PERSONAL_TYPES.has(type)

/** The kinds read from their own capability; the page builds these rows itself (`kind-view.ts`). */
const isStatusKind = (type: string): boolean => Object.prototype.hasOwnProperty.call(STATUS_CAPS, type)
const STATUS_ROWS: ReadonlySet<string> = new Set(['feeder', 'fountain', 'pump-cycle', 'update'])

/** A plug-in heater is a switch by its controls and a heater by its role. */
const HEATER = { type: 'switch', role: 'switch-heater' } as const

/** The switches that are a plug; a role not known here keeps the web card. */
const PLUG_ROLES: ReadonlySet<string | null> = new Set<`${DeviceRole}` | null>([null, 'outlet', 'poe-port', 'binary-helper'])

/** The rows the page names and draws, with the words it names them by. */
export const ROW_LABEL_KEYS: Readonly<Record<string, string>> = {
  'run-for': 'v2.devicePage.row.runFor',
  'motion-trigger': 'v2.devicePage.row.motionTrigger',
  contact: 'v2.devicePage.row.contact',
  cycle: 'v2.devicePage.row.cycle',
  cover: 'v2.devicePage.row.cover',
  valve: 'v2.devicePage.row.valve',
  vacuum: 'v2.devicePage.row.vacuum',
  'vacuum-suction': 'v2.devicePage.row.vacuumSuction',
  mower: 'v2.devicePage.row.mower',
  humidifier: 'v2.devicePage.row.humidifier',
  automation: 'v2.devicePage.row.automation',
  script: 'v2.devicePage.row.script',
  button: 'v2.devicePage.row.button',
  'climate-mode': 'v2.devicePage.row.mode',
  'climate-fan': 'v2.devicePage.row.fan',
  setpoint: 'v2.devicePage.row.setpoint',
  circuit: 'v2.devicePage.row.circuit',
  'heat-pump-power': 'v2.devicePage.row.power',
  'system-mode': 'v2.devicePage.row.mode',
  brightness: 'v2.devicePage.row.brightness',
  color: 'v2.devicePage.row.color',
  control: 'v2.devicePage.row.control',
  lock: 'v2.devicePage.row.lock',
  fan: 'v2.devicePage.row.fan',
  siren: 'v2.devicePage.row.siren',
  playback: 'v2.devicePage.row.playback',
  channel: 'v2.devicePage.row.channel',
  'do-not-disturb': 'v2.devicePage.row.doNotDisturb',
}

interface DeviceKind {
  readonly type: string
  readonly role: string | null
}

export function isNativeKind(kind: DeviceKind): boolean {
  return NATIVE_TYPES.has(kind.type) || isStatusKind(kind.type) || PERSONAL_TYPES.has(kind.type) || (kind.type === HEATER.type && kind.role === HEATER.role)
}

function rowDrawable(row: HeroRow): boolean {
  if (ROW_LABEL_KEYS[row.id] === undefined) return false
  if (row.progress !== undefined && row.progress !== null) return false
  return Array.isArray(row.controls) && row.controls.every(isHeroControl)
}

export type PartKind = 'plug' | 'light' | 'lock' | 'control' | 'fan' | 'siren' | 'climate' | 'appliance' | 'media' | 'alarm'

const APPLIANCES: ReadonlySet<string> = new Set(['dishwasher', 'washer', 'dryer'])
/** The rows of an appliance that its page part says in full: what they hold is drawn from there. */
export const APPLIANCE_ROWS: ReadonlySet<string> = new Set(['progress', 'cycle', 'appliance-power'])

/** The rows of a media player that its page part says in full. */
export const MEDIA_ROWS: ReadonlySet<string> = new Set(['now-playing', 'volume', 'source'])
const MEDIA_TYPE = 'media-player'
const ALARM_TYPE = 'alarm-panel'
/** The one row of an alarm panel: its page part says it in full. */
export const ALARM_ROW = 'alarm'

/** The kinds drawn here only with the page part of a newer hub. A siren comes first: it must never look like a plug. */
export function partKind({ type, role }: DeviceKind): PartKind | null {
  if (type === 'siren' || role === 'siren') return 'siren'
  if (type === 'light' || type === 'lock' || type === 'control' || type === 'fan' || type === 'climate') return type
  if (APPLIANCES.has(type)) return 'appliance'
  if (type === MEDIA_TYPE) return 'media'
  if (type === ALARM_TYPE) return 'alarm'
  if (type !== HEATER.type) return null
  if (role === 'switch-light') return 'light'
  if (role === 'switch-fan') return 'fan'
  return PLUG_ROLES.has(role) ? 'plug' : null
}

const PART_TYPES: ReadonlySet<string> = new Set(['switch', 'light', 'lock', 'control', 'fan', 'siren', 'climate', MEDIA_TYPE, ALARM_TYPE, ...APPLIANCES])

const STATED: Readonly<Record<PartKind, (model: HeroModel) => unknown>> = {
  plug: statedPowerCycle,
  light: statedLight,
  lock: statedLock,
  control: statedControl,
  fan: statedSavedPresets,
  siren: statedSiren,
  climate: statedClimate,
  appliance: statedAppliance,
  media: statedMedia,
  alarm: statedAlarm,
}

/** An older hub does not send the part, and the web card stays: what only that card can do is never lost. */
function isPartStated(model: HeroModel): boolean {
  const kind = partKind(model)
  // A lamp or a fan behind a switch may restart it too: the hub must have said.
  return kind !== null && STATED[kind](model) !== undefined && (model.type !== HEATER.type || statedPowerCycle(model) !== undefined)
}

export function nativePageCovers(model: HeroModel): boolean {
  const kind = partKind(model)
  const saidByPart = (row: HeroRow): boolean => (kind === 'appliance' && APPLIANCE_ROWS.has(row.id)) || (kind === 'media' && MEDIA_ROWS.has(row.id)) || (kind === 'alarm' && row.id === ALARM_ROW) || (isStatusKind(model.type) && STATUS_ROWS.has(row.id))
  return (isNativeKind(model) || isPartStated(model)) && model.rows.every((row) => saidByPart(row) || rowDrawable(row))
}

export interface DetailInputs {
  /** The type the device list answered; `null` while it has not. */
  readonly knownType: string | null
  /** `undefined` = not answered yet; `null` = the hub has no model of this device. */
  readonly model: HeroModel | null | undefined
  readonly failed: boolean
  /** A hub is there, or is being reached: an answer can still come. */
  readonly reachable: boolean
  /** For a person or a phone: whether it reports a position. `null` = that could not be read, `undefined` = not yet. */
  readonly locates?: boolean | null
}

/** `pending` draws placeholders: neither look is claimed before the hub has said what the device is. */
export type DetailKind = 'pending' | 'native' | 'web'

export function detailKind({ knownType, model, failed, reachable, locates }: DetailInputs): DetailKind {
  if (model !== undefined) {
    if (model === null || !nativePageCovers(model)) return 'web'
    if (!mayLocate(model.type) || locates === false) return 'native'
    return locates === undefined && reachable ? 'pending' : 'web'
  }
  // A type the page never draws needs no model: the card opens at once, as it did.
  if (knownType !== null && !PART_TYPES.has(knownType) && !isNativeKind({ type: knownType, role: null })) return 'web'
  // The web card says itself that it cannot be read, with its own retry.
  return failed || !reachable ? 'web' : 'pending'
}
