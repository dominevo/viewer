import { describe, it, expect } from 'vitest'
import { clampZoomIndex, ZOOM_LEVELS } from '../zoom-levels.js'

describe('clampZoomIndex', () => {
  it('clamps to the valid range and floors fractional input', () => {
    expect(clampZoomIndex(-5)).toBe(0)
    expect(clampZoomIndex(0)).toBe(0)
    expect(clampZoomIndex(99)).toBe(ZOOM_LEVELS.length - 1)
    expect(clampZoomIndex(1.9)).toBe(1)
  })
})
