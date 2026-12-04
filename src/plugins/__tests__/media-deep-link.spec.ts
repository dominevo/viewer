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
    ['/media/nonsense/deep/thing', undefined, '/'],
    ['/cameras', undefined, '/'],
  ])('%s (season %s) → %s', (pathname, season, expected) => {
    expect(mediaPluginPath(pathname, season)).toBe(expected)
  })
})

const apps = (entry: unknown): AppCatalog =>
  ({ status: 'answered', apps: [{ addonId: 'addon-media', app: { id: 'media', label: { key: 'k', fallback: 'Media' }, entry } }] }) as never

describe('mediaDeepLinkDecision', () => {
  it('waits for the catalog, never guesses from a pending one', () => {
    expect(mediaDeepLinkDecision({ status: 'pending' }, '/media')).toEqual({ kind: 'wait' })
  })
  it('keeps the native route while Media is a native entry, and when the catalog failed', () => {
    expect(mediaDeepLinkDecision(apps({ kind: 'native', route: '/media' }), '/media/movie/1')).toEqual({ kind: 'native' })
    expect(mediaDeepLinkDecision({ status: 'unknown' }, '/media')).toEqual({ kind: 'native' })
    expect(mediaDeepLinkDecision({ status: 'answered', apps: [] }, '/media')).toEqual({ kind: 'native' })
  })
  it('opens the plugin app on the mapped path when Media is an rn-plugin', () => {
    expect(mediaDeepLinkDecision(apps({ kind: 'rn-plugin', native: 'n', web: 'w', hostApi: 2, version: '1' }), '/media/series/s1', '2')).toEqual({
      kind: 'plugin',
      appId: 'media',
      initialPath: '/series/s1?season=2',
    })
  })
})
