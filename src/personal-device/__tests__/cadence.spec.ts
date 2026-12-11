import { describe, expect, it } from 'vitest'
import { BACKGROUND_HEARTBEAT_MS, FOREGROUND_MIN_GAP_MS, HUB_MIN_REPORT_SPACING_MS, PAUSE_MS, isPaused, pauseRemainingMs, pauseUntil, reportGate } from '../cadence.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from '../settings.js'

const NOW = 1_800_000_000_000
const base: PersonalDeviceSettings = { ...DEFAULT_SETTINGS, enabled: true, deviceId: 3 }

describe('reportGate', () => {
  it('refuses when off, unregistered or paused', () => {
    expect(reportGate({ ...base, enabled: false }, NOW, 'location-update')).toEqual({ send: false, reason: 'disabled' })
    expect(reportGate({ ...base, deviceId: null }, NOW, 'location-update')).toEqual({ send: false, reason: 'no-device' })
    expect(reportGate({ ...base, pausedUntil: NOW + 1 }, NOW, 'location-update')).toEqual({ send: false, reason: 'paused' })
  })

  it('pause lasts one hour and ends by itself', () => {
    expect(pauseUntil(NOW)).toBe(NOW + PAUSE_MS)
    const paused = { ...base, pausedUntil: pauseUntil(NOW) }
    expect(isPaused(paused, NOW + PAUSE_MS - 1)).toBe(true)
    expect(isPaused(paused, NOW + PAUSE_MS)).toBe(false)
    expect(pauseRemainingMs(paused, NOW + 1000)).toBe(PAUSE_MS - 1000)
    expect(reportGate(paused, NOW + PAUSE_MS, 'location-update')).toEqual({ send: true })
  })

  it('keeps the hub minimum spacing between two attempts', () => {
    const s = { ...base, lastAttemptAt: NOW - HUB_MIN_REPORT_SPACING_MS + 1 }
    expect(reportGate(s, NOW, 'location-update')).toEqual({ send: false, reason: 'spacing' })
    expect(reportGate({ ...s, lastAttemptAt: NOW - HUB_MIN_REPORT_SPACING_MS }, NOW, 'location-update')).toEqual({ send: true })
  })

  it('"when you move" sends every position update but throttles foreground and heartbeat', () => {
    const recent = { ...base, lastAcceptedAt: NOW - 30_000 }
    expect(reportGate(recent, NOW, 'location-update')).toEqual({ send: true })
    expect(reportGate(recent, NOW, 'foreground')).toEqual({ send: false, reason: 'cadence' })
    expect(reportGate({ ...base, lastAcceptedAt: NOW - FOREGROUND_MIN_GAP_MS }, NOW, 'foreground')).toEqual({ send: true })
    expect(reportGate({ ...base, lastAcceptedAt: NOW - BACKGROUND_HEARTBEAT_MS + 1 }, NOW, 'background-task')).toEqual({ send: false, reason: 'cadence' })
  })

  it('a fixed cadence spaces every trigger by that many minutes, except the first-run send', () => {
    const s: PersonalDeviceSettings = { ...base, cadence: 15, lastAcceptedAt: NOW - 14 * 60_000 }
    expect(reportGate(s, NOW, 'location-update')).toEqual({ send: false, reason: 'cadence' })
    expect(reportGate(s, NOW, 'setup')).toEqual({ send: true })
    // crossing a place is the arrive/leave moment: not held back by the cadence (the hub's own spacing still is)
    expect(reportGate(s, NOW, 'region')).toEqual({ send: true })
    expect(reportGate({ ...s, lastAcceptedAt: NOW - 15 * 60_000 }, NOW, 'location-update')).toEqual({ send: true })
  })
})
