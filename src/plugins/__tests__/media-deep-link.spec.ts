import { describe, expect, it } from 'vitest'

import type { AppCatalog } from '../../apps/app-catalog.js'
import { mediaDeepLinkDecision, mediaPluginPath } from '../media-deep-link.js'

describe('mediaPluginPath: /media/... → the path inside the plugin', () => {
  it.each([
    ['/media', undefined, '/'],
    ['/media/', undefined, '/'],
    ['/media/series', undefined, '/series'],
    ['/media/movies', undefined, '/movies'],
    ['/media/search', undefined, '/search'],
    ['/media/settings', undefined, '/settings'],
    ['/media/movie/m1', undefined, '/movie/m1'],
    ['/media/play/e9', undefined, '/play/e9'],
    ['/media/series/s1', undefined, '/series/s1'],
    ['/media/series/s1', '3', '/series/s1?season=3'],
    ['/media/series/s1', 'x', '/series/s1'],
    ['/media/catalogue', undefined, '/catalogue'],
    ['/media/videos', undefined, '/videos'],
    ['/media/catalogue/series/s1', undefined, '/catalogue/series/s1'],
    ['/media/a/place/of/tomorrow/', undefined, '/a/place/of/tomorrow'],
    ['/cameras', undefined, '/'],
  ])('%s (season %s) → %s', (pathname, season, expected) => {
    expect(mediaPluginPath(pathname, season)).toBe(expected)
  })
})

// `as never`: the decision reads only id and entry kind; a full catalog declaration is noise here.
const apps = (entry: unknown): AppCatalog =>
  ({ status: 'answered', apps: [{ addonId: 'addon-media', app: { id: 'media', label: { key: 'k', fallback: 'Media' }, entry } }] }) as never

const live = { connected: true, waitedOut: false }

describe('mediaDeepLinkDecision', () => {
  it('waits for the catalog while connected, never guesses from a pending one', () => {
    expect(mediaDeepLinkDecision({ status: 'pending' }, '/media', undefined, live)).toEqual({ kind: 'wait' })
  })
  it('renders the native route when the catalog is not coming: offline, or silent past the bounded wait', () => {
    expect(mediaDeepLinkDecision({ status: 'pending' }, '/media', undefined, { connected: false, waitedOut: false })).toEqual({ kind: 'native' })
    expect(mediaDeepLinkDecision({ status: 'pending' }, '/media', undefined, { connected: true, waitedOut: true })).toEqual({ kind: 'native' })
  })
  it('keeps the native route while Media is a native entry, and when the catalog failed', () => {
    expect(mediaDeepLinkDecision(apps({ kind: 'native', route: '/media' }), '/media/movie/1', undefined, live)).toEqual({ kind: 'native' })
    expect(mediaDeepLinkDecision({ status: 'unknown' }, '/media', undefined, live)).toEqual({ kind: 'native' })
    expect(mediaDeepLinkDecision({ status: 'answered', apps: [] }, '/media', undefined, live)).toEqual({ kind: 'native' })
  })
  it('opens the plugin app on the mapped path when Media is an rn-plugin', () => {
    expect(mediaDeepLinkDecision(apps({ kind: 'rn-plugin', native: 'n', web: 'w', hostApi: 2, version: '1' }), '/media/series/s1', '2', live)).toEqual({
      kind: 'plugin',
      appId: 'media',
      initialPath: '/series/s1?season=2',
    })
  })
})
