/**
 * What kind of hardware this is — detected, never picked (planning#946).
 *
 * `expo-device`'s class is the first answer; an e-reader runs Android and calls itself a tablet, so the maker
 * decides that one; a watch runs an OS this app does not, so `watch` is answered only when the OS says so.
 */
import type { CapInput } from '../data/cap-types.js'

export type PersonalDeviceKind = CapInput<'personalDeviceApp', 'register'>['kind']

/** `expo-device`'s `DeviceType`, by value (0 unknown, 1 phone, 2 tablet, 3 desktop, 4 TV). */
export const DEVICE_CLASS = { unknown: 0, phone: 1, tablet: 2, desktop: 3, tv: 4 } as const

export interface DeviceFacts {
  readonly deviceClass: number | null
  readonly manufacturer: string | null
  readonly osName: string | null
  /** iPad idiom (iOS reports it without a device class on some simulators). */
  readonly isPad: boolean
}

/** Makers whose Android devices are e-readers. */
const E_READER_MAKERS = /onyx|boox|kobo|remarkable|pocketbook|bigme|hisense\s*reader|kindle/i
const WATCH_OS = /watchos|wear\s*os/i

export function detectDeviceKind(facts: DeviceFacts): PersonalDeviceKind {
  if (facts.osName !== null && WATCH_OS.test(facts.osName)) return 'watch'
  if (facts.manufacturer !== null && E_READER_MAKERS.test(facts.manufacturer)) return 'e-reader'
  if (facts.isPad || facts.deviceClass === DEVICE_CLASS.tablet) return 'tablet'
  if (facts.deviceClass === DEVICE_CLASS.phone) return 'phone'
  return 'other'
}
