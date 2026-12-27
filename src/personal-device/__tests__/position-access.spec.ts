import { describe, expect, it } from 'vitest'
import type { LocationPermissionSnapshot } from '../permission-state.js'
import { positionAccessOf, positionVerdict } from '../position-access.js'

const always: LocationPermissionSnapshot = { granted: true, asked: true, canAskAgain: true, background: true, approximate: false, servicesEnabled: true }
const whileUsing: LocationPermissionSnapshot = { ...always, background: false }
const never: LocationPermissionSnapshot = { ...whileUsing, granted: false }
const on = { location: true }
const off = { location: false }

describe('positionVerdict: the phone decides, a stored off comes first', () => {
  it('Always sends, also with the app closed', () => {
    expect([positionVerdict(on, always, false), positionVerdict(on, always, true)]).toEqual(['send', 'send'])
  })
  it('While using sends only with the app open', () => {
    expect([positionVerdict(on, whileUsing, false), positionVerdict(on, whileUsing, true)]).toEqual(['send', 'nothing'])
  })
  it('Never, or not asked yet, sends nothing', () => {
    for (const snapshot of [never, { ...never, asked: false }]) expect(positionVerdict(on, snapshot, false)).toBe('nothing')
  })
  it('a stored off sends nothing whatever the phone allows, and also when it does not answer', () => {
    for (const snapshot of [always, whileUsing, never, null]) expect(positionVerdict(off, snapshot, false)).toBe('nothing')
  })
  it('a phone that does not answer is unknown, which is not a yes', () => {
    expect(positionVerdict(on, null, false)).toBe('unknown')
  })
})

describe('positionAccessOf', () => {
  it('says "in the background" only with Always and a position that is sent', () => {
    expect(positionAccessOf(on, always)).toEqual({ background: true, permission: 'always' })
    expect(positionAccessOf(on, whileUsing)).toEqual({ background: false, permission: 'when-in-use' })
    expect(positionAccessOf(on, never)).toEqual({ background: false, permission: 'denied' })
    expect(positionAccessOf(on, { ...never, asked: false })).toEqual({ background: false, permission: 'not-determined' })
  })
  it('"Not now" is told as not sent, never as sending', () => {
    expect(positionAccessOf(off, always)).toEqual({ background: false, permission: 'always', sent: false })
    expect(positionAccessOf(off, whileUsing)).toEqual({ background: false, permission: 'when-in-use', sent: false })
  })
  it('says precise:false only for an approximate position', () => {
    expect(positionAccessOf(on, { ...always, approximate: true })).toEqual({ background: true, permission: 'always', precise: false })
  })
  it('claims nothing when the permission could not be read', () => {
    expect(positionAccessOf(on, null)).toBeNull()
  })
})
