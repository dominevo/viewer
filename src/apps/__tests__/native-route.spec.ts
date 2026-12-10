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
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname })).toEqual({
      appId: null,
      move: { kind: 'replace', route: '/cameras' },
    })
  })
})

describe('a tap in the drawer', () => {
  it('Media from the tabs navigates to /media and keeps the store on the Viewer', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/cameras' })).toEqual({
      appId: null,
      move: { kind: 'navigate', route: '/media' },
    })
  })
  it('Media again after a back gesture navigates again (the route, not stale state, decides)', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/media' })).toBeNull()
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/cameras' })?.move?.route).toBe('/media')
  })
  it('Media while already on it does not stack a duplicate', () => {
    expect(planGoApp({ catalog, target: 'media', storeAppId: null, pathname: '/media/play/1' })).toBeNull()
  })
  it('a framed app opened from Media pops Media off; the Viewer afterwards ends on the home with nothing under it', () => {
    expect(planGoApp({ catalog, target: 'docs', storeAppId: null, pathname: '/media' })).toEqual({
      appId: 'docs',
      move: { kind: 'replace', route: '/cameras' },
    })
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: 'docs', pathname: '/cameras' })).toEqual({ appId: null, move: null })
  })
  it('the Viewer from Media replaces to the viewer home', () => {
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname: '/media' })?.move).toEqual({ kind: 'replace', route: '/cameras' })
    expect(planGoApp({ catalog, target: 'viewer', storeAppId: null, pathname: '/cameras' })).toBeNull()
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
