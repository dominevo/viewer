import { describe, expect, it } from 'vitest'

import { coverBox } from '../camera-picture-box.js'

describe('coverBox', () => {
  it('covers a square with a wide frame, centred, and a wide box with a tall one', () => {
    expect(coverBox({ width: 100, height: 100 }, { width: 160, height: 90 })).toEqual({ width: (160 * 100) / 90, height: 100, left: (100 - (160 * 100) / 90) / 2, top: 0 })
    expect(coverBox({ width: 160, height: 90 }, { width: 90, height: 160 })?.width).toBe(160)
  })

  it('says nothing without a size', () => {
    expect(coverBox({ width: 0, height: 90 }, { width: 16, height: 9 })).toBeNull()
    expect(coverBox({ width: 16, height: 9 }, { width: 0, height: 0 })).toBeNull()
  })
})
