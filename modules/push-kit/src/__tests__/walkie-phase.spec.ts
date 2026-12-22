import { describe, expect, it, vi } from 'vitest'

// A binary WITH the walkie module whose native side has no getter: it must read as "cannot say", never throw.
vi.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'PushKitWalkie' ? {} : null),
  requireNativeModule: () => {
    throw new Error('no native module')
  },
}))

import { currentWalkiePhase } from '../index'

describe('currentWalkiePhase', () => {
  it('is null on a binary whose walkie module predates the getter', () => {
    expect(currentWalkiePhase()).toBeNull()
  })
})
