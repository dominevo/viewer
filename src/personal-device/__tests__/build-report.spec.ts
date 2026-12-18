import { describe, expect, it } from 'vitest'
import { buildReport, MAX_FIX_AGE_MS, type RawFix, type RawReadings } from '../build-report.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const NOW = 1_800_000_000_000
const on: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7 }
const fix: RawFix = { latitude: 45.07, longitude: 7.68, accuracy: 12, heading: 90, speed: 1.5, timestamp: NOW - 5_000 }
const readings: RawReadings = {
  takenAt: NOW,
  location: fix,
  batteryLevel: 0.456,
  charging: true,
  linkType: 'wifi',
  ssid: 'Casa',
  appState: 'background',
}
const build = (settings: PersonalDeviceSettings, r: RawReadings) => buildReport({ deviceId: 7, installationId: 'inst', settings, readings: r })

describe('buildReport', () => {
  it('stamps at with the time the readings were taken and keeps the fix time', () => {
    const { report } = build(on, readings)
    expect(report?.at).toBe(NOW)
    expect(report?.locations?.[0]?.fixAt).toBe(NOW - 5_000)
    expect(report?.battery).toEqual({ level: 46, charging: true })
    expect(report?.network).toEqual({ type: 'wifi', ssid: 'Casa' })
  })

  it('never sends a fake fix: (0,0), out of range, NaN, mocked and missing are left out', () => {
    for (const bad of [
      { ...fix, latitude: 0, longitude: 0 },
      { ...fix, latitude: 91 },
      { ...fix, longitude: Number.NaN },
      { ...fix, mocked: true },
    ]) {
      const built = build(on, { ...readings, location: bad })
      expect(built.report?.locations).toBeUndefined()
      expect(built.skipped).toContain('location-invalid')
    }
    expect(build(on, { ...readings, location: null }).skipped).toContain('location-missing')
  })

  it('does not send a stale fix as fresh', () => {
    const built = build(on, { ...readings, location: { ...fix, timestamp: NOW - MAX_FIX_AGE_MS - 1 } })
    expect(built.report?.locations).toBeUndefined()
    expect(built.skipped).toContain('location-stale')
  })

  it('omits negative heading, speed and accuracy instead of zeroing them', () => {
    const { report } = build(on, { ...readings, location: { ...fix, heading: -1, speed: -1, accuracy: -1 } })
    expect(report?.locations).toEqual([{ latitude: 45.07, longitude: 7.68, fixAt: NOW - 5_000 }])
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
