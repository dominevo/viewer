/** The default look of the remote pad (planning#1696): which layout wears it, which keys go where, what fits. */
import { describe, expect, it } from 'vitest'
import { deriveDefaultLayout } from '@dominevo/types'

import { defaultPadKeys, isDefaultLayout, padShape, type DefaultPadKeys } from '../remote-default-pad.js'
import { drawnLayout, parseRemoteLayout, type RemoteLayout } from '../remote-layout.js'

const TV = [
  'power', 'up', 'down', 'left', 'right', 'ok', 'back', 'home', 'menu', 'volume_up', 'volume_down', 'mute',
  'channel_up', 'channel_down', 'rewind', 'play', 'pause', 'fast_forward', 'stop',
  'digit_1', 'digit_2', 'digit_3', 'digit_4', 'digit_5', 'digit_6', 'digit_7', 'digit_8', 'digit_9', 'digit_0',
] as const

/** The layout the hub answers when no template is linked, from the hub's own derivation. */
function hubDefault(roles: readonly string[], customs: readonly { role: string; label: string }[] = []): RemoteLayout {
  const all = new Set([...roles, ...customs.map((c) => c.role)])
  const layout = parseRemoteLayout(deriveDefaultLayout((role) => all.has(role), customs))
  if (layout === null) throw new Error('the hub derives no layout from these roles')
  return layout
}

const roles = (keys: readonly { readonly role: string }[]): string[] => keys.map((key) => key.role)

function padOf(bound: readonly string[], options: { hidePower?: boolean } = {}): DefaultPadKeys {
  return defaultPadKeys(hubDefault(bound), new Set(bound), options)
}

describe('isDefaultLayout', () => {
  it('knows the layout the hub derives, whatever the device has', () => {
    expect(isDefaultLayout(hubDefault(TV))).toBe(true)
    expect(isDefaultLayout(hubDefault(['volume_up', 'volume_down']))).toBe(true)
    expect(isDefaultLayout(hubDefault(['up', 'ok'], [{ role: 'custom:night', label: 'Night' }]))).toBe(true)
  })

  it('a saved layout with a key moved, another width or a key of its own is not it', () => {
    const layout = hubDefault(TV)
    const moved = { ...layout, buttons: layout.buttons.map((b) => (b.role === 'mute' ? { ...b, row: 9, col: 5 } : b.role === 'back' ? { ...b, col: 3 } : b)) }
    expect(isDefaultLayout(moved)).toBe(false)
    expect(isDefaultLayout({ ...layout, columns: 4 })).toBe(false)
    expect(isDefaultLayout({ ...layout, buttons: [...layout.buttons, { id: 'mine', role: 'info', row: 12, col: 0, rowSpan: 1, colSpan: 1 }] })).toBe(false)
  })
})

describe('a saved layout keeps its own arrangement', () => {
  it('one made of the derived keys without Power does not get Power back', () => {
    const derived = hubDefault(TV)
    const saved = { ...derived, buttons: derived.buttons.filter((button) => button.role !== 'power') }
    expect(defaultPadKeys(saved, new Set(TV), {}).power).toBeNull()
  })

  it('a key left out of it is not made up, only the single play/pause is', () => {
    const derived = hubDefault(TV)
    const saved = { ...derived, buttons: derived.buttons.filter((button) => button.role !== 'back' && button.role !== 'up') }
    const pad = defaultPadKeys(saved, new Set([...TV, 'play_pause']), {})
    expect(pad.ring.up).toBeNull()
    expect(roles(pad.menuRow)).toEqual(['home', 'menu', 'play_pause'])
  })

  it('one made only of custom keys is not the default', () => {
    const customs = [{ role: 'custom:a', label: 'A' }, { role: 'custom:b', label: 'B' }]
    const derived = hubDefault([], customs)
    const [first, second] = derived.buttons
    const arranged = { ...derived, rows: 3, buttons: [{ ...first!, row: 2, col: 4 }, { ...second!, row: 0, col: 1 }] }
    expect(isDefaultLayout(arranged)).toBe(false)
  })

  it('one of custom keys alone keeps its grid even with each id where the hub would put it', () => {
    const derived = hubDefault([], [{ role: 'custom:a', label: 'A' }, { role: 'custom:b', label: 'B' }])
    const [first, second] = derived.buttons
    const swapped = { ...derived, buttons: [{ ...first!, role: second!.role }, { ...second!, role: first!.role }] }
    expect(isDefaultLayout(swapped)).toBe(false)
  })

  it('custom keys moved among derived ones make it a saved layout', () => {
    const derived = hubDefault(['up', 'ok'], [{ role: 'custom:night', label: 'Night' }])
    const moved = { ...derived, buttons: derived.buttons.map((b) => (b.role === 'custom:night' ? { ...b, col: 4 } : b)) }
    expect(isDefaultLayout(moved)).toBe(false)
  })
})

describe('a device with no `power` command (an imported IR remote)', () => {
  it('with power_on and power_off keeps its Power key, though the hub layout cannot hold it', () => {
    expect(padOf(['up', 'ok', 'power_on', 'power_off']).power?.role).toBe('power_off')
  })

  it('with power_off only keeps it too, and with power_on only', () => {
    expect(padOf(['up', 'ok', 'power_off']).power?.role).toBe('power_off')
    expect(padOf(['up', 'ok', 'power_on']).power?.role).toBe('power_on')
  })

  it('with `power` bound, a saved layout without it does not get power_off in its place', () => {
    const bound = [...TV, 'power_on', 'power_off']
    const derived = hubDefault(bound)
    const saved = { ...derived, buttons: derived.buttons.filter((button) => button.role !== 'power') }
    expect(defaultPadKeys(saved, new Set(bound), {}).power).toBeNull()
  })
})

describe('defaultPadKeys', () => {
  it('puts the ring, the two rows and the power where the drawing has them', () => {
    const pad = padOf(TV)
    expect(roles(pad.menuRow)).toEqual(['back', 'home', 'menu', 'pause'])
    expect(pad.menuRow[0]?.icon).toBe('chevron-left')
    expect(roles(pad.volume)).toEqual(['volume_down', 'volume_up'])
    expect(roles(pad.channel)).toEqual(['channel_down', 'channel_up'])
    expect(pad.power?.role).toBe('power')
    expect([pad.ring.up, pad.ring.down, pad.ring.left, pad.ring.right, pad.ring.ok].map((k) => k?.role)).toEqual(['up', 'down', 'left', 'right', 'ok'])
  })

  it('every other key the device has is still there, once', () => {
    const pad = padOf(TV)
    // The hub's derived layout has no mute key.
    expect(pad.extras.flatMap(roles)).toEqual(['rewind', 'play', 'fast_forward', 'stop'])
    expect(pad.extras.map((row) => row.length)).toEqual([4])
    expect(pad.digits.map(roles)).toEqual([['digit_1', 'digit_2', 'digit_3'], ['digit_4', 'digit_5', 'digit_6'], ['digit_7', 'digit_8', 'digit_9'], ['digit_0']])
  })

  it('a key the device lacks has no place', () => {
    const pad = padOf(['up', 'ok', 'home', 'volume_up'])
    expect(pad.ring.down).toBeNull()
    expect(roles(pad.menuRow)).toEqual(['home'])
    expect(roles(pad.volume)).toEqual(['volume_up'])
    expect(pad.channel).toEqual([])
    expect(pad.power).toBeNull()
    expect(pad.extras).toEqual([])
  })

  it('a device with one play/pause key gets it in the fourth place, and it is not in the hub layout', () => {
    const pad = defaultPadKeys(hubDefault(['back', 'play', 'pause']), new Set(['back', 'play', 'pause', 'play_pause']), {})
    expect(roles(pad.menuRow)).toEqual(['back', 'play_pause'])
    expect(pad.extras.flatMap(roles)).toEqual(['play', 'pause'])
    expect(roles(padOf(['back', 'play']).menuRow)).toEqual(['back', 'play'])
  })

  it('draws no power when the caller draws one', () => {
    expect(padOf(TV, { hidePower: true }).power).toBeNull()
  })
})

describe('padShape', () => {
  const full = padOf(TV, { hidePower: true })

  it('with no height is the full pad', () => {
    expect(padShape(350, undefined, full)).toEqual({ compact: false, ring: 224, keyWidth: 81, keyHeight: 56, extraRows: Number.POSITIVE_INFINITY })
  })

  it('in a tile too short for the full pad is the compact one, and the ring fits what is left', () => {
    expect(padShape(360, 357, full)).toMatchObject({ compact: true, ring: 224 })
    expect(padShape(360, 240, full)).toMatchObject({ compact: true, ring: 172 })
  })

  it('a tall box keeps the full pad and takes the rows of other keys that fit', () => {
    expect(padShape(350, 400, full)).toMatchObject({ compact: false, extraRows: 0 })
    expect(padShape(350, 530, full)).toMatchObject({ compact: false, extraRows: 2 })
  })

  it('no target goes under 44 pt, however narrow or short', () => {
    const shape = padShape(180, 100, full)
    expect(shape.keyWidth).toBeGreaterThanOrEqual(44)
    expect(shape.keyHeight).toBeGreaterThanOrEqual(44)
    expect(shape.ring).toBeGreaterThanOrEqual(140)
  })
})

describe('drawnLayout: a saved layout', () => {
  const at = (row: number, col: number, colSpan = 1) => ({ row, col, rowSpan: 1, colSpan })
  const saved: RemoteLayout = {
    columns: 3,
    rows: 3,
    buttons: [
      { id: 'up', role: 'up', ...at(0, 0) },
      { id: 'mu', role: 'mute', ...at(1, 1) },
      { id: 'src', role: 'source_select', ...at(2, 0, 3) },
    ],
    groups: [
      { id: 'kept', frame: 'panel', ...at(0, 0) },
      { id: 'emptied', frame: 'panel', ...at(1, 0, 3) },
      { id: 'title', frame: 'panel', ...at(0, 2) },
    ],
  }

  it('leaves every key in its cell, without the ones the device lacks and the frame that held only those', () => {
    const drawn = drawnLayout(saved, new Set(['up']), () => false)
    expect(drawn.buttons).toEqual([saved.buttons[0], saved.buttons[2]])
    expect(drawn.groups.map((group) => group.id)).toEqual(['kept', 'title'])
    expect(drawn.rows).toBe(3)
  })

  it('leaves out a key the caller draws', () => {
    expect(drawnLayout(saved, new Set(['up', 'mute']), (role) => role === 'mute').buttons.map((b) => b.id)).toEqual(['up', 'src'])
  })
})
