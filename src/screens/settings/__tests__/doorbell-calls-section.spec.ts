/**
 * @vitest-environment node
 *
 * The doorbell calls switch on a phone that cannot do it (planning#1756): shown off and disabled, the choice kept.
 */
import { describe, expect, it, vi } from 'vitest'

import { doorbellCallsSwitch, type DoorbellCallsView } from '../../../notifications/doorbell-calls.js'

vi.mock('../../../notifications/registration/runtime.js', () => ({ revokeAllDoorbellCalls: vi.fn(), syncPushRegistration: vi.fn() }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

describe('the doorbell calls switch', () => {
  it.each(['not-supported', 'no-secure-hardware', 'no-google-services'] as const)('%s: off and disabled, though the person chose it', (reason) => {
    expect(doorbellCallsSwitch(true, { kind: 'blocked', reason })).toEqual({ value: false, isDisabled: true })
  })

  it.each(['hub-not-supported', 'not-configured', 'unreachable', 'refused'] as const)('%s is not the phone: the choice shows and can be changed', (reason) => {
    expect(doorbellCallsSwitch(true, { kind: 'blocked', reason })).toEqual({ value: true, isDisabled: false })
  })

  it('keeps the other states as they were', () => {
    const view = (kind: 'on' | 'off' | 'pending' | 'notifications-blocked'): DoorbellCallsView => ({ kind })
    expect(doorbellCallsSwitch(true, view('on'))).toEqual({ value: true, isDisabled: false })
    expect(doorbellCallsSwitch(false, view('off'))).toEqual({ value: false, isDisabled: false })
    expect(doorbellCallsSwitch(true, view('notifications-blocked'))).toEqual({ value: false, isDisabled: false })
    expect(doorbellCallsSwitch(null, view('off'))).toEqual({ value: false, isDisabled: true })
  })
})
