import { describe, expect, it } from 'vitest'

import { camerasAsked, forgetCamerasAsked, namesCameras } from '../launch-acts.js'
import { framedAppAfterIncomingLink, incomingLinkPath, systemLinkRoute } from '../incoming-link.js'

describe('a link to the cameras', () => {
  it.each(['dominevo://home', 'dominevo://cameras', '/cameras?x=1', 'https://hub.example/cameras'])('%s is noted as asked for', (link) => {
    forgetCamerasAsked()
    systemLinkRoute(link)
    expect(camerasAsked()).toBe(true)
  })
  it.each(['/', '', 'dominevo://device/7', '/camera/7', '/settings/cameras'])('%j is not', (link) => {
    forgetCamerasAsked()
    systemLinkRoute(link)
    expect(camerasAsked()).toBe(false)
  })
  it('a page address names them under any mount, and the web root does not', () => {
    expect(['/viewer/dominevo/cameras', '/cameras/', '/viewer/cameras'].map(namesCameras)).toEqual([true, true, true])
    expect(['/viewer/dominevo/', '/', '/viewer/settings/cameras', '/viewer/camera/7'].map(namesCameras)).toEqual([false, false, false, false])
  })
})

describe('systemLinkRoute (a design widget tap)', () => {
  it('device and camera links are the routes the app already serves, whatever the scheme variant', () => {
    expect(incomingLinkPath('dominevo://device/101')).toBe('/device/101')
    expect(incomingLinkPath('dominevo://device/101?confirm=unlock')).toBe('/device/101?confirm=unlock')
    expect(incomingLinkPath('dominevo.dev://camera/101')).toBe('/camera/101')
    expect(systemLinkRoute('dominevo://device/101')).toBe('dominevo://device/101')
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: incomingLinkPath('dominevo://device/101') })).toBe(null)
    expect(framedAppAfterIncomingLink({ storeAppId: 'admin', path: incomingLinkPath('dominevo://camera/101') })).toBe(null)
  })
  it('a widget Remote button link is the remote route', () => {
    expect(incomingLinkPath('dominevo://remote/9')).toBe('/remote/9')
    expect(incomingLinkPath('dominevo.dev://remote/9')).toBe('/remote/9')
    expect(systemLinkRoute('dominevo://remote/9')).toBe('dominevo://remote/9')
  })
  it('home opens the cameras instead of a route that does not exist', () => {
    expect(systemLinkRoute('dominevo://home')).toBe('/cameras')
    expect(systemLinkRoute('dominevo.dev://home')).toBe('/cameras')
    expect(systemLinkRoute('/home')).toBe('/cameras')
  })
  it('leaves every other link alone', () => {
    expect(systemLinkRoute('/camera/9?at=1')).toBe('/camera/9?at=1')
    expect(systemLinkRoute('dominevo://homework')).toBe('dominevo://homework')
    expect(systemLinkRoute('/cameras')).toBe('/cameras')
  })
})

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
