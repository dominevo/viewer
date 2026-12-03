import { describe, expect, it } from 'vitest'

import { catalogOf, DEFAULT_APP_ICON, hostedAppOf, isHostedEntry, nativeRouteOf, parseAppInfos, type AppCatalog } from '../app-catalog.js'

const label = (key: string, fallback: string) => ({ key, fallback })

function declared(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    addonId: `addon-${id}`,
    app: {
      id,
      label: label(`apps.${id}`, id),
      icon: { kind: 'glyph', name: 'monitor' },
      entry: { kind: 'web', path: '/', auth: 'handoff' },
      reach: { kind: 'hub' },
      adminOnly: false,
      nav: [],
      settings: null,
      ...extra,
    },
  }
}

describe('parseAppInfos', () => {
  it('reads a well-formed answer', () => {
    const apps = parseAppInfos([declared('one', { order: 5 })])
    expect(apps).toHaveLength(1)
    expect(apps?.[0]?.app.id).toBe('one')
    expect(apps?.[0]?.app.order).toBe(5)
  })

  it('refuses an answer that is not a list (unreadable, never empty)', () => {
    expect(parseAppInfos(null)).toBeNull()
    expect(parseAppInfos({})).toBeNull()
    expect(parseAppInfos('x')).toBeNull()
  })

  it('skips a malformed app and keeps the others', () => {
    const apps = parseAppInfos([declared('good'), { addonId: 'x', app: { id: 7 } }, 'junk'])
    expect(apps?.map((a) => a.app.id)).toEqual(['good'])
  })

  it('skips a malformed nav item and keeps the rest of the section', () => {
    const nav = [
      {
        id: 's',
        label: null,
        items: [
          { id: 'a', label: label('k.a', 'A'), icon: 'bell', path: '/a', keywords: ['alpha'] },
          { id: 'b', label: 'nope', icon: 'bell', path: '/b' },
        ],
      },
    ]
    const apps = parseAppInfos([declared('one', { nav })])
    expect(apps?.[0]?.app.nav[0]?.items.map((i) => i.id)).toEqual(['a'])
    expect(apps?.[0]?.app.nav[0]?.items[0]?.keywords).toEqual(['alpha'])
  })

  it('keeps settings only when they carry a path', () => {
    const withSettings = parseAppInfos([declared('one', { settings: { path: '/settings', label: label('s', 'Settings') } })])
    expect(withSettings?.[0]?.app.settings?.path).toBe('/settings')
    const broken = parseAppInfos([declared('one', { settings: { label: label('s', 'S') } })])
    expect(broken?.[0]?.app.settings).toBeNull()
  })

  it('reads the three entry kinds', () => {
    const entries = [
      { kind: 'native', route: '/media' },
      { kind: 'web', path: '/x', auth: 'session-cookie' },
      { kind: 'addon-page', pageId: 'p' },
    ]
    const apps = parseAppInfos(entries.map((entry, i) => declared(`a${i}`, { entry })))
    expect(apps?.map((a) => a.app.entry.kind)).toEqual(['native', 'web', 'addon-page'])
  })
})

describe('catalogOf — pending is not absent (D315)', () => {
  it('no answer yet is pending', () => {
    expect(catalogOf({ status: 'pending', data: undefined })).toEqual({ status: 'pending' })
  })
  it('a failed read is unknown, not empty', () => {
    expect(catalogOf({ status: 'error', data: undefined })).toEqual({ status: 'unknown' })
  })
  it('a refetch that fails after an answer keeps the last answered list', () => {
    const data = [declared('a1', {})]
    const catalog = catalogOf({ status: 'error', data })
    expect(catalog.status).toBe('answered')
  })
  it('an answer is answered, even when empty', () => {
    expect(catalogOf({ status: 'success', data: [] })).toEqual({ status: 'answered', apps: [] })
  })
  it('an unreadable answer is unknown', () => {
    expect(catalogOf({ status: 'success', data: null })).toEqual({ status: 'unknown' })
  })
})

describe('the app the shell hosts itself', () => {
  it('a native entry is never the shell: it is an app with its own route', () => {
    expect(isHostedEntry({ kind: 'native', route: '/media' })).toBe(false)
    expect(isHostedEntry({ kind: 'native', route: '/cameras' })).toBe(false)
  })
  it('a web entry at the viewer mount is the shell too', () => {
    expect(isHostedEntry({ kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' })).toBe(true)
    expect(isHostedEntry({ kind: 'web', path: '/viewer/dominevo', auth: 'session-cookie' })).toBe(true)
  })
  it('a native entry has its own route', () => {
    expect(nativeRouteOf({ kind: 'native', route: '/media' })).toBe('/media')
    expect(nativeRouteOf({ kind: 'web', path: '/x', auth: 'handoff' })).toBeNull()
  })
  it('with the viewer and media declared, the hosted app is the viewer', () => {
    const apps = parseAppInfos([
      declared('media', { entry: { kind: 'native', route: '/media' } }),
      declared('viewer', { entry: { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' } }),
    ])
    expect(hostedAppOf({ status: 'answered', apps: apps ?? [] })?.app.id).toBe('viewer')
  })
  it('any other entry is an embedded app', () => {
    expect(isHostedEntry({ kind: 'web', path: '/', auth: 'handoff' })).toBe(false)
    expect(isHostedEntry({ kind: 'addon-page', pageId: 'p' })).toBe(false)
  })
  it('finds the hosted app in an answered catalog only', () => {
    const apps = parseAppInfos([declared('a'), declared('b', { entry: { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' } })])
    const catalog: AppCatalog = { status: 'answered', apps: apps ?? [] }
    expect(hostedAppOf(catalog)?.app.id).toBe('b')
    expect(hostedAppOf({ status: 'pending' })).toBeNull()
  })
})

describe('the app icon (the union the hub sends)', () => {
  const iconOf = (icon: unknown) => parseAppInfos([declared('one', { icon })])?.[0]?.app.icon

  it('reads an image icon, with and without a dark variant', () => {
    expect(iconOf({ kind: 'image', asset: 'assets/a.svg' })).toEqual({ kind: 'image', asset: 'assets/a.svg' })
    expect(iconOf({ kind: 'image', asset: 'assets/a.svg', darkAsset: 'assets/a-dark.svg' })).toEqual({
      kind: 'image',
      asset: 'assets/a.svg',
      darkAsset: 'assets/a-dark.svg',
    })
  })

  it('reads a glyph icon', () => {
    expect(iconOf({ kind: 'glyph', name: 'camera' })).toEqual({ kind: 'glyph', name: 'camera' })
  })

  it('keeps the app, with the default glyph, when the icon cannot be read', () => {
    for (const bad of ['monitor', { kind: 'blob' }, { kind: 'image' }, { kind: 'glyph', name: '' }, null, undefined]) {
      expect(iconOf(bad)).toEqual(DEFAULT_APP_ICON)
    }
  })

  it('parses the production answer to its four apps', () => {
    const page = (kind: string, extra: Record<string, unknown>) => ({ kind, ...extra })
    const prod = [
      declared('viewer', { icon: { kind: 'image', asset: 'assets/viewer/favicon.svg' }, entry: page('web', { path: '/viewer/dominevo' }) }),
      declared('admin', { icon: { kind: 'image', asset: 'assets/app-icon.svg' } }),
      declared('homematic-ccu', { icon: { kind: 'glyph', name: 'home' }, entry: page('addon-page', { pageId: 'ccu' }) }),
      declared('series-scraper', { icon: { kind: 'glyph', name: 'library' }, entry: page('addon-page', { pageId: 'series' }) }),
    ]
    expect(parseAppInfos(prod)?.map((a) => a.app.id)).toEqual(['viewer', 'admin', 'homematic-ccu', 'series-scraper'])
  })
})

describe('the rn-plugin entry (a bundle the hub serves)', () => {
  const plugin = { kind: 'rn-plugin', native: 'plugin/native.js', web: 'plugin/web.js', hostApi: 1, version: '1.2.3' }

  it('is read field by field', () => {
    const apps = parseAppInfos([declared('media-plugin', { entry: plugin })])
    expect(apps?.[0]?.app.entry).toEqual(plugin)
  })
  it.each([
    ['no native bundle', { ...plugin, native: undefined }],
    ['an empty web bundle', { ...plugin, web: '' }],
    ['a non-numeric host API', { ...plugin, hostApi: '1' }],
    ['no version', { ...plugin, version: undefined }],
  ])('drops the app with %s', (_name, entry) => {
    expect(parseAppInfos([declared('p', { entry })])).toEqual([])
  })
  it('is neither the hosted viewer nor a native route', () => {
    const apps = parseAppInfos([declared('p', { entry: plugin })])
    const entry = apps?.[0]?.app.entry
    expect(entry !== undefined && isHostedEntry(entry)).toBe(false)
    expect(entry !== undefined ? nativeRouteOf(entry) : 'x').toBeNull()
  })
})
