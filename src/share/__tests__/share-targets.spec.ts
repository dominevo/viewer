import { describe, expect, it } from 'vitest'

import { parseAppInfos } from '../../apps/app-catalog.js'
import { filesOverLimit, shareEntryPath, shareTargets, soleTarget } from '../share-targets.js'

function app(id: string, entry: Record<string, unknown>): Record<string, unknown> {
  return { addonId: `addon-${id}`, app: { id, label: { key: `apps.${id}`, fallback: id }, icon: { kind: 'glyph', name: 'layers' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null } }
}
const plugin = { kind: 'rn-plugin', native: 'n.js', web: 'w.js', hostApi: 15, version: '1.0.0' }

function catalog(...rows: Record<string, unknown>[]) {
  const apps = parseAppInfos(rows)
  if (apps === null) throw new Error('catalog unreadable')
  return apps
}

const FILES = [
  { name: 'small.txt', size: 100 },
  { name: 'movie.mov', size: 9_000 },
  { name: 'unknown.bin', size: null },
]

describe('shareTargets', () => {
  it('lists only the rn-plugin apps that declare a readable acceptsFiles, in catalog order', () => {
    const apps = catalog(
      app('plain', plugin),
      app('inbox', { ...plugin, acceptsFiles: { route: '/inbox' } }),
      app('broken', { ...plugin, acceptsFiles: { route: 'no-slash' } }),
      app('web', { kind: 'web', path: '/x', auth: 'handoff', acceptsFiles: { route: '/web' } }),
      app('library', { ...plugin, acceptsFiles: { route: '/up', maxBytes: 50_000 } }),
    )
    expect(shareTargets(apps, FILES).map((target) => [target.appId, target.route])).toEqual([['inbox', '/inbox'], ['library', '/up']])
  })

  it('lists nothing for a hub that declares no app (the sheet says so)', () => {
    expect(shareTargets(catalog(app('plain', plugin)), FILES)).toEqual([])
  })

  it('names the files over an app limit, and an app with no limit refuses none', () => {
    const apps = catalog(app('tight', { ...plugin, acceptsFiles: { route: '/t', maxBytes: 500 } }), app('open', { ...plugin, acceptsFiles: { route: '/o' } }))
    const [tight, open] = shareTargets(apps, FILES)
    expect(tight?.tooBig).toEqual(['movie.mov'])
    expect(tight?.maxBytes).toBe(500)
    expect(open?.tooBig).toEqual([])
  })
})

describe('filesOverLimit', () => {
  it('compares strictly and lets a file of unknown size through', () => {
    expect(filesOverLimit([{ name: 'a', size: 10 }, { name: 'b', size: 11 }, { name: 'c', size: null }], 10)).toEqual(['b'])
    expect(filesOverLimit(FILES, undefined)).toEqual([])
  })
})

describe('shareEntryPath', () => {
  it('opens the plugin at its route with the inbox id', () => {
    expect(shareEntryPath('/upload', '3f2b8c1e-5d4a')).toBe('/upload?share=3f2b8c1e-5d4a')
  })
})

describe('soleTarget', () => {
  const accepting = (id: string, maxBytes?: number) =>
    app(id, { ...plugin, acceptsFiles: maxBytes === undefined ? { route: `/${id}` } : { route: `/${id}`, maxBytes } })
  const pick = (files: typeof FILES, ...rows: Record<string, unknown>[]) => soleTarget(shareTargets(catalog(...rows), files))

  it('is the one app when it is the only one and every file fits', () => {
    expect(pick(FILES, accepting('media', 20_000), app('other', plugin))?.appId).toBe('media')
  })
  it('keeps the sheet with zero accepting apps', () => {
    expect(pick(FILES, app('other', plugin))).toBeUndefined()
  })
  it('keeps the sheet with two or more accepting apps', () => {
    expect(pick(FILES, accepting('media'), accepting('docs'))).toBeUndefined()
  })
  it('keeps the sheet when the only accepting app is excluded by size, so the person sees why', () => {
    expect(pick(FILES, accepting('media', 5_000))).toBeUndefined()
  })
  it('keeps the sheet when a second app is refused by size (the person sees it)', () => {
    expect(pick(FILES, accepting('media'), accepting('docs', 5_000))).toBeUndefined()
  })
})
