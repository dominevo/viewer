/**
 * The one line under the "Report this device" switch: what the phone is doing for the hub right now.
 */
import { isPaused } from './cadence.js'
import type { PersonalDeviceSettings } from './settings.js'

export type DeviceStatus =
  | { readonly kind: 'off' }
  | { readonly kind: 'paused'; readonly until: number }
  | { readonly kind: 'never' }
  | { readonly kind: 'reported'; readonly at: number }

export function deviceStatus(settings: PersonalDeviceSettings, now: number): DeviceStatus {
  if (!settings.enabled || settings.deviceId === null) return { kind: 'off' }
  if (isPaused(settings, now) && settings.pausedUntil !== null) return { kind: 'paused', until: settings.pausedUntil }
  return settings.lastAcceptedAt === null ? { kind: 'never' } : { kind: 'reported', at: settings.lastAcceptedAt }
}

/** When a report was taken, in the app's language: the time today, the date and time on another day. */
export function agoLabel(at: number, now: number, locale: string): string {
  const date = new Date(at)
  const sameDay = new Date(now).toDateString() === date.toDateString()
  return sameDay
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** How many optional and default readings are switched on, for the "Sensors" row. */
export function enabledSensorCount(settings: PersonalDeviceSettings): number {
  const flags = [
    settings.location,
    settings.battery,
    settings.network,
    settings.appState,
    settings.steps,
    settings.barometer,
    settings.ambientLight,
    settings.freeStorage,
  ]
  return flags.filter(Boolean).length
}
