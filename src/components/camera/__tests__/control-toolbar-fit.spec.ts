import { describe, it, expect } from 'vitest'
import {
  fitControlToolbar,
  requiredLength,
  CONTROL_SIZE,
  CONTROL_SIZE_SMALL,
  CONTROL_GAP,
  CONTROL_GAP_TIGHT,
} from '../control-toolbar-fit.js'

const SET = { buttons: 12, badges: 3, separators: 2 }

describe('fitControlToolbar', () => {
  it('before the first layout it keeps the first step and never scrolls', () => {
    expect(fitControlToolbar({ ...SET, available: null })).toEqual({
      size: CONTROL_SIZE,
      gap: CONTROL_GAP,
      steps: [],
      scroll: false,
    })
  })

  it('a roomy axis applies no step', () => {
    const need = requiredLength(SET, CONTROL_SIZE, CONTROL_GAP)
    expect(fitControlToolbar({ ...SET, available: need }).steps).toEqual([])
  })

  it('one point short applies the gap step only', () => {
    const need = requiredLength(SET, CONTROL_SIZE, CONTROL_GAP)
    expect(fitControlToolbar({ ...SET, available: need - 1 })).toEqual({
      size: CONTROL_SIZE,
      gap: CONTROL_GAP_TIGHT,
      steps: ['tight'],
      scroll: false,
    })
  })

  it('shrinks the controls next, cumulatively', () => {
    const tight = requiredLength(SET, CONTROL_SIZE, CONTROL_GAP_TIGHT)
    expect(fitControlToolbar({ ...SET, available: tight - 1 })).toEqual({
      size: CONTROL_SIZE_SMALL,
      gap: CONTROL_GAP_TIGHT,
      steps: ['tight', 'small'],
      scroll: false,
    })
  })

  it('scrolls, rather than overflowing, when even the last step does not fit', () => {
    const small = requiredLength(SET, CONTROL_SIZE_SMALL, CONTROL_GAP_TIGHT)
    const fit = fitControlToolbar({ ...SET, available: small - 1 })
    expect(fit.scroll).toBe(true)
    expect(fit.size).toBe(CONTROL_SIZE_SMALL)
  })

  it('a 390 pt phone compacts (gap only) a nine-button set and scrolls a twelve-button one', () => {
    const nine = fitControlToolbar({ available: 390 - 24, buttons: 9, badges: 3, separators: 2 })
    expect(nine.scroll).toBe(false)
    expect(nine.steps).toEqual(['tight'])
    expect(fitControlToolbar({ available: 390 - 24, buttons: 12, badges: 3, separators: 2 }).scroll).toBe(true)
  })
})
