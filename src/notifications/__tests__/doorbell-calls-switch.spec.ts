/** The switch off (planning#1756): the phone stops ringing before the pass that only tells the hub. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const steps = vi.hoisted(() => [] as string[])
vi.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 }, PermissionsAndroid: {} }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({}) }))
vi.mock('../doorbell-calls-flag.js', () => ({
  getDoorbellCallsEnabled: async () => true,
  setDoorbellCallsEnabled: async (on: boolean) => void steps.push(`flag ${String(on)}`),
}))
vi.mock('../registration/runtime.js', () => ({
  revokeAllDoorbellCalls: async () => {
    steps.push('revoke')
    if (steps.includes('relay down')) throw new Error('unreachable')
  },
  syncPushRegistration: async () => void steps.push('sync'),
}))

import { useDoorbellCalls } from '../doorbell-calls.js'

describe('switching doorbell calls off', () => {
  beforeEach(() => {
    steps.length = 0
  })

  it('writes the choice, revokes on the phone, then tells the hub', async () => {
    await useDoorbellCalls.getState().turnOff()
    expect(steps).toEqual(['flag false', 'revoke', 'sync'])
  })

  it('a revocation that fails holds neither the choice nor the pass', async () => {
    steps.push('relay down')
    await useDoorbellCalls.getState().turnOff()
    expect(steps.slice(1)).toEqual(['flag false', 'revoke', 'sync'])
  })
})
