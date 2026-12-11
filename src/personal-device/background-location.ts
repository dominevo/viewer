/**
 * What the phone does while the app is closed (planning#1120).
 *
 * Default: nothing — a position is sent while the app is open ("While using"). The operator's switch "Position with
 * the app closed" (`backgroundLocation`) is the ONLY thing that asks the OS for "Always" and starts background
 * work, and that work is deliberately small: the OS's low-power movement updates (no continuous GPS) plus
 * enter/exit monitoring of the hub's places. Pure here; the native calls live in `runtime.ts`.
 */
import { canReadLocationInBackground, type LocationPermissionSnapshot } from './permission-state.js'
import { isPaused } from './cadence.js'
import type { PersonalDeviceSettings } from './settings.js'

/** The most regions iOS lets one app monitor; Android's cap is higher, one number keeps the two alike. */
export const MAX_REGIONS = 20
/** iOS does not report a region smaller than this reliably. */
export const MIN_REGION_RADIUS_M = 100

/** A place as the hub lists it, reduced to what monitoring needs. */
export interface PlaceCircle {
  readonly id: string
  readonly latitude: number
  readonly longitude: number
  readonly radiusM: number
}

/** The shape `Location.startGeofencingAsync` takes. */
export interface MonitoredRegion {
  readonly identifier: string
  readonly latitude: number
  readonly longitude: number
  readonly radius: number
  readonly notifyOnEnter: true
  readonly notifyOnExit: true
}

export interface Origin {
  readonly latitude: number
  readonly longitude: number
}

const EARTH_RADIUS_M = 6_371_000

/** Great-circle distance in metres (haversine); enough to order places, not to survey them. */
export function distanceM(a: Origin, b: Origin): number {
  const rad = Math.PI / 180
  const dLat = (b.latitude - a.latitude) * rad
  const dLon = (b.longitude - a.longitude) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

function validPlace(place: PlaceCircle): boolean {
  return (
    Number.isFinite(place.latitude) &&
    Number.isFinite(place.longitude) &&
    Math.abs(place.latitude) <= 90 &&
    Math.abs(place.longitude) <= 180 &&
    Number.isFinite(place.radiusM)
  )
}

/**
 * The places to monitor: at most {@link MAX_REGIONS}, nearest to `origin` first. Without an origin the hub's own
 * order is kept (the cap still applies). `dropped` is how many did not fit, so the caller can log it.
 */
export function regionsFor(
  places: readonly PlaceCircle[],
  origin: Origin | null,
  max: number = MAX_REGIONS,
): { readonly regions: readonly MonitoredRegion[]; readonly dropped: number } {
  const usable = places.filter(validPlace)
  const ordered = origin === null ? usable : [...usable].sort((a, b) => distanceM(origin, a) - distanceM(origin, b))
  const kept = ordered.slice(0, max)
  return {
    regions: kept.map((p) => ({
      identifier: p.id,
      latitude: p.latitude,
      longitude: p.longitude,
      radius: Math.max(p.radiusM, MIN_REGION_RADIUS_M),
      notifyOnEnter: true,
      notifyOnExit: true,
    })),
    dropped: usable.length - kept.length,
  }
}

/** A stable key of a region list: re-registering the same list is skipped. */
export function regionsKey(regions: readonly MonitoredRegion[]): string {
  return regions.map((r) => `${r.identifier}:${r.latitude}:${r.longitude}:${r.radius}`).join('|')
}

export interface DeliveryPlan {
  /** Low-power movement updates should run. */
  readonly updates: boolean
  /** Enter/exit monitoring of the hub's places should run. */
  readonly regions: boolean
}

/**
 * Which background work the settings and the permission call for. Everything needs the report to be on and the
 * switch ON AND the OS "Always" grant: with the switch off nothing runs while the app is closed, whatever the OS
 * granted earlier.
 */
export function planBackgroundDelivery(
  settings: PersonalDeviceSettings,
  snapshot: LocationPermissionSnapshot | null,
  now: number,
): DeliveryPlan {
  const on =
    settings.enabled &&
    settings.location &&
    settings.backgroundLocation === true &&
    settings.deviceId !== null &&
    !isPaused(settings, now) &&
    canReadLocationInBackground(snapshot)
  return { updates: on, regions: on }
}

/**
 * The value of the switch for a document that never had one. A phone that already had "Always" and was reporting
 * keeps reporting with the app closed (the switch is turned ON, so nothing silently stops); everything else —
 * a fresh install, a phone with "While using" — is OFF. `null` = leave it undecided (the phone has not answered).
 */
export function resolveBackgroundLocation(
  settings: PersonalDeviceSettings,
  snapshot: LocationPermissionSnapshot | null,
): boolean | null {
  if (settings.backgroundLocation !== null) return settings.backgroundLocation
  if (snapshot === null) return null
  const wasRunning = settings.enabled && settings.location && settings.deviceId !== null && canReadLocationInBackground(snapshot)
  return wasRunning
}
