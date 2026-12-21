import { describe, it, expect } from 'vitest'
import { buildTileStacks } from '../tile-stack'
import { isGatedOut } from '../overlay-view'
import type { TileOverlayConfig } from '../embed-grid-config'
import { withTileName } from '../tile-name'

describe('the tile name is the shared cameraName row', () => {
  it('showName on: the row is placed at the camera anchor, not faded, with the camera text', () => {
    const o = withTileName({ cameraName: 'bottom-left', fade: ['cameraName', 'doorbell'] }, { showName: true, name: 'Porch' })
    expect(o.cameraName).toBe('bottom-left')
    expect(o.fade).toEqual(['doorbell'])
    expect(o.cameraNameText).toBe('Porch')
  })

  it('showName off: the row follows the controls (fade), so it is still named on tap', () => {
    const o = withTileName(undefined, { showName: false, name: 'Porch' })
    expect(o.cameraName).toBe('top-left')
    expect(o.fade).toEqual(['cameraName'])
  })

  it('keeps the local rename the app sent over the hub name', () => {
    const o = withTileName({ cameraNameText: 'Front door' }, { showName: true, name: 'Hub name' })
    expect(o.cameraNameText).toBe('Front door')
  })

  it('with no real name at all it sets no text, so the row resolves the hub identity (never an id)', () => {
    const o = withTileName(undefined, { showName: true, name: undefined })
    expect(o).not.toHaveProperty('cameraNameText')
  })
})

describe('the grid showName governs the per-camera name row', () => {
  it('forces the row on at the default anchor even where the camera had it off', () => {
    expect(withTileName({}, { showName: true, name: 'A' }).cameraName).toBe('top-left')
  })
  it('showName on overrides a per-camera fade; off overrides a per-camera not-fade', () => {
    expect(withTileName({ cameraName: 'top-left', fade: ['cameraName'] }, { showName: true, name: 'A' }).fade).toBeUndefined()
    expect(withTileName({ cameraName: 'top-left' }, { showName: false, name: 'A' }).fade).toEqual(['cameraName'])
  })
  it('other faded rows are untouched', () => {
    expect(withTileName({ fade: ['doorbell'] }, { showName: false, name: 'A' }).fade).toEqual(['doorbell', 'cameraName'])
  })
  it('on a tile whose controls are away: shown with showName, hidden without', () => {
    const ids = (showName: boolean) =>
      buildTileStacks(withTileName({}, { showName, name: 'A' }), undefined, { controlsVisible: false })
        .flatMap((s) => s.ids)
    expect(ids(true)).toContain('cameraName')
    expect(ids(false)).not.toContain('cameraName')
  })
})

describe('a paused tile', () => {
  const overlay: TileOverlayConfig = {
    cameraName: 'top-left',
    motionBadge: 'top-right',
    audioMeter: 'bottom-right',
    occupancy: 'bottom-left',
    viewers: 'bottom-center',
    doorbell: 'top-center',
    stats: true,
    statsAt: 'top-right',
  }
  const drawn = (livePaused: boolean) =>
    buildTileStacks(overlay, undefined, {
      gatedOut: (id) => isGatedOut(id, { livePaused, playback: undefined }),
    }).flatMap((s) => s.ids)

  it('keeps the name and the stats and hides the live indicators', () => {
    const ids = drawn(true)
    expect(ids).toContain('cameraName')
    expect(ids).toContain('stats')
    for (const live of ['motionBadge', 'audioMeter', 'occupancy', 'viewers', 'doorbell']) expect(ids).not.toContain(live)
  })
  it('a running tile draws them all', () => {
    expect(drawn(false)).toEqual(expect.arrayContaining(['cameraName', 'motionBadge', 'audioMeter', 'occupancy', 'viewers']))
  })
})


describe('withoutTileName (chrome=watch)', () => {
  it('drops the name row, its text and its fade flag; keeps the other indicators', async () => {
    const { withoutTileName } = await import('../tile-name')
    const o = withoutTileName({ cameraName: 'bottom-left', cameraNameText: 'Porch', fade: ['cameraName', 'doorbell'], doorbell: 'top-right' } as TileOverlayConfig)
    expect(o).not.toHaveProperty('cameraName')
    expect(o).not.toHaveProperty('cameraNameText')
    expect(o.fade).toEqual(['doorbell'])
    expect(o.doorbell).toBe('top-right')
    expect(withoutTileName(undefined)).toEqual({})
  })
})

describe('withoutViewers (chrome=watch)', () => {
  it('drops the viewers pill and its fade flag, so nothing asks the hub for the counts', async () => {
    const { withoutViewers } = await import('../tile-name')
    const o = withoutViewers({ viewers: 'top-left', fade: ['viewers', 'doorbell'], doorbell: 'top-right' } as TileOverlayConfig)
    expect(o).not.toHaveProperty('viewers')
    expect(o.fade).toEqual(['doorbell'])
    expect(o.doorbell).toBe('top-right')
    expect(buildTileStacks(o, undefined, { controlsVisible: true }).flatMap((s) => s.ids)).not.toContain('viewers')
  })
})
