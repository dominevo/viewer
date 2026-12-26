import { describe, expect, expectTypeOf, it, vi } from 'vitest'

import { appIconFor } from '../../apps/app-icons.js'
import { FilterChip as ViewerFilterChip } from '../../components/ui/FilterChip.js'
import { SheetIconButton as ViewerSheetIconButton } from '../../components/ui/SheetHeader.js'
import { Layers } from '../../lib/icons.js'
import { FilterChip, SheetIconButton, type KitFilterChipProps } from '../kit-controls.js'

describe('kit icon-name wrappers', () => {
  it('SheetIconButton hands the viewer button the glyph of the catalog name, and every other prop through', () => {
    const onPress = vi.fn()
    const element = SheetIconButton({ icon: 'chevron-left', label: 'Previous', onPress, tone: 'danger', testID: 'prev' })
    expect(element.type).toBe(ViewerSheetIconButton)
    expect(element.props).toEqual({ icon: appIconFor('chevron-left'), label: 'Previous', onPress, tone: 'danger', testID: 'prev' })
  })

  it('FilterChip maps the name, and passes no icon when none is given', () => {
    const onPress = vi.fn()
    const withIcon = FilterChip({ label: 'Calendars', active: true, onPress, icon: 'calendar' })
    expect(withIcon.type).toBe(ViewerFilterChip)
    expect(withIcon.props.icon).toBe(appIconFor('calendar'))
    const bare = FilterChip({ label: 'Calendars', active: false, onPress })
    expect('icon' in bare.props).toBe(false)
  })

  it('an app is not offered the look of the Library bar', () => {
    // Checked by the compiler (`ts-check`), not at run time.
    expectTypeOf<KitFilterChipProps>().not.toHaveProperty('look')
  })

  it('an unknown name draws the neutral glyph, not nothing', () => {
    expect(SheetIconButton({ icon: 'no-such-icon-name', label: 'x', onPress: vi.fn() }).props.icon).toBe(Layers)
  })

  it('every icon the Calendar and Intercom apps draw resolves to a real glyph', () => {
    const names = ['calendar', 'chevron-left', 'chevron-right', 'fold-vertical', 'unfold-vertical', 'list', 'plus', 'align-left', 'clock', 'lock', 'map-pin', 'mic', 'bell-off', 'radio', 'smartphone', 'users']
    for (const name of names) {
      const glyph = appIconFor(name)
      expect(glyph === Layers, `${name} fell back to the neutral glyph`).toBe(false)
    }
  })
})
