import { describe, expect, it } from 'vitest'
import { readNativeAvailability, loadLocation, loadSensors, loadTaskManager, personalDeviceSupported, personalDeviceSupportedOn, sensorSupportOn, type NativeAvailability } from '../native.js'

const all: NativeAvailability = { os: 'ios', location: true, taskManager: true, network: true, sensors: true, netInfo: true }

describe('a binary without the native modules', () => {
  it('loads nothing and hides the feature instead of crashing (OTA onto an older binary)', () => {
    expect(loadLocation()).toBeNull()
    expect(loadTaskManager()).toBeNull()
    expect(loadSensors()).toBeNull()
    expect(personalDeviceSupported()).toBe(false)
  })

  it('needs location and the task manager on a phone', () => {
    expect(personalDeviceSupportedOn(all)).toBe(true)
    expect(personalDeviceSupportedOn({ ...all, location: false })).toBe(false)
    expect(personalDeviceSupportedOn({ ...all, taskManager: false })).toBe(false)
    expect(personalDeviceSupportedOn({ ...all, os: 'web' })).toBe(false)
  })

  it('offers each optional sensor only where it exists', () => {
    expect(sensorSupportOn(all)).toMatchObject({ steps: true, ambientLight: false, barometer: true })
    expect(sensorSupportOn({ ...all, os: 'android' })).toMatchObject({ steps: false, ambientLight: true })
    expect(sensorSupportOn({ ...all, sensors: false })).toMatchObject({ steps: false, barometer: false, ambientLight: false })
    expect(sensorSupportOn({ ...all, netInfo: false }).wifiName).toBe(false)
  })
})

describe('readNativeAvailability', () => {
  const present = { location: () => ({}), locationNext: () => ({}), taskManager: () => ({}), network: () => ({}), sensors: () => ({}), netInfo: () => ({}) }

  it('needs BOTH expo-location and expo-location/next: one without the other hides the feature', () => {
    expect(readNativeAvailability(present).location).toBe(true)
    const noNext = readNativeAvailability({ ...present, locationNext: () => null })
    expect(noNext.location).toBe(false)
    expect(personalDeviceSupportedOn({ ...noNext, os: 'ios' })).toBe(false)
    expect(readNativeAvailability({ ...present, location: () => null }).location).toBe(false)
  })
})
