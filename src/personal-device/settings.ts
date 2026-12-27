/**
 * What this phone is allowed to tell ONE hub about itself (planning#946).
 *
 * Per hub, on the phone: the operator's choices are made for the hub they are signed in to, and a second hub has
 * its own device record and its own switches. Pure shapes and parsing here; the store that persists them is
 * `settings-store.ts`.
 */

/** The document's key, one per hub (`scopedStorageKey`). */
export const SETTINGS_STORAGE_KEY = 'dominevo.v2.personal-device'

/** Minutes between reports; `move` = whenever the phone has moved a meaningful distance. */
export const FIXED_CADENCES_MIN = [5, 15, 30] as const
export type FixedCadenceMin = (typeof FIXED_CADENCES_MIN)[number]
export type ReportCadence = 'move' | FixedCadenceMin

export interface PersonalDeviceSettings {
  /** Master switch: nothing is read or sent while it is off. */
  readonly enabled: boolean
  /**
   * The phone's permission decides whether the position is sent. `false` = nothing goes whatever the phone allows: the
   * person had turned "Position" off, in a version that had that switch, and has not said yes since.
   */
  readonly location: boolean
  /** They were asked about that `false` (`position-consent.ts`): it is not asked again. */
  readonly locationAsked: boolean
  readonly battery: boolean
  readonly network: boolean
  /** Wi-Fi name: rides on the location permission (it is only readable with it). */
  readonly wifiName: boolean
  readonly appState: boolean
  /** Optional readings: off until the operator turns them on. */
  readonly steps: boolean
  readonly barometer: boolean
  readonly ambientLight: boolean
  readonly freeStorage: boolean
  readonly cadence: ReportCadence
  /** Ms epoch until which nothing is sent; null = not paused. */
  readonly pausedUntil: number | null
  /** The hub's id for this phone; null until it registered. */
  readonly deviceId: number | null
  /** The name the operator confirmed on the first-run screen. */
  readonly deviceName: string
  /** The first-run flow ran to its end (or was left) for this hub: it is not shown again. */
  readonly setupDone: boolean
  /** Ms epoch of the last report the hub ACCEPTED, and of the last one tried (the hub's spacing counts attempts). */
  readonly lastAcceptedAt: number | null
  readonly lastAttemptAt: number | null
}

export const DEFAULT_SETTINGS: PersonalDeviceSettings = {
  enabled: false,
  location: true,
  locationAsked: false,
  battery: true,
  network: true,
  wifiName: true,
  appState: true,
  steps: false,
  barometer: false,
  ambientLight: false,
  freeStorage: false,
  cadence: 'move',
  pausedUntil: null,
  deviceId: null,
  deviceName: '',
  setupDone: false,
  lastAcceptedAt: null,
  lastAttemptAt: null,
}

function bool(raw: object, key: keyof PersonalDeviceSettings): boolean {
  const value: unknown = Reflect.get(raw, key)
  const fallback = DEFAULT_SETTINGS[key]
  return typeof value === 'boolean' ? value : fallback === true
}

function epoch(raw: object, key: keyof PersonalDeviceSettings): number | null {
  const value: unknown = Reflect.get(raw, key)
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

export function isCadence(value: unknown): value is ReportCadence {
  return value === 'move' || FIXED_CADENCES_MIN.some((m) => m === value)
}

/** A stored document back into settings: anything else unreadable falls back to the default for that field. */
export function parseSettings(raw: unknown): PersonalDeviceSettings {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_SETTINGS
  const cadence: unknown = Reflect.get(raw, 'cadence')
  const deviceId: unknown = Reflect.get(raw, 'deviceId')
  const name: unknown = Reflect.get(raw, 'deviceName')
  const location: unknown = Reflect.get(raw, 'location')
  return {
    enabled: bool(raw, 'enabled'),
    // Only a missing value is the untouched default: one that makes no sense is not a yes.
    location: location === undefined || location === true,
    locationAsked: bool(raw, 'locationAsked'),
    battery: bool(raw, 'battery'),
    network: bool(raw, 'network'),
    wifiName: bool(raw, 'wifiName'),
    appState: bool(raw, 'appState'),
    steps: bool(raw, 'steps'),
    barometer: bool(raw, 'barometer'),
    ambientLight: bool(raw, 'ambientLight'),
    freeStorage: bool(raw, 'freeStorage'),
    cadence: isCadence(cadence) ? cadence : 'move',
    pausedUntil: epoch(raw, 'pausedUntil'),
    deviceId: typeof deviceId === 'number' && Number.isInteger(deviceId) && deviceId > 0 ? deviceId : null,
    deviceName: typeof name === 'string' ? name : '',
    setupDone: bool(raw, 'setupDone'),
    lastAcceptedAt: epoch(raw, 'lastAcceptedAt'),
    lastAttemptAt: epoch(raw, 'lastAttemptAt'),
  }
}

/** A device that reports, whose person had turned the position off and was not asked about it yet. */
export function needsPositionAnswer(settings: Pick<PersonalDeviceSettings, 'enabled' | 'deviceId' | 'location' | 'locationAsked'>): boolean {
  return settings.enabled && settings.deviceId !== null && !settings.location && !settings.locationAsked
}
