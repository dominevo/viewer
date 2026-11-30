import { describe, it, expect } from 'vitest'
import { buildTileOverlayMap, singleViewOverlayFor, tileOverlayFor } from '../embed-config.js'
import {
  OVERLAY_DEFAULTS,
  readoutId,
  setFade,
  setSizeStep,
  type OverlayConfig,
  type OverlayReadout,
} from '../../components/camera/overlay/overlay-config.js'

/**
 * The single camera view hands the embed the SAME overlay document a wall tile
 * gets, plus what only one picture has: the camera's name, the viewing
 * device's pill and the fade flags. The page draws both with one component, so
 * what this pair of functions agrees on is what the two surfaces agree on.
 */
const bare: OverlayConfig = { ...OVERLAY_DEFAULTS, audioMeter: 'off', cameraName: 'off', layers: [] }
const source = { kind: 'deviceField', deviceId: 9, sectionId: 's', fieldKey: 'k' } as const
const pinned: OverlayReadout = { id: readoutId(source), source, label: 'Temp', corner: 'top-right', unit: '°C' }
const placed: OverlayConfig = {
  ...bare,
  cameraName: 'top-left',
  doorbell: true,
  doorbellAnchor: 'top-center',
  readouts: [pinned],
}

describe('the single view and a tile with the same config', () => {
  it('carry the same doorbell and the same pinned readouts', () => {
    const tile = tileOverlayFor(placed, undefined, 1)
    const single = singleViewOverlayFor(placed, 1, 'medium', 'off')
    expect(tile?.doorbell).toBe('top-center')
    expect(single?.doorbell).toBe(tile?.doorbell)
    expect(single?.readouts).toEqual(tile?.readouts)
    expect(single?.readouts?.map((r) => r.id)).toEqual([pinned.id])
  })

  it('both carry the camera name, its fade flag and its size step', () => {
    const stepped = setFade(setSizeStep(placed, 'cameraName', -2), 'cameraName', true)
    const tile = buildTileOverlayMap([{ deviceId: 1, overlay: stepped }], 'medium')['1']
    const single = singleViewOverlayFor(stepped, 1, 'medium', 'off')
    expect(tile?.cameraName).toBe('top-left')
    expect(tile?.fade).toEqual(single?.fade)
    expect(tile?.sizeSteps).toEqual(single?.sizeSteps)
  })

  it('the tile map and the single view build the same document, but for the viewing device pill and the layers', () => {
    const rich: OverlayConfig = { ...placed, layers: ['objects'], audioMeter: 'bottom-right', occupancy: 'top-right' }
    const single = singleViewOverlayFor(rich, 1, 'large', 'bottom-center')
    const tile = buildTileOverlayMap([{ deviceId: 1, overlay: rich }], 'large')['1']
    const { deviceInfo, layers, ...sharedSingle } = single ?? {}
    expect(deviceInfo).toBe('bottom-center')
    expect(layers).toEqual(['objects'])
    expect(tile).toEqual(sharedSingle)
    expect(tile).not.toHaveProperty('deviceInfo')
    expect(tile).not.toHaveProperty('layers')
  })

  it('a readout scoped to another camera is not drawn on this one', () => {
    const other: OverlayConfig = { ...placed, readouts: [{ ...pinned, scope: 2 }] }
    expect(singleViewOverlayFor(other, 1, 'medium', 'off')?.readouts).toBeUndefined()
    expect(singleViewOverlayFor(other, 2, 'medium', 'off')?.readouts).toHaveLength(1)
  })
})

describe('singleViewOverlayFor', () => {
  it('says nothing when nothing is placed, even with a size chosen', () => {
    expect(singleViewOverlayFor(bare, 1, 'large', 'off')).toBeNull()
  })

  it('lists the faded overlays, readouts included, so the page follows the auto-hiding controls', () => {
    const faded = setFade(setFade(placed, 'doorbell', true), 'cameraName', true)
    const withFadedReadout: OverlayConfig = { ...faded, readouts: [{ ...pinned, fade: true }] }
    const fade = singleViewOverlayFor(withFadedReadout, 1, 'medium', 'off')?.fade ?? []
    expect([...fade].sort()).toEqual(['cameraName', 'doorbell', `readout:${pinned.id}`].sort())
  })

  it('carries the device pill position when the operator placed it', () => {
    expect(singleViewOverlayFor(bare, 1, 'medium', 'bottom-center')?.deviceInfo).toBe('bottom-center')
  })
})

describe('deviceInfo appears once per wall', () => {
  it('no tile of a wall ever carries it: the wall draws ONE pill itself', () => {
    const map = buildTileOverlayMap([
      { deviceId: 1, overlay: placed },
      { deviceId: 2, overlay: placed },
    ])
    expect(Object.keys(map)).toHaveLength(2)
    for (const tile of Object.values(map)) {
      expect(tile.deviceInfo).toBeUndefined()
    }
  })
})

describe('what only the single view adds to the wire', () => {
  it('sends the non-zero size steps, keyed by indicator id, and nothing for step 0', () => {
    const stepped = setSizeStep(setSizeStep(placed, 'cameraName', -2), 'doorbell', 1)
    expect(singleViewOverlayFor(stepped, 1, 'medium', 'off')?.sizeSteps).toEqual({ cameraName: -2, doorbell: 1 })
    expect(singleViewOverlayFor(placed, 1, 'medium', 'off')?.sizeSteps).toBeUndefined()
  })

  it('carries the local rename only while the name pill is placed', () => {
    expect(singleViewOverlayFor(placed, 1, 'medium', 'off', { cameraNameText: 'Porta' })?.cameraNameText).toBe('Porta')
    const noName = { ...placed, cameraName: 'off' as const }
    expect(singleViewOverlayFor(noName, 1, 'medium', 'off', { cameraNameText: 'Porta' })?.cameraNameText).toBeUndefined()
  })

  it('carries the app words, and they alone never make a camera draw something', () => {
    expect(singleViewOverlayFor(placed, 1, 'medium', 'off', { labels: { on: 'Acceso' } })?.labels).toEqual({ on: 'Acceso' })
    expect(singleViewOverlayFor(bare, 1, 'medium', 'off', { cameraNameText: 'x', labels: { on: 'Acceso' } })).toBeNull()
  })
})

describe('the picture layers on the wire', () => {
  const withLayers: OverlayConfig = { ...bare, layers: ['objects', 'motion'] }

  it('are carried by the single view even when no indicator is placed', () => {
    expect(singleViewOverlayFor(withLayers, 1, 'medium', 'off')?.layers).toEqual(['objects', 'motion'])
  })

  it('travel with the kind words, and the words alone do not make a camera draw', () => {
    const words = { person: 'Persona' }
    expect(singleViewOverlayFor(withLayers, 1, 'medium', 'off', { kindLabels: words })?.kindLabels).toEqual(words)
    expect(singleViewOverlayFor(bare, 1, 'medium', 'off', { kindLabels: words })).toBeNull()
  })
})
