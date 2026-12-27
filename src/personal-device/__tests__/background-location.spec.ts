import { describe, expect, it } from 'vitest'
import {
  MAX_REGIONS,
  MIN_REGION_RADIUS_M,
  planBackgroundDelivery,
  regionsFor,
  type PlaceCircle,
} from '../background-location.js'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const ALWAYS: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const WHILE_USING: LocationPermissionSnapshot = { ...ALWAYS, background: false }
const reporting: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 7, setupDone: true }

function place(i: number, lat = 45 + i * 0.01): PlaceCircle {
  return { id: `p${i}`, latitude: lat, longitude: 9, radiusM: 150 }
}

describe('regionsFor: at most 20, nearest first', () => {
  it('keeps the 20 nearest of 30 places and counts the dropped ones', () => {
    // p0 is the farthest from the origin (lat 45.30), p29 the nearest
    const places = Array.from({ length: 30 }, (_, i) => place(i, 45.3 - i * 0.01))
    const { regions, dropped } = regionsFor(places, { latitude: 45, longitude: 9 })
    expect(regions).toHaveLength(MAX_REGIONS)
    expect(dropped).toBe(10)
    expect(regions[0]?.identifier).toBe('p29')
    expect(regions.map((r) => r.identifier)).not.toContain('p0')
    expect(regions.map((r) => r.identifier)).toContain('p10')
  })

  it('keeps the hub order when the phone has no position yet, still capped', () => {
    const { regions } = regionsFor(Array.from({ length: 25 }, (_, i) => place(i)), null)
    expect(regions.map((r) => r.identifier)).toEqual(Array.from({ length: 20 }, (_, i) => `p${i}`))
  })

  it('never sends a region the OS would not report reliably, and drops an impossible place', () => {
    const { regions } = regionsFor([{ id: 'small', latitude: 45, longitude: 9, radiusM: 50 }, { id: 'bad', latitude: 95, longitude: 9, radiusM: 200 }], null)
    expect(regions).toHaveLength(1)
    expect(regions[0]).toMatchObject({ identifier: 'small', radius: MIN_REGION_RADIUS_M, notifyOnEnter: true, notifyOnExit: true })
  })
})

describe('planBackgroundDelivery: the phone decides', () => {
  it('runs both sources with "Always", and nothing with less', () => {
    expect(planBackgroundDelivery(reporting, ALWAYS, 1)).toEqual({ updates: true, regions: true })
    expect(planBackgroundDelivery(reporting, WHILE_USING, 1)).toEqual({ updates: false, regions: false })
  })
  it('runs nothing for a stored off, while paused, or when the device does not report', () => {
    for (const settings of [{ ...reporting, location: false }, { ...reporting, pausedUntil: 10 }, { ...reporting, enabled: false }, { ...reporting, deviceId: null }]) {
      expect(planBackgroundDelivery(settings, ALWAYS, 1)).toEqual({ updates: false, regions: false })
    }
  })
})
