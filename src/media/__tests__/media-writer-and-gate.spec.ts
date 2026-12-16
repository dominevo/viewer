import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { stampedWrite } from '../media-progress.js'
import { filterAppsByFeature, type AppCatalog } from '../../apps/app-catalog.js'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8')

describe('progress writer stamping', () => {
  it('stamps the caller clock on every write', () => {
    expect(stampedWrite({ itemId: 'a', positionMs: 5 }, 1234)).toEqual({ itemId: 'a', positionMs: 5, updatedAt: 1234 })
  })
  it('both mutations of useMediaProgressWriter go through the stamp', () => {
    const src = read('../use-media.ts')
    expect(src).toMatch(/'setProgress', \{ \.\.\.stampedWrite\(input, Date\.now\(\)\)/)
    expect(src).toMatch(/'markWatched', \{ \.\.\.stampedWrite\(input, Date\.now\(\)\)/)
  })
})

describe('the /media layout gate', () => {
  it('wraps the whole route group in FeatureRouteGate feature="media.library"', () => {
    const src = readFileSync(new URL('../../../app/(app)/(active-app)/(viewer)/media/_layout.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/<FeatureRouteGate feature="media.library">[\s\S]*<Stack[\s\S]*<\/FeatureRouteGate>/)
  })
})

describe('the shell drawer hides a feature-gated native app', () => {
  const app = (id: string, entry: object) => ({ addonId: id, app: { id, entry } as never })
  const catalog: AppCatalog = {
    status: 'answered',
    apps: [app('media', { kind: 'native', route: '/media' }), app('viewer', { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }), app('x', { kind: 'web', path: '/media', auth: 'session-cookie' })],
  }
  const ids = (c: AppCatalog): string[] => (c.status === 'answered' ? c.apps.map((a) => a.app.id) : [])

  it('without the feature the media app is dropped, the others stay', () => {
    expect(ids(filterAppsByFeature(catalog, ['analytics.scenes']))).toEqual(['viewer', 'x'])
  })
  it('with the feature it is listed', () => {
    expect(ids(filterAppsByFeature(catalog, ['media.library']))).toEqual(['media', 'viewer', 'x'])
  })
  it('an unanswered catalog is passed through untouched', () => {
    expect(filterAppsByFeature({ status: 'pending' }, [])).toEqual({ status: 'pending' })
  })
})
