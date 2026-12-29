import { describe, it, expect } from 'vitest'
import { audioScaleColors, getPaletteView, paintKind } from '../../../shared/palette.js'
import { audioPeakColor } from '../lane-paint.js'

const view = getPaletteView()
const audio = paintKind(view, 'audio')

describe('audioPeakColor', () => {
  it('is the palette audio hex: pale when quiet, saturated when loud', () => {
    const scale = audioScaleColors(view)
    expect(audioPeakColor(0)).toBe(scale[0])
    expect(audioPeakColor(1)).toBe(scale[scale.length - 1])
    expect(scale[0]?.startsWith(audio)).toBe(true)
  })

  it('every rung is the base hue at a rising opacity — never another hue', () => {
    const rungs = audioScaleColors(view)
    expect(rungs).toHaveLength(6)
    const alphas = rungs.map((c) => {
      expect(c.startsWith(audio)).toBe(true)
      return parseInt(c.slice(audio.length), 16)
    })
    expect([...alphas].sort((a, b) => a - b)).toEqual(alphas)
    expect(new Set(alphas).size).toBe(6)
  })
})
