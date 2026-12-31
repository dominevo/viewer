import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 }, PermissionsAndroid: {} }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('../registration/runtime.js', () => ({ revokeAllDoorbellCalls: vi.fn(), syncPushRegistration: vi.fn() }))

import { doorbellCallsView, type DoorbellCallsFacts } from '../doorbell-calls.js'

const ready = { reason: 'ok', notificationsAllowed: true, fullScreenAllowed: true } as const
const facts: DoorbellCallsFacts = { enabled: false, readiness: ready, isDenied: false, outcome: null, isRegistered: false }

describe('the doorbell calls row', () => {
  it('is off until switched on, and a phone never asked is not said to be blocked', () => {
    expect(doorbellCallsView(facts)).toEqual({ kind: 'off' })
    expect(doorbellCallsView({ ...facts, readiness: { ...ready, notificationsAllowed: false } })).toEqual({ kind: 'off' })
  })

  it('says blocked once refused, or when a switched-on phone lost the permission', () => {
    const readiness = { ...ready, notificationsAllowed: false }
    expect(doorbellCallsView({ ...facts, readiness, isDenied: true }).kind).toBe('notifications-blocked')
    expect(doorbellCallsView({ ...facts, readiness, enabled: true }).kind).toBe('notifications-blocked')
  })

  it('names what the phone, then the hub, stands in the way with', () => {
    expect(doorbellCallsView({ ...facts, readiness: { ...ready, reason: 'no-google-services' } })).toEqual({ kind: 'blocked', reason: 'no-google-services' })
    expect(doorbellCallsView({ ...facts, enabled: true, outcome: 'hub-not-supported' })).toEqual({ kind: 'blocked', reason: 'hub-not-supported' })
  })

  it('is pending until the hub holds the phone', () => {
    expect(doorbellCallsView({ ...facts, enabled: true }).kind).toBe('pending')
    expect(doorbellCallsView({ ...facts, enabled: true, outcome: 'ok', isRegistered: true }).kind).toBe('on')
  })
})
