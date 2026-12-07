import { describe, expect, it } from 'vitest'

import { framedAppAfterIncomingLink, incomingLinkPath } from '../incoming-link.js'

describe('framedAppAfterIncomingLink', () => {
  it('a camera link clears a framed app', () => {
    expect(framedAppAfterIncomingLink({ storeAppId: 'esphome-builder', path: '/camera/12?at=1&hub=https://h' })).toBe(null)
  })
  it('a Viewer destination family clears it too', () => {
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: '/events' })).toBe(null)
  })
  it('no framed app: nothing changes', () => {
    expect(framedAppAfterIncomingLink({ storeAppId: null, path: '/camera/12' })).toBe(null)
  })
  it('an unknown or non-Viewer path leaves the framed app', () => {
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: '/nope/1' })).toBe('admin')
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: '/connect?hub=x' })).toBe('admin')
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: '/cameras' })).toBe('admin')
  })
})

describe('incomingLinkPath', () => {
  it('takes the path out of a full URL or keeps a bare path', () => {
    expect(incomingLinkPath('https://viewer.dominevo.app/camera/9?at=1')).toBe('/camera/9?at=1')
    expect(incomingLinkPath('/camera/9')).toBe('/camera/9')
    expect(incomingLinkPath('dominevo://camera/9')).toBe('/camera/9')
  })
})
