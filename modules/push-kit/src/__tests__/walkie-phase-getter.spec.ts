import { describe, expect, it, vi } from 'vitest'

vi.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'PushKitWalkie' ? { currentWalkiePhase: () => 'receiving' } : null),
  requireNativeModule: () => {
    throw new Error('no native module')
  },
}))

import { currentWalkiePhase } from '../index'

describe('currentWalkiePhase with the getter', () => {
  it('returns the native phase name', () => {
    expect(currentWalkiePhase()).toBe('receiving')
  })
})
