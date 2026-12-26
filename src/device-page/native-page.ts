/**
 * native-page — THE decision whether a device's detail is the app's own page or the hub's web card (planning#1422).
 *
 * It is taken here and nowhere else, from what the hero model provides: the kind of the device, and that every row and
 * control the model carries is one the page draws. A model with something the page has no drawing for keeps the web card,
 * so a newer hub never makes a control disappear.
 */
import type { DeviceRole, HeroModel, HeroRow } from '@dominevo/types'
import { isHeroControl } from '../hero/hero-parse.js'
import { statedPowerCycle } from './page-parts.js'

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

/** A plug-in heater is a switch by its controls and a heater by its role. */
const HEATER = { type: 'switch', role: 'switch-heater' } as const

/** The switches that are a plug. Any other role is something else behind a switch (a siren, a light, a fan): the web card. */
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
}

interface DeviceKind {
  readonly type: string
  readonly role: string | null
}

export function isNativeKind(kind: DeviceKind): boolean {
  return NATIVE_TYPES.has(kind.type) || (kind.type === HEATER.type && kind.role === HEATER.role)
}

function rowDrawable(row: HeroRow): boolean {
  if (ROW_LABEL_KEYS[row.id] === undefined) return false
  if (row.progress !== undefined && row.progress !== null) return false
  return Array.isArray(row.controls) && row.controls.every(isHeroControl)
}

/** A plug is drawn here once the hub says whether it restarts itself; an older hub does not, and keeps the web card. */
function isCoveredPlug(model: HeroModel): boolean {
  return model.type === HEATER.type && PLUG_ROLES.has(model.role) && statedPowerCycle(model) !== undefined
}

export function nativePageCovers(model: HeroModel): boolean {
  return (isNativeKind(model) || isCoveredPlug(model)) && model.rows.every(rowDrawable)
}

export interface DetailInputs {
  /** The type the device list answered; `null` while it has not. */
  readonly knownType: string | null
  /** `undefined` = not answered yet; `null` = the hub has no model of this device. */
  readonly model: HeroModel | null | undefined
  readonly failed: boolean
  /** A hub is there, or is being reached: an answer can still come. */
  readonly reachable: boolean
}

/** `pending` draws placeholders: neither look is claimed before the hub has said what the device is. */
export type DetailKind = 'pending' | 'native' | 'web'

export function detailKind({ knownType, model, failed, reachable }: DetailInputs): DetailKind {
  if (model !== undefined) return model !== null && nativePageCovers(model) ? 'native' : 'web'
  // A type the page never draws needs no model: the card opens at once, as it did.
  if (knownType !== null && knownType !== HEATER.type && !NATIVE_TYPES.has(knownType)) return 'web'
  // The web card says itself that it cannot be read, with its own retry.
  return failed || !reachable ? 'web' : 'pending'
}
