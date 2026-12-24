import { describe, expect, it } from 'vitest'
import { buildFixReport, buildReport, type RawReadings } from '../build-report.js'
import type { PersonalFix } from '../fix.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const NOW = 1_800_000_000_000
const on: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7 }
const fix: PersonalFix = { latitude: 10, longitude: 20, accuracy: 12, fixAt: NOW - 5_000 }
const readings: RawReadings = {
  takenAt: NOW,
  batteryLevel: 0.456,
  charging: true,
  linkType: 'wifi',
  ssid: 'Example',
  appState: 'background',
}
const build = (settings: PersonalDeviceSettings, r: RawReadings, locations: readonly PersonalFix[] = [fix]) =>
  buildReport({ deviceId: 7, installationId: 'inst', settings, readings: r, locations, access: null })

describe('buildReport', () => {
  it('stamps at with the time the readings were taken and keeps the fix time', () => {
    const { report } = build(on, readings)
    expect(report?.at).toBe(NOW)
    expect(report?.locations?.[0]?.fixAt).toBe(NOW - 5_000)
    expect(report?.battery).toEqual({ level: 46, charging: true })
    expect(report?.network).toEqual({ type: 'wifi', ssid: 'Example' })
  })

  it('carries every position it is given, whatever its age, in the order given', () => {
    const old: PersonalFix = { ...fix, fixAt: NOW - 3 * 24 * 60 * 60 * 1000 }
    expect(build(on, readings, [old, fix]).report?.locations).toEqual([old, fix])
    const none = build(on, readings, [])
    expect(none.report?.locations).toBeUndefined()
    expect(none.skipped).toContain('location-missing')
  })

  it('says what the system allows, and leaves it out when that could not be read', () => {
    const access = { background: true, permission: 'when-in-use' } as const
    expect(buildReport({ deviceId: 7, installationId: 'inst', settings: on, readings, locations: [], access }).report?.positionAccess).toEqual(access)
    expect(build(on, readings).report).not.toHaveProperty('positionAccess')
  })

  it('positions on their own carry nothing else', () => {
    expect(buildFixReport({ deviceId: 7, installationId: 'inst', at: NOW, locations: [fix] })).toEqual({ deviceId: 7, installationId: 'inst', at: NOW, locations: [fix] })
  })

  it('respects the toggles', () => {
    const { report } = build({ ...on, location: false, battery: false, network: false, appState: false }, readings)
    expect(report).toBeNull()
  })

  it('sends the Wi-Fi name only with its own switch, on Wi-Fi, and never an unknown one', () => {
    expect(build({ ...on, wifiName: false }, readings).report?.network).toEqual({ type: 'wifi' })
    expect(build(on, { ...readings, linkType: 'cellular' }).report?.network).toEqual({ type: 'cellular' })
    expect(build(on, { ...readings, ssid: '<unknown ssid>' }).report?.network).toEqual({ type: 'wifi' })
  })

  it('leaves out an unknown battery (-1) instead of reporting 0', () => {
    const built = build(on, { ...readings, batteryLevel: -1 })
    expect(built.report?.battery).toBeUndefined()
    expect(built.skipped).toContain('battery-unknown')
  })

  it('adds optional readings only when switched on', () => {
    const extra: RawReadings = { ...readings, steps: 1234.9, pressureHpa: 1013, lux: 40, freeStorageBytes: 5e9 }
    expect(build(on, extra).report?.readings).toBeUndefined()
    const all = { ...on, steps: true, barometer: true, ambientLight: true, freeStorage: true }
    expect(build(all, extra).report?.readings).toEqual({ steps: 1234, pressure: 1013, ambientLight: 40, freeStorage: 5e9 })
  })
})
