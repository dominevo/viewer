import { describe, expect, it } from 'vitest'
import { copyTileSizes, orientationOf, resolveTileSizes, withTileSizes } from '../grid-tile-sizes'
import { parseGrids, setGridOptionsEntry, accountGridsOf, type Grid } from '../grid-store'
import { parseGridLocal, resolveGridLayout, withGridLayout } from '../grid-local-store'

describe('tile sizes are stored per orientation', () => {
  it('keeps portrait and landscape apart', () => {
    const a = withTileSizes(undefined, 'landscape', { '1': 2, '2': 1.5 })
    const b = withTileSizes({ tileSizes: a }, 'portrait', { '1': 3 })
    expect(resolveTileSizes({ tileSizes: b }, 'landscape')).toEqual({ '1': 2, '2': 1.5 })
    expect(resolveTileSizes({ tileSizes: b }, 'portrait')).toEqual({ '1': 3 })
  })

  it('stores 1x as absence and removes an emptied orientation', () => {
    const a = withTileSizes(undefined, 'landscape', { '1': 1, '2': 2 })
    expect(a).toEqual({ landscape: { '2': 2 } })
    expect(withTileSizes({ tileSizes: a }, 'landscape', { '2': 1 })).toBeUndefined()
  })

  it('normalises hostile stored data on read', () => {
    const stored = { landscape: { '1': 9, '2': 'x', '3': 1.7, '4': NaN }, portrait: 'nope' }
    expect(resolveTileSizes({ tileSizes: stored }, 'landscape')).toEqual({ '1': 3, '3': 1.7 })
    expect(resolveTileSizes({ tileSizes: stored }, 'portrait')).toEqual({})
    expect(resolveTileSizes(undefined, 'portrait')).toEqual({})
  })

  it('copies from the other orientation for the cameras still on the wall only', () => {
    const t = { tileSizes: { landscape: { '1': 2, '7': 3 } } }
    expect(copyTileSizes(t, 'landscape', [1, 2])).toEqual({ '1': 2 })
  })

  it('reads the orientation off the box', () => {
    expect(orientationOf(390, 844)).toBe('portrait')
    expect(orientationOf(844, 390)).toBe('landscape')
  })

  it('rides the saved grid: survives persistence and the account document', () => {
    const grid: Grid = { id: 'g', name: 'G', serverId: 'hub', cameraIds: [1, 2] }
    const sizes = withTileSizes(undefined, 'portrait', { '1': 2 })
    const [withSizes] = setGridOptionsEntry([grid], 'g', { tileSizes: sizes })
    const [back] = parseGrids(JSON.stringify([withSizes]))
    expect(resolveTileSizes(back?.options, 'portrait')).toEqual({ '1': 2 })
    const [account] = accountGridsOf([withSizes!], 'hub')
    expect(resolveTileSizes(account?.options, 'portrait')).toEqual({ '1': 2 })
  })
})

describe('the layout mode is per orientation too', () => {
  it('each orientation keeps its own mode, custom included', () => {
    let e = withGridLayout({}, 'custom', 'portrait')
    e = withGridLayout(e, 3, 'landscape')
    expect(resolveGridLayout(e, 'portrait')).toBe('custom')
    expect(resolveGridLayout(e, 'landscape')).toBe(3)
    const doc = parseGridLocal(JSON.stringify({ byId: { g: e } }))
    expect(resolveGridLayout(doc.byId.g, 'portrait')).toBe('custom')
    expect(resolveGridLayout(doc.byId.g, 'landscape')).toBe(3)
  })
  it('switching away from custom is just another pick (sizes live elsewhere)', () => {
    const e = withGridLayout(withGridLayout({}, 'custom', 'landscape'), 'auto', 'landscape')
    expect(resolveGridLayout(e, 'landscape')).toBe('auto')
  })
  it('an old entry with only `layout: 3` is 3 in portrait too', () => {
    const doc = parseGridLocal(JSON.stringify({ byId: { g: { layout: 3 } } }))
    expect(resolveGridLayout(doc.byId.g, 'portrait')).toBe(3)
    expect(resolveGridLayout(doc.byId.g, 'landscape')).toBe(3)
  })
  it('a write to one orientation never changes the other (copy-on-write)', () => {
    const old = { layout: 3 as const }
    const landscapeMoved = withGridLayout(old, 4, 'landscape')
    expect(resolveGridLayout(landscapeMoved, 'portrait')).toBe(3)
    const portraitAuto = withGridLayout(old, 'auto', 'portrait')
    expect(resolveGridLayout(portraitAuto, 'portrait')).toBe('auto')
    expect(resolveGridLayout(portraitAuto, 'landscape')).toBe(3)
    const doc = parseGridLocal(JSON.stringify({ byId: { g: portraitAuto } }))
    expect(resolveGridLayout(doc.byId.g, 'portrait')).toBe('auto')
  })
})
