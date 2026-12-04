import { describe, expect, it } from 'vitest'

import { detailFrameTop } from '../frame-top.js'
import { homeBarHeight } from '../../../navigation/bar-kind.js'

describe('detailFrameTop', () => {
  it('fill is immersive: the frame spends nothing', () => {
    expect(detailFrameTop({ fill: true, barDrawn: true, insetTop: 59, railShown: false })).toBe(0)
  })

  it('the phone bar spends the inset and its 48', () => {
    expect(detailFrameTop({ fill: false, barDrawn: true, insetTop: 59, railShown: false })).toBe(59 + homeBarHeight('phone'))
  })

  it('beside the rail the bar is the wide 56', () => {
    expect(detailFrameTop({ fill: false, barDrawn: true, insetTop: 0, railShown: true })).toBe(homeBarHeight('wide'))
  })

  it('before the frame has claimed the bar, the screen spends only the inset itself', () => {
    expect(detailFrameTop({ fill: false, barDrawn: false, insetTop: 59, railShown: false })).toBe(59)
  })
})
