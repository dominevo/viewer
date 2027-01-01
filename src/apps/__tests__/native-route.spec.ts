import { describe, expect, it } from 'vitest'

import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import { effectiveAppId, launchRestoreRoute, nativeAppAt, planGoApp } from '../native-route.js'

function decl(id: string, entry: Record<string, unknown>): Record<string, unknown> {
  return {
    addonId: `addon-${id}`,
    app: { id, label: { key: id, fallback: id }, icon: { kind: 'glyph', name: 'x' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
  }
}
const catalog: AppCatalog = {
  status: 'answered',
  apps: parseAppInfos([
    decl('viewer', { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }),
    decl('media', { kind: 'native', route: '/media' }),
    decl('docs', { kind: 'web', path: '/docs', auth: 'handoff' }),
  ]) ?? [],
}

describe('which app is on screen follows the route', () => {
  it('a pathname inside /media is Media; back on the tabs it is the Viewer again', () => {
    expect(effectiveAppId(catalog, null, '/media')).toBe('media')
    expect(effectiveAppId(catalog, null, '/media/play/3')).toBe('media')
    expect(effectiveAppId(catalog, null, '/cameras')).toBeNull()
    expect(nativeAppAt(catalog, '/mediaX')).toBeNull()
  })
  it('a framed app covers the route', () => {
    expect(effectiveAppId(catalog, 'docs', '/media')).toBe('docs')
  })
})

describe('a tap on the Viewer from a shell page', () => {
  it.each(['/general-settings', '/account'])('%s replaces to the Viewer home', (pathname) => {
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname, home: '/cameras' })).toEqual({
      appId: null,
      move: { kind: 'replace', route: '/cameras' },
    })
  })
})

describe('a tap in the drawer', () => {
  it('Media from the tabs navigates to /media and keeps the store on the Viewer', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/cameras', home: '/cameras' })).toEqual({
      appId: null,
      move: { kind: 'navigate', route: '/media' },
    })
  })
  it('Media again after a back gesture navigates again (the route, not stale state, decides)', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/media', home: '/cameras' })).toBeNull()
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/cameras', home: '/cameras' })?.move?.route).toBe('/media')
  })
  it('Media while already on it does not stack a duplicate', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/media/play/1', home: '/cameras' })).toBeNull()
  })
  it('a framed app opened from Media pops Media off; the Viewer afterwards ends on the home with nothing under it', () => {
    expect(planGoApp({ catalog, target: 'docs', storeAppId: null, pathname: '/media', home: '/cameras' })).toEqual({
      appId: 'docs',
      move: { kind: 'replace', route: '/cameras' },
    })
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: 'docs', pathname: '/cameras', home: '/cameras' })).toEqual({ appId: null, move: null })
  })
  it('an app with a route takes the place of a camera or a grid, which would play on under it', () => {
    for (const pathname of ['/camera/7', '/grid/g1']) {
      expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname, home: pathname })?.move).toEqual({ kind: 'replace', route: '/media' })
    }
  })
  it('the Viewer left on a camera goes back to it, never to a second copy of it', () => {
    const to = (storeAppId: string | null, pathname: string) => planGoApp({ catalog, target: 'viewer', storeAppId, pathname, home: '/camera/7' })?.move
    expect(to(null, '/media')).toEqual({ kind: 'dismissTo', route: '/camera/7' })
    expect(to('docs', '/cameras')).toEqual({ kind: 'navigate', route: '/camera/7' })
    expect(to('docs', '/camera/7')).toBeNull()
  })
  it('the Viewer from Media replaces to the viewer home', () => {
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname: '/media', home: '/cameras' })?.move).toEqual({ kind: 'replace', route: '/cameras' })
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname: '/cameras', home: '/cameras' })).toBeNull()
  })
})

describe('the Viewer opens on the section it was left on', () => {
  const to = (storeAppId: string | null, pathname: string) => planGoApp({ catalog, target: 'viewer', storeAppId, pathname, home: '/events' })
  const moved = { appId: null, move: { kind: 'replace', route: '/events' } }
  it('from a native route, and from a framed app that left the tabs at their start', () => {
    expect(to(null, '/media')).toEqual(moved)
    expect(to('docs', '/cameras')).toEqual(moved)
  })
  it('and stays where the tabs already are', () => {
    expect(to('docs', '/wall')).toEqual({ appId: null, move: null })
    expect(to(null, '/cameras')).toBeNull()
  })
})

describe('launch restore', () => {
  const base = { catalog, wanted: 'media', pathname: '/cameras', initialPathname: '/cameras' }
  it('opens the route of the wanted native app', () => {
    expect(launchRestoreRoute(base)).toBe('/media')
  })
  it('waits for an answered list: a pending one (the cover gave up) opens nothing, a late answer does', () => {
    expect(launchRestoreRoute({ ...base, catalog: { status: 'pending' } })).toBeNull()
    expect(launchRestoreRoute(base)).toBe('/media')
  })
  it('never hijacks a route the user already moved to', () => {
    expect(launchRestoreRoute({ ...base, pathname: '/camera/5' })).toBeNull()
    expect(launchRestoreRoute({ ...base, pathname: '/camera/5', initialPathname: '/camera/5' })).toBeNull()
  })
  it('a framed or absent wish opens no route', () => {
    expect(launchRestoreRoute({ ...base, wanted: 'docs' })).toBeNull()
    expect(launchRestoreRoute({ ...base, wanted: null })).toBeNull()
  })
})
