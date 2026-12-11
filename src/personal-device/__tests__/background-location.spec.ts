import { describe, expect, it } from 'vitest'
import {
  MAX_REGIONS,
  MIN_REGION_RADIUS_M,
  planBackgroundDelivery,
  regionsFor,
  resolveBackgroundLocation,
  type PlaceCircle,
} from '../background-location.js'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { DEFAULT_SETTINGS, parseSettings, type PersonalDeviceSettings } from '../settings.js'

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

describe('planBackgroundDelivery: the switch is the gate', () => {
  it('runs both sources only with the switch ON and the OS "Always"', () => {
    expect(planBackgroundDelivery({ ...reporting, backgroundLocation: true }, ALWAYS, 1)).toEqual({ updates: true, regions: true })
  })
  it('runs nothing with the switch off, even with Always granted', () => {
    expect(planBackgroundDelivery({ ...reporting, backgroundLocation: false }, ALWAYS, 1)).toEqual({ updates: false, regions: false })
    expect(planBackgroundDelivery({ ...reporting, backgroundLocation: null }, ALWAYS, 1)).toEqual({ updates: false, regions: false })
  })
  it('runs nothing with the switch on but only "While using", or while paused', () => {
    expect(planBackgroundDelivery({ ...reporting, backgroundLocation: true }, WHILE_USING, 1).updates).toBe(false)
    expect(planBackgroundDelivery({ ...reporting, backgroundLocation: true, pausedUntil: 10 }, ALWAYS, 1).updates).toBe(false)
  })
})

describe('resolveBackgroundLocation: an older install keeps what it had', () => {
  it('turns ON where Always was granted and the report was running', () => {
    expect(resolveBackgroundLocation(reporting, ALWAYS)).toBe(true)
  })
  it('turns OFF for While using, for a fresh install and for a report that was off', () => {
    expect(resolveBackgroundLocation(reporting, WHILE_USING)).toBe(false)
    expect(resolveBackgroundLocation(DEFAULT_SETTINGS, ALWAYS)).toBe(false)
    expect(resolveBackgroundLocation({ ...reporting, location: false }, ALWAYS)).toBe(false)
  })
  it('stays undecided until the phone has answered, and never overrides a choice', () => {
    expect(resolveBackgroundLocation(reporting, null)).toBeNull()
    expect(resolveBackgroundLocation({ ...reporting, backgroundLocation: false }, ALWAYS)).toBe(false)
  })
  it('reads a document written before the switch as undecided, not as off', () => {
    const { backgroundLocation: _omitted, ...legacy } = { ...reporting }
    expect(parseSettings(legacy).backgroundLocation).toBeNull()
    expect(parseSettings({ ...legacy, backgroundLocation: false }).backgroundLocation).toBe(false)
    expect(parseSettings({ ...legacy, backgroundLocation: true }).backgroundLocation).toBe(true)
    expect(DEFAULT_SETTINGS.backgroundLocation).toBeNull()
  })
})
