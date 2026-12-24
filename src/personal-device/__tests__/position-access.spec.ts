import { describe, expect, it } from 'vitest'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { positionAccessOf } from '../position-access.js'

const always: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const on = { backgroundLocation: true }

describe('positionAccessOf', () => {
  it('says the switch and what the system allows now', () => {
    expect(positionAccessOf(on, always)).toEqual({ background: true, permission: 'always' })
    expect(positionAccessOf(on, { ...always, background: false })).toEqual({ background: true, permission: 'when-in-use' })
    expect(positionAccessOf({ backgroundLocation: null }, { ...always, granted: false })).toEqual({ background: false, permission: 'denied' })
    expect(positionAccessOf(on, { ...always, granted: false, asked: false })).toEqual({ background: true, permission: 'not-determined' })
  })
  it('says precise:false only for an approximate position', () => {
    expect(positionAccessOf(on, { ...always, approximate: true })).toEqual({ background: true, permission: 'always', precise: false })
  })
  it('claims nothing when the permission could not be read', () => {
    expect(positionAccessOf(on, null)).toBeNull()
  })
})
