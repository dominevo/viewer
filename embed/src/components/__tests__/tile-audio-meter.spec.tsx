/**
 * The dBFS number lives INSIDE the meter: over the bars, never beside them, so
 * the chip is the size of its bars whatever the text says.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TileAudioMeter } from '../TileIndicators'
import { AUDIO_LEVEL_STEPS, formatAudioMeterLabel, meterBarsExtent } from '../../embed/tile-overlays'

vi.mock('@dominevo/ui-library', () => ({ useLiveEvent: () => undefined }))
afterEach(cleanup)

function meter(anchor: 'top-center' | 'left-center' | 'top-left', dbfs: number | null) {
  render(<TileAudioMeter deviceId={1} anchor={anchor} playbackDbfs={dbfs} />)
  const value = screen.getByTestId('tile-audio-meter-value')
  const bars = value.parentElement as HTMLElement
  const chip = bars.parentElement as HTMLElement
  return { value, bars, chip }
}

describe('TileAudioMeter draws the number over its bars', () => {
  it.each([
    ['top-center', '-12 dBFS'],
    ['left-center', '-12'],
    ['top-left', '-12'],
  ] as const)('%s: the number is laid over the segments and adds nothing to the chip', (anchor, text) => {
    const { value, bars, chip } = meter(anchor, -12.2)
    expect(value.textContent).toBe(text)
    // One child in the chip (the bars box), the segments and the number inside it.
    expect(chip.children).toHaveLength(1)
    expect(bars.children).toHaveLength(AUDIO_LEVEL_STEPS + 1)
    expect(value.style.position).toBe('absolute')
    expect(value.style.inset).toMatch(/^0/)
  })

  it('silence shows the placeholder, in every orientation', () => {
    for (const anchor of ['top-center', 'left-center', 'top-left'] as const) {
      expect(meter(anchor, null).value.textContent).toBe('—')
      cleanup()
    }
  })
})

describe('the number fits the room the bars leave', () => {
  // 9 `ov` units of type, a digit or letter at most 0.62em wide (system-ui bold),
  // plus the minus: the widest label a reading can produce is -60 dBFS.
  const FONT = 9
  const EM = 0.62
  it.each([
    ['horizontal', -60],
    ['vertical', -60],
    ['compact', -60],
  ] as const)('%s: the widest label is narrower than the bars box', (orientation, dbfs) => {
    const label = formatAudioMeterLabel(dbfs, orientation === 'horizontal' ? 'full' : 'short')
    expect(label.length * FONT * EM).toBeLessThan(meterBarsExtent(orientation).width)
    expect(FONT * 1.2).toBeLessThan(meterBarsExtent(orientation).height)
  })
})
