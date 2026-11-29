import { describe, it, expect } from 'vitest'
import { resolveGridOptions } from '../grid-store.js'
import { OVERLAY_DEFAULTS, parseOverlayConfig } from '../../components/camera/overlay/overlay-config.js'

describe('a grid carries its OWN copy of the single view overlay document', () => {
  it('a grid that never stored one resolves the single view defaults, motion layer OFF as before', () => {
    const o = resolveGridOptions(undefined).overlay
    expect(o).toEqual({ ...OVERLAY_DEFAULTS, layers: [] })
  })

  it('a stored document is parsed with the same parser the single view uses', () => {
    const o = resolveGridOptions({ overlay: { audioMeter: 'bottom-left', stats: 'top-left' } }).overlay
    expect(o.audioMeter).toBe('bottom-left')
    expect(o.stats).toBe('top-left')
    expect(o).toEqual({ ...parseOverlayConfig({ audioMeter: 'bottom-left', stats: 'top-left' }), layers: [] })
  })

  it('the layer set is the document\'s: `layers` mirrors it', () => {
    const r = resolveGridOptions({ overlay: { layers: ['motion', 'objects'] } })
    expect(r.layers).toEqual(['motion', 'objects'])
    expect(r.overlay.layers).toEqual(['motion', 'objects'])
  })

  it('a grid stored before the document keeps the layers it had', () => {
    const r = resolveGridOptions({ layers: ['objects'] })
    expect(r.overlay.layers).toEqual(['objects'])
  })
})
