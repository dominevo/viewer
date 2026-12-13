/**
 * Who may open the design gallery (planning#1208): anyone in a development run or a build made with the open flag,
 * and in any other build only an administrator, decided fail-closed.
 */
import { describe, expect, it } from 'vitest'
import { galleryOpenWithoutSignIn } from '../gallery-exposure.js'
import { adminRouteDecision } from '../../navigation/admin-route-gate.js'

describe('gallery exposure', () => {
  it('opens in a development run', () => {
    expect(galleryOpenWithoutSignIn({ dev: true, flag: undefined })).toBe(true)
  })
  it('opens in a build made with EXPO_PUBLIC_DESIGN_GALLERY=1', () => {
    expect(galleryOpenWithoutSignIn({ dev: false, flag: '1' })).toBe(true)
  })
  it('stays closed in a normal build, whatever else the flag says', () => {
    for (const flag of [undefined, '', '0', 'true', 'yes']) expect(galleryOpenWithoutSignIn({ dev: false, flag })).toBe(false)
  })
})

describe('admin route gate', () => {
  it('renders for an admin, waits for an unanswered read and sends everyone else away', () => {
    expect(adminRouteDecision('admin')).toBe('render')
    expect(adminRouteDecision('pending')).toBe('wait')
    expect(adminRouteDecision('not-admin')).toBe('redirect')
    expect(adminRouteDecision('unknown')).toBe('redirect')
  })
})
