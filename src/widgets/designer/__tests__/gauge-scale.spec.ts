import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PALETTE_ROLES } from '../../../theme/palette-roles.js'
import { THEME } from '../../../theme/tokens.js'
import { GAUGE_SCALE_ROLES, scaleColor, type GaugeScale } from '../gauge-scale.js'

const COLORS = THEME.dark
const twoStops: GaugeScale = { mode: 'gradient', from: 'info', to: 'danger' }
const threeStops: GaugeScale = { mode: 'value', from: 'info', mid: 'warning', to: 'danger' }

describe('scaleColor (DrawGaugeScale.color in the Swift renderer)', () => {
  it('runs from the first role at 0 to the last at 1', () => {
    expect(scaleColor(COLORS, twoStops, 0)).toBe(COLORS.info)
    expect(scaleColor(COLORS, twoStops, 1)).toBe(COLORS.danger)
  })

  it('mixes channel by channel, rounding like PaletteColor.mixed', () => {
    // info #60a5fa, danger #f87171 at 0.5: (0x60+0xf8)/2 = 172, (0xa5+0x71)/2 = 139, (0xfa+0x71)/2 = 181.5 -> 182
    expect(scaleColor(COLORS, twoStops, 0.5)).toBe('#ac8bb6')
  })

  it('passes through the middle role at 0.5 and clamps outside the range', () => {
    expect(scaleColor(COLORS, threeStops, 0.5)).toBe(COLORS.warning)
    expect(scaleColor(COLORS, threeStops, -4)).toBe(COLORS.info)
    expect(scaleColor(COLORS, threeStops, 9)).toBe(COLORS.danger)
  })

  it('offers only roles the Swift renderer resolves (PaletteRole.named)', () => {
    expect([...GAUGE_SCALE_ROLES]).toEqual([...PALETTE_ROLES])
    const swift = readFileSync(join(__dirname, '../../../../modules/push-kit/ios/Core/WidgetDesign.swift'), 'utf8')
    for (const role of GAUGE_SCALE_ROLES) expect(swift.includes(`case "${role}": return .${role}`), role).toBe(true)
  })
})
