/**
 * The tone of a device as this build draws it (planning#1422): the one boundary where the hub's word enters.
 *
 * The hub may send a tone the installed types do not list yet, so the word is read as a string and only a tone from
 * this list leaves. A word nobody here knows is `primary` while the tile is lit and `muted` otherwise, so a running
 * device never looks off; no word at all is `muted`. The native side has the same rule in `GlyphTone.decode`.
 */
import type { HeroRowModel } from '@dominevo/types'
import type { DeviceTile } from '@dominevo/types/client'

export const DEVICE_TONES = ['success', 'warning', 'danger', 'primary', 'info', 'heat', 'muted'] as const
export type DeviceTone = (typeof DEVICE_TONES)[number]

export function deviceTone(raw: string | null | undefined, lit: boolean): DeviceTone {
  if (raw === null || raw === undefined || raw === '') return 'muted'
  return DEVICE_TONES.find((tone) => tone === raw) ?? (lit ? 'primary' : 'muted')
}

/** A tile's tone; the hub's own `lit` decides an unknown word, the state when an older hub does not send it. */
export function tileTone(tile: Pick<DeviceTile, 'tone' | 'state' | 'lit'>): DeviceTone {
  return deviceTone(tile.tone, tile.lit ?? tile.state === 'on')
}

/** The states of a hero row that read as lit: its model carries no `lit` of its own. */
const LIT_ROW_STATES: readonly HeroRowModel['state'][] = ['on', 'running', 'alert']

/** Whether a hero row in this state is drawn lit. */
export function rowLit(state: HeroRowModel['state']): boolean {
  return LIT_ROW_STATES.includes(state)
}

/** The tone of a hero row, or of a fact on it, which is read by the state of its row. */
export function rowTone(raw: string | null | undefined, state: HeroRowModel['state']): DeviceTone {
  return deviceTone(raw, rowLit(state))
}
