import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildTileOverlayMap, tileOverlayFor } from '../embed-config.js'
import {
  OVERLAY_DEFAULTS,
  type OverlayConfig,
} from '../../components/camera/overlay/overlay-config.js'

/**
 * The per-device channel the grid protocol grew so the hosted wall could paint
 * what the per-cell menu offers.
 *
 * The failure it exists to prevent is the one the operator reported: the menu
 * offered the audio meter, the occupancy chips and the stream stats per camera,
 * nothing on the wall drew them, and the first fix HID the rows instead of
 * sending them. Every camera that placed an indicator must appear in this map —
 * and, just as importantly, every camera that placed none must not, because the
 * map is re-pushed across the WebView bridge whenever any camera's prefs change.
 */
function overlay(patch: Partial<OverlayConfig>): OverlayConfig {
  // The name row is the shared `cameraName` (the default document places it);
  // these cases are about the OTHER indicators, so the name starts off here.
  return { ...OVERLAY_DEFAULTS, cameraName: 'off', fade: { ...OVERLAY_DEFAULTS.fade, cameraName: false }, ...patch }
}

describe('tileOverlayFor', () => {
  it('says nothing for a camera that placed nothing', () => {
    // The factory default places the audio meter, so "nothing" has to turn
    // that off too — this is the all-off camera.
    const bare = overlay({ audioMeter: 'off' })
    expect(tileOverlayFor(bare)).toBeNull()
  })

  it('carries only the members the camera actually placed', () => {
    const config = tileOverlayFor(
      overlay({ motionBadge: 'off', occupancy: 'off', audioMeter: 'bottom-right' }),
    )
    expect(config).toEqual({ audioMeter: 'bottom-right' })
  })

  it('carries every indicator the tile can draw', () => {
    const config = tileOverlayFor(
      overlay({
        layers: ['motion'],
        motionBadge: 'top-right',
        audioMeter: 'bottom-right',
        occupancy: 'bottom-left',
        stats: 'top-left',
      }),
    )
    // The motion PILL is placed like every other indicator (the single view's
    // set); the motion REGIONS follow the grid's layer set (`showMotion`).
    expect(config).toEqual({
      motionBadge: 'top-right',
      audioMeter: 'bottom-right',
      occupancy: 'bottom-left',
      // `stats` keeps its boolean so a page built before `statsAt` still draws.
      stats: true,
      statsAt: 'top-left',
    })
  })

  it('never carries the rows the GRID BAR owns', () => {
    // The DETECTOR layers and the highlight border are wall-wide and already
    // travel in `showBoxes` / `highlight`. A second copy here would be the
    // two-documents bug in a new place. The motion layer is the grid's too
    // (`showMotion`), so no layer crosses here.
    const config = tileOverlayFor(
      overlay({
        layers: ['objects', 'discarded', 'stationary'],
        occupancy: 'bottom-left',
        motionBadge: 'off',
        audioMeter: 'off',
      }),
    )
    expect(config).toEqual({ occupancy: 'bottom-left' })
  })
})

describe('buildTileOverlayMap', () => {
  it('keys by device id as a STRING — a JSON object has no number keys', () => {
    const map = buildTileOverlayMap([
      { deviceId: 102, overlay: overlay({ audioMeter: 'off', stats: 'bottom-right' }) },
    ])
    expect(map).toEqual({ '102': { stats: true, statsAt: 'bottom-right' } })
  })

  it('omits the cameras that placed nothing', () => {
    const map = buildTileOverlayMap([
      { deviceId: 1, overlay: overlay({ audioMeter: 'off' }) },
      { deviceId: 2, overlay: overlay({ motionBadge: 'off', occupancy: 'top-left' }) },
    ])
    expect(Object.keys(map)).toEqual(['2'])
  })

  it('is empty for an empty wall', () => {
    expect(buildTileOverlayMap([])).toEqual({})
  })
})

describe('live viewers and the overlay size travel to the wall', () => {
  it('carries the viewers position beside the other indicators', () => {
    expect(tileOverlayFor(overlay({ audioMeter: 'off', viewers: 'bottom-left' }))).toEqual({
      viewers: 'bottom-left',
    })
  })

  it('says nothing of the size at the default, so an untouched wall sends the bytes it always did', () => {
    expect(tileOverlayFor(overlay({ audioMeter: 'bottom-right' }), 'medium')).toEqual({
      audioMeter: 'bottom-right',
    })
  })

  it('carries a non-default size on a camera that draws something', () => {
    expect(tileOverlayFor(overlay({ audioMeter: 'bottom-right' }), 'large')).toEqual({
      audioMeter: 'bottom-right',
      size: 'large',
    })
    expect(tileOverlayFor(overlay({ audioMeter: 'off', viewers: 'top-left' }), 'small')).toEqual({
      viewers: 'top-left',
      size: 'small',
    })
  })

  it('never makes an entry for a camera that drew nothing, whatever the size', () => {
    expect(tileOverlayFor(overlay({ audioMeter: 'off' }), 'large')).toBeNull()
  })

  it('the map applies the one device size to every entry', () => {
    const map = buildTileOverlayMap(
      [
        { deviceId: 1, overlay: overlay({ audioMeter: 'top-left' }) },
        { deviceId: 2, overlay: overlay({ audioMeter: 'off' }) },
        { deviceId: 3, overlay: overlay({ audioMeter: 'off', viewers: 'bottom-right' }) },
      ],
      'large',
    )
    expect(map).toEqual({
      '1': { audioMeter: 'top-left', size: 'large' },
      '3': { viewers: 'bottom-right', size: 'large' },
    })
  })
})


describe('the camera name rides the map like every other row', () => {
  it('a camera that placed only its name still has an entry, at its own anchor', () => {
    const map = buildTileOverlayMap([{ deviceId: 3, overlay: overlay({ audioMeter: 'off', cameraName: 'bottom-left' }) }])
    expect(map['3']).toEqual({ cameraName: 'bottom-left' })
  })
})

describe('a per-camera overlay is drawn on EVERY tile', () => {
  it('the grid\'s one document puts the same placements on each camera\'s entry', () => {
    const doc = overlay({ audioMeter: 'bottom-right', occupancy: 'bottom-right' })
    const map = buildTileOverlayMap([
      { deviceId: 1, overlay: doc },
      { deviceId: 2, overlay: doc },
    ])
    expect(Object.keys(map)).toEqual(['1', '2'])
    expect(map['1']).toEqual(map['2'])
    expect(map['1']).toMatchObject({ audioMeter: 'bottom-right', occupancy: 'bottom-right' })
  })

  it('the device pill describes the viewing device, so it is never a per-tile member', () => {
    const entry = tileOverlayFor(overlay({ audioMeter: 'bottom-right' }))
    expect(entry).not.toHaveProperty('deviceInfo')
  })
})

describe('the wall names each camera with the app\'s own name', () => {
  it('carries the name on a camera that placed nothing else', () => {
    const map = buildTileOverlayMap([
      { deviceId: 7, overlay: overlay({ audioMeter: 'off' }), name: 'Garage' },
    ])
    expect(map).toEqual({ '7': { cameraNameText: 'Garage' } })
  })

  it('rides beside the indicators a camera placed', () => {
    const map = buildTileOverlayMap([
      { deviceId: 7, overlay: overlay({ audioMeter: 'bottom-right' }), name: 'Garage' },
    ])
    expect(map['7']).toEqual({ audioMeter: 'bottom-right', cameraNameText: 'Garage' })
  })

  it('a rename changes the entry, so the re-push reaches the page', () => {
    const before = buildTileOverlayMap([{ deviceId: 7, overlay: overlay({ audioMeter: 'off' }), name: 'Garage' }])
    const after = buildTileOverlayMap([{ deviceId: 7, overlay: overlay({ audioMeter: 'off' }), name: 'Workshop' }])
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before))
  })

  it('a blank name says nothing, so the page keeps the hub\'s', () => {
    expect(buildTileOverlayMap([{ deviceId: 7, overlay: overlay({ audioMeter: 'off' }), name: '  ' }])).toEqual({})
  })
})

describe('the hosts hand the app\'s name to the wall', () => {
  const read = (rel: string): string => readFileSync(join(__dirname, '..', '..', rel), 'utf8')
  it('the grid screen passes CameraInfo.name', () => {
    expect(read('screens/GridViewScreen.tsx')).toMatch(/overlay: gridOverlay,\s*(\/\/[^\n]*\n\s*)?name: c\.name/)
  })
  it('the workspace wall passes CameraInfo.name', () => {
    expect(read('screens/camera-detail/WorkspaceGrid.tsx')).toContain('name: c.name')
  })
  it('the page hands the tile only the hub name it read (the tile prefers the rename, never an id)', () => {
    const page = readFileSync(join(__dirname, '..', '..', '..', 'embed/src/pages/EmbedGridPage.tsx'), 'utf8')
    expect(page).toContain('name={names[deviceId]?.name}')
    expect(page).not.toContain('${labels.camera} ${deviceId}')
  })
})
