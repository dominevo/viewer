import { describe, expect, it } from 'vitest'

import { kitPushAction, kitPushDetailKey, kitPushState, type KitPushState } from '../kit-push-status.js'
import type { HubRegistrationView } from '../notifications-row.js'
import type { NotificationPermission } from '../permission.js'

const facts = (permission: NotificationPermission, enabled: boolean, registration: HubRegistrationView, supported = true, loaded = true) => ({ supported, loaded, permission, enabled, registration })

describe('kitPushState (host API 10)', () => {
  it('maps every state', () => {
    expect(kitPushState(facts('granted', true, 'registered', false))).toBe('unsupported')
    expect(kitPushState(facts('undetermined', false, 'none'))).toBe('not-asked')
    expect(kitPushState(facts('granted', false, 'none'))).toBe('not-asked')
    expect(kitPushState(facts('denied', true, 'registered'))).toBe('denied')
    expect(kitPushState(facts('granted', true, 'none'))).toBe('registering')
    expect(kitPushState(facts('granted', true, 'registered'))).toBe('registered')
    expect(kitPushState(facts('granted', true, 'failed'))).toBe('error')
  })

  it('a permission that was not read yet is unknown, never not-asked', () => {
    expect(kitPushState(facts('undetermined', false, 'none', true, false))).toBe('unknown')
    expect(kitPushState(facts('granted', true, 'registered', true, false))).toBe('unknown')
    expect(kitPushState(facts('undetermined', false, 'none', false, false))).toBe('unsupported')
    expect(kitPushAction('unknown')).toBe('none')
    expect(kitPushDetailKey('unknown')).toBeNull()
  })

  it('a registration that is not on screen never counts for a phone the system or the person switched off', () => {
    expect(kitPushState(facts('undetermined', true, 'registered'))).toBe('not-asked')
    expect(kitPushState(facts('granted', false, 'registered'))).toBe('not-asked')
  })

  it('agrees with the Settings row: `registered` exactly when the row reads `on` with a hub registration', () => {
    const states: KitPushState[] = []
    for (const permission of ['undetermined', 'granted', 'denied'] as const) {
      for (const enabled of [true, false]) {
        for (const registration of ['registered', 'failed', 'none'] as const) states.push(kitPushState(facts(permission, enabled, registration)))
      }
    }
    expect(new Set(states)).toEqual(new Set(['not-asked', 'denied', 'registering', 'registered', 'error']))
  })

  it('names what requestPermission does in each state', () => {
    const actions: Record<KitPushState, string> = {
      unsupported: kitPushAction('unsupported'),
      unknown: kitPushAction('unknown'),
      'not-asked': kitPushAction('not-asked'),
      denied: kitPushAction('denied'),
      registering: kitPushAction('registering'),
      registered: kitPushAction('registered'),
      error: kitPushAction('error'),
    }
    expect(actions).toEqual({ unsupported: 'none', unknown: 'none', 'not-asked': 'permission-screen', denied: 'permission-screen', registering: 'register', registered: 'none', error: 'register' })
  })

  it('explains the states that need it, and none else', () => {
    expect(kitPushDetailKey('not-asked')).toBe('v2.notifications.rowOff')
    expect(kitPushDetailKey('denied')).toBe('v2.notifications.rowDenied')
    expect(kitPushDetailKey('registering')).toBe('v2.notifications.rowUnregistered')
    for (const quiet of ['registered', 'unsupported', 'error', 'unknown'] as const) expect(kitPushDetailKey(quiet)).toBeNull()
  })
})
