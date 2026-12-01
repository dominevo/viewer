/**
 * The device-info pill draws a glyph beside each value — clock, battery, link —
 * as the app's own pill does (planning#865). The single view lost them when its
 * indicators moved into the embed; these pin the glyph each state picks.
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TileDeviceInfo } from '../TileIdentityIndicators'
import { DEFAULT_TILE_LABELS } from '../../embed/tile-labels'
import { parseDeviceInfo, type DeviceInfo } from '../../embed/device-info'

afterEach(cleanup)

function glyphOf(testId: string): string | null {
  return screen.getByTestId(testId).querySelector('svg')?.getAttribute('data-glyph') ?? null
}

function draw(info: unknown): void {
  const parsed: DeviceInfo | undefined = parseDeviceInfo(info)
  render(<TileDeviceInfo info={parsed} labels={DEFAULT_TILE_LABELS} />)
}

describe('TileDeviceInfo glyphs', () => {
  it('the clock carries the clock glyph', () => {
    draw({ locale: 'en', battery: null, network: null })
    expect(glyphOf('tile-device-info-clock')).toBe('clock')
  })

  it.each([
    [{ percentage: 80, charging: false }, 'batteryFull'],
    [{ percentage: 10, charging: false }, 'batteryLow'],
    [{ percentage: 10, charging: true }, 'batteryCharging'],
  ] as const)('battery %o → %s', (battery, glyph) => {
    draw({ locale: 'en', battery, network: null })
    expect(glyphOf('tile-device-info-battery')).toBe(glyph)
  })

  it.each([
    ['wifi', 'wifi'],
    ['cellular', 'cellular'],
    ['ethernet', 'ethernet'],
    ['offline', 'wifiOff'],
    ['other', 'wifi'],
  ] as const)('network %s → %s', (kind, glyph) => {
    draw({ locale: 'en', battery: null, network: { kind, strengthPct: null, label: 'x' } })
    expect(glyphOf('tile-device-info-network')).toBe(glyph)
  })
})
