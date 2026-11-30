/**
 * The picture layers: one component draws them for the single view and for a
 * wall tile, live and in recorded playback, through the app's own maths.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { System } from '@dominevo/sdk'
import { TileBoxLayers } from '../TileBoxLayers'
import { DEFAULT_TILE_LABELS } from '../../embed/tile-labels'
import { frameAt, type PlaybackOverlaySourceData } from '../../../../src/playback-overlay/playback-overlay-source'
import { placeNormalizedBox } from '../../../../src/components/camera/overlay/picture-box'
import type { DetectionBox } from '../../../../src/data/detection-feed'

const live: readonly DetectionBox[] = [{ label: 'person', score: 0.8, x1: 0.1, y1: 0.2, x2: 0.5, y2: 0.8 }]

vi.mock('../box-feeds', () => ({
  useLiveDetections: () => live,
  useLiveMotionRegions: () => [],
  useLiveStationary: () => ({ objects: [], at: 0 }),
  useLiveDiscarded: () => ({ boxes: [], trace: null }),
}))

const WIDTH = 400
const HEIGHT = 200
const ASPECT = WIDTH / HEIGHT
const system = {} as System

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => WIDTH })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => HEIGHT })
})
afterEach(cleanup)

const base = { system, deviceId: 1, aspect: ASPECT, labels: DEFAULT_TILE_LABELS }
const boxes = () => screen.queryAllByTestId('detection-box')
const rectOf = (el: HTMLElement) => ({ x: parseFloat(el.style.left), y: parseFloat(el.style.top), width: parseFloat(el.style.width), height: parseFloat(el.style.height) })

const source: PlaybackOverlaySourceData = {
  coverage: 'known',
  tracks: [
    {
      id: 'a',
      className: 'person',
      firstSeen: 1_000,
      lastSeen: 5_000,
      frame: { w: 1000, h: 500 },
      samples: [
        { t: 1_000, x: 300, y: 50, w: 200, h: 100, score: 0.9 },
        { t: 3_000, x: 500, y: 150, w: 200, h: 100, score: 0.9 },
        { t: 5_000, x: 700, y: 250, w: 200, h: 100, score: 0.9 },
      ],
    },
  ],
}

describe('the single view and a tile with the same config', () => {
  it('draw the same boxes in the same places', () => {
    const overlay = { layers: ['objects'] }
    render(<TileBoxLayers {...base} overlay={overlay} />)
    const single = boxes().map((b) => rectOf(b))
    cleanup()
    render(<TileBoxLayers {...base} overlay={{}} wall={{ showBoxes: true }} />)
    const tile = boxes().map((b) => rectOf(b))
    expect(single).toHaveLength(1)
    expect(tile).toEqual(single)
    expect(single[0]).toEqual(placeNormalizedBox(live[0]!, { x: 0, y: 0, width: WIDTH, height: HEIGHT }))
  })

  it('a tile with no overlay of its own names the class from the grid dictionary', () => {
    render(<TileBoxLayers {...base} wall={{ showBoxes: true }} kindLabels={{ person: 'Persona' }} />)
    expect(screen.getByTestId('box-tag').textContent).toContain('Persona')
  })

  it('the camera\'s own words win over the grid\'s', () => {
    render(<TileBoxLayers {...base} overlay={{ layers: ['objects'], kindLabels: { person: 'Uomo' } }} kindLabels={{ person: 'Persona' }} />)
    expect(screen.getByTestId('box-tag').textContent).toContain('Uomo')
  })

  it('draw nothing when no layer is on', () => {
    render(<TileBoxLayers {...base} overlay={{ layers: [] }} />)
    expect(screen.queryByTestId('tile-box-layers')).toBeNull()
  })

  it('draw nothing over a held live edge', () => {
    render(<TileBoxLayers {...base} overlay={{ layers: ['objects'] }} livePaused />)
    expect(boxes()).toHaveLength(0)
  })
})

describe('recorded playback', () => {
  it('a frame at time t draws the boxes frameAt(t) names', () => {
    for (const t of [1_000, 3_000]) {
      const frame = frameAt(source, t)
      if (frame.availability !== 'known') throw new Error('expected a known frame')
      expect(frame.boxes.length).toBeGreaterThan(0)
      render(<TileBoxLayers {...base} overlay={{ layers: ['objects'] }} playback={frame} />)
      expect(boxes().map((b) => rectOf(b))).toEqual(
        frame.boxes.map((b) => placeNormalizedBox(b, { x: 0, y: 0, width: WIDTH, height: HEIGHT })),
      )
      cleanup()
    }
  })

  it('moves with the clock', () => {
    const at = (t: number) => {
      const frame = frameAt(source, t)
      render(<TileBoxLayers {...base} overlay={{ layers: ['objects'] }} playback={frame} />)
      const r = rectOf(boxes()[0]!)
      cleanup()
      return r
    }
    expect(at(3_000).x).toBeGreaterThan(at(1_000).x)
  })

  it('does not draw the live feed over a recorded frame', () => {
    const frame = frameAt(source, 1_000)
    render(<TileBoxLayers {...base} overlay={{ layers: ['objects'] }} playback={frame} />)
    expect(boxes()).toHaveLength(1)
    expect(boxes()[0]!.style.left).not.toBe(`${live[0]!.x1 * WIDTH}px`)
  })

  it('unknown coverage draws nothing', () => {
    const frame = frameAt({ ...source, coverage: 'unknown' }, 1_000)
    expect(frame.availability).toBe('unknown')
    render(<TileBoxLayers {...base} overlay={{ layers: ['objects', 'motion'] }} playback={frame} />)
    expect(boxes()).toHaveLength(0)
    expect(screen.queryByTestId('tile-box-layers')).toBeNull()
  })
})
