/** The two-step setup's state logic: what each permission row shows and what step 2 locks (planning#1098). */
import { describe, expect, it } from 'vitest'
import en from '../../../locales/en.json'
import type { LocationPermissionState } from '../permission-state.js'
import { locationLockReason, locationRequestView, locationSettingAfterPermissions, notificationsRequestView, type PermissionRequestView } from '../setup-flow.js'

const ALL_STATES: readonly LocationPermissionState[] = ['unsupported', 'undetermined', 'refused', 'services-off', 'while-using', 'approximate', 'always']

function resolves(key: string): boolean {
  let node: unknown = en
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return false
    node = Reflect.get(node, part)
  }
  return typeof node === 'string' && node.length > 0
}

/** The rule the screen relies on: a button exists exactly when the request is not granted, a result exactly when it is. */
function consistent(view: PermissionRequestView): boolean {
  return view.status === 'granted' ? view.action === null && view.resultKey !== null : view.action !== null && view.resultKey === null
}

describe('locationRequestView', () => {
  it('draws no row where the phone has no location', () => {
    expect(locationRequestView('unsupported', true)).toBeNull()
  })

  it('asks while the phone has not been asked', () => {
    expect(locationRequestView('undetermined', true)).toMatchObject({ status: 'pending', action: 'request' })
  })

  it('shows every grant as done, with its own result and nothing to press', () => {
    const results = (['always', 'while-using', 'approximate'] as const).map((state) => locationRequestView(state, true))
    expect(results.map((r) => r?.status)).toEqual(['granted', 'granted', 'granted'])
    expect(results.map((r) => r?.action)).toEqual([null, null, null])
    expect(new Set(results.map((r) => r?.resultKey)).size).toBe(3)
  })

  it('a refusal is not a grant: it asks again while the phone still would, else points at the phone settings', () => {
    expect(locationRequestView('refused', true)).toMatchObject({ status: 'refused', action: 'request' })
    expect(locationRequestView('refused', false)).toMatchObject({ status: 'refused', action: 'open-settings' })
    expect(locationRequestView('services-off', true)).toMatchObject({ status: 'refused', action: 'open-settings' })
  })

  it('never shows a button on a granted row nor a result on an open one, and every key exists', () => {
    for (const state of ALL_STATES) {
      for (const canAskAgain of [true, false]) {
        const view = locationRequestView(state, canAskAgain)
        if (view === null) continue
        expect(consistent(view), state).toBe(true)
        expect(resolves(view.descriptionKey), view.descriptionKey).toBe(true)
        if (view.resultKey !== null) expect(resolves(view.resultKey), view.resultKey).toBe(true)
      }
    }
  })
})

describe('notificationsRequestView', () => {
  it('is done only when the phone allowed it AND the app has it on', () => {
    expect(notificationsRequestView('granted', true)).toMatchObject({ status: 'granted', action: null })
    expect(notificationsRequestView('granted', false)).toMatchObject({ status: 'pending', action: 'request' })
    expect(notificationsRequestView('undetermined', false)).toMatchObject({ status: 'pending', action: 'request' })
  })

  it('a refusal points at the phone settings, whatever the local flag says', () => {
    expect(notificationsRequestView('denied', true)).toMatchObject({ status: 'refused', action: 'open-settings' })
    expect(notificationsRequestView('denied', false)).toMatchObject({ status: 'refused', action: 'open-settings' })
  })

  it('keeps the button / result rule and names existing keys', () => {
    for (const permission of ['undetermined', 'granted', 'denied'] as const) {
      for (const enabled of [true, false]) {
        const view = notificationsRequestView(permission, enabled)
        expect(consistent(view), `${permission}/${String(enabled)}`).toBe(true)
        expect(resolves(view.descriptionKey), view.descriptionKey).toBe(true)
      }
    }
  })
})

describe('leaving step 1', () => {
  it('turns the location switch on only when a position can be read', () => {
    expect(ALL_STATES.filter(locationSettingAfterPermissions)).toEqual(['while-using', 'approximate', 'always'])
  })
})

describe('locationLockReason', () => {
  it('locks the location switch of step 2 exactly when the permission is missing, each with its own reason', () => {
    const locked = ALL_STATES.filter((state) => locationLockReason(state) !== null)
    expect(locked).toEqual(['undetermined', 'refused', 'services-off'])
    expect(new Set(locked.map(locationLockReason)).size).toBe(3)
    for (const state of locked) expect(resolves(locationLockReason(state) ?? ''), state).toBe(true)
  })

  it('a locked switch and a switch turned on never coexist', () => {
    for (const state of ALL_STATES) expect(locationLockReason(state) !== null && locationSettingAfterPermissions(state), state).toBe(false)
  })
})
