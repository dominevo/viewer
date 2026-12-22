/**
 * What a preview cell draws of a device's controls (planning#1431), from the tile alone: a level, speed or setpoint
 * is a minus and a plus, a position is up, stop (when the device can) and down, otherwise the primary action's label.
 * The preview never runs them; they say what the cell will offer. A device's own level design (extra readings, custom
 * buttons) is not in the tile, so it is not drawn here.
 */
import type { DeviceTile } from '@dominevo/types/client'

export type PreviewControl =
  | { readonly kind: 'minus' }
  | { readonly kind: 'plus' }
  | { readonly kind: 'up' }
  | { readonly kind: 'stop' }
  | { readonly kind: 'down' }
  | { readonly kind: 'label'; readonly text: string }

export function previewControls(tile: DeviceTile): readonly PreviewControl[] {
  for (const secondary of tile.secondary) {
    switch (secondary.type) {
      case 'level':
      case 'speed':
      case 'setpoint':
        return [{ kind: 'minus' }, { kind: 'plus' }]
      case 'position':
        return secondary.canStop ? [{ kind: 'up' }, { kind: 'stop' }, { kind: 'down' }] : [{ kind: 'up' }, { kind: 'down' }]
      case 'modes':
        break
    }
  }
  return tile.primary === null ? [] : [{ kind: 'label', text: tile.primary.label.text }]
}

/**
 * The state line of a cell. A wide cell draws the tile's reading large on the right, so a state text that ends with
 * that reading (`On · 70%`) is cut back to the state (`On`): it is not said twice.
 */
export function stateLine(tile: DeviceTile, wide: boolean): string {
  const text = tile.stateText.text
  if (!wide || tile.value === null) return text
  const suffix = ` \u00b7 ${tile.value.text}`
  return text.endsWith(suffix) ? text.slice(0, -suffix.length) : text
}
