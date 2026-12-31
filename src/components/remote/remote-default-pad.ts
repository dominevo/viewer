/**
 * The default look of the remote pad (planning#1696): which layout wears it, which keys go where and what fits the box.
 *
 * With no layout template linked, `remote.getLayout` answers one the hub derives from the device's roles. That one, and
 * only that one, is drawn as a ring with rows of large keys. The answer carries no mark, so it is known by its shape:
 * the built-in keys where the hub puts them (`remote-default-layout.ts` in the types package). A layout a person saved
 * differs and keeps its own arrangement; a hub that moves a key draws as a saved layout, never wrongly.
 *
 * Pure: no React.
 */
import { SPACING } from '../../theme/tokens.js'
import type { RemoteLayout, RemoteLayoutButton } from './remote-layout.js'

const DERIVED_COLUMNS = 6
/** The names the hub gives what it takes from its palette: a group's id, and the start of its keys' ids. */
const PALETTE = ['power', 'dpad', 'rocker-volume-v', 'rocker-channel-v', 'back-home-menu', 'media-transport', 'keypad'] as const
const PALETTE_ID = new RegExp(`^(${PALETTE.join('|')})-`)
/** Built-in role → `row,col` of the derived layout. */
const DERIVED_CELLS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    power: '0,0',
    up: '1,1', left: '2,0', ok: '2,1', right: '2,2', down: '3,1',
    volume_up: '1,3', volume_down: '2,3', channel_up: '1,4', channel_down: '2,4',
    back: '4,0', home: '4,1', menu: '4,2',
    rewind: '5,0', play: '5,1', pause: '5,2', fast_forward: '5,3', stop: '5,4',
    digit_1: '6,0', digit_2: '6,1', digit_3: '6,2', digit_4: '7,0', digit_5: '7,1', digit_6: '7,2',
    digit_7: '8,0', digit_8: '8,1', digit_9: '8,2', digit_0: '9,1',
  }),
)

/** A device's own keys: in the order the hub numbers them, row after row below the palette, wherever that starts. */
function customKeysInPlace(buttons: readonly RemoteLayoutButton[]): boolean {
  const starts = buttons.flatMap((button) => {
    const number = /^custom-(\d+)$/.exec(button.id)?.[1]
    if (number === undefined) return []
    const index = Number(number) - 1
    return [button.col === index % DERIVED_COLUMNS ? button.row - Math.floor(index / DERIVED_COLUMNS) : -1]
  })
  return starts.every((start) => start >= 0 && start === starts[0])
}

/** A layout of custom keys alone is somebody's arrangement, or draws the same as one: it keeps its own. */
export function isDefaultLayout(layout: RemoteLayout): boolean {
  return (
    layout.columns === DERIVED_COLUMNS &&
    layout.groups.every((group) => PALETTE.some((name) => name === group.id)) &&
    layout.buttons.some((button) => PALETTE_ID.test(button.id)) &&
    customKeysInPlace(layout.buttons) &&
    layout.buttons.every(
      (button) =>
        button.rowSpan === 1 &&
        button.colSpan === 1 &&
        (/^custom-\d+$/.test(button.id) || (PALETTE_ID.test(button.id) && DERIVED_CELLS.get(button.role) === `${button.row},${button.col}`)),
    )
  )
}

const POWER_ROLES: ReadonlySet<string> = new Set(['power', 'power_on', 'power_off'])
export const isPowerRole = (role: string): boolean => POWER_ROLES.has(role)

export type RingDirection = 'up' | 'down' | 'left' | 'right' | 'ok'

export interface DefaultPadKeys {
  readonly power: RemoteLayoutButton | null
  readonly ring: Readonly<Record<RingDirection, RemoteLayoutButton | null>>
  /** Back, home, menu, play/pause: those the device has. */
  readonly menuRow: readonly RemoteLayoutButton[]
  readonly volume: readonly RemoteLayoutButton[]
  readonly channel: readonly RemoteLayoutButton[]
  /** The device's other keys, four to a row. */
  readonly extras: readonly (readonly RemoteLayoutButton[])[]
  /** The number keys as a keypad. */
  readonly digits: readonly (readonly RemoteLayoutButton[])[]
}

export interface DefaultPadOptions {
  readonly hidePower?: boolean
}

/** A key drawn that no layout holds. */
function madeKey(role: string): RemoteLayoutButton {
  return { id: `pad-${role}`, role, row: 0, col: 0, rowSpan: 1, colSpan: 1 }
}

function rowsOf(keys: readonly RemoteLayoutButton[], size: number): readonly (readonly RemoteLayoutButton[])[] {
  return Array.from({ length: Math.ceil(keys.length / size) }, (_, i) => keys.slice(i * size, (i + 1) * size))
}

export function defaultPadKeys(layout: RemoteLayout, bound: ReadonlySet<string>, { hidePower = false }: DefaultPadOptions): DefaultPadKeys {
  const used = new Set<string>()
  // A key the layout does not hold stays out: whoever saved it without one did so on purpose. Made up are only the
  // keys the hub's derivation cannot hold: the single play/pause, and on a device with no `power` command its
  // separate off and on.
  const made = (role: string): RemoteLayoutButton | null => {
    if (role === 'play_pause') return madeKey(role)
    return !bound.has('power') && isPowerRole(role) ? madeKey(role) : null
  }
  const take = (role: string): RemoteLayoutButton | null => {
    if (!bound.has(role)) return null
    const key = layout.buttons.find((button) => button.role === role) ?? made(role)
    if (key !== null) used.add(role)
    return key
  }
  const present = (keys: readonly (RemoteLayoutButton | null)[]): readonly RemoteLayoutButton[] =>
    keys.filter((key): key is RemoteLayoutButton => key !== null)

  const ring = { up: take('up'), down: take('down'), left: take('left'), right: take('right'), ok: take('ok') }
  // One key in the fourth place: the single play/pause, else whichever of the two the device has.
  const playing = take('play_pause') ?? take('pause') ?? take('play')
  const back = take('back')
  // The drawing's back key is a chevron; a layout that names its own glyph keeps it.
  const menuRow = present([back === null ? null : { ...back, icon: back.icon ?? 'chevron-left' }, take('home'), take('menu'), playing])
  const volume = present([take('volume_down'), take('volume_up')])
  const channel = present([take('channel_down'), take('channel_up')])
  const power = hidePower ? null : (take('power') ?? take('power_off') ?? take('power_on'))
  const rest = layout.buttons.filter((button) => bound.has(button.role) && !used.has(button.role) && !isPowerRole(button.role))
  const isDigit = (button: RemoteLayoutButton): boolean => button.role.startsWith('digit_')
  return {
    power,
    ring,
    menuRow,
    volume,
    channel,
    extras: rowsOf(rest.filter((button) => !isDigit(button)), 4),
    digits: rowsOf(rest.filter(isDigit), 3),
  }
}

export const KEY_GAP = SPACING.md
export const SECTION_GAP = SPACING.lg
/** The line under the volume and channel keys, with its space. */
export const CAPTION_HEIGHT = 20
/** The smallest target a finger gets. */
export const TARGET = 44
/** Four arrows of a target's size and the OK between them. */
const RING_MIN = 140
const RING_MAX = 224
const RING_SHARE = 0.64
const KEY_HEIGHT_MAX = 56
const KEY_SHARE = 0.7

export interface PadShape {
  /** The ring and one row: back, home, volume down, volume up. */
  readonly compact: boolean
  readonly ring: number
  readonly keyWidth: number
  readonly keyHeight: number
  /** How many rows of other keys and of the keypad are drawn. */
  readonly extraRows: number
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** With no `height` everything is drawn; with one, the pad never grows past it while a target stays a target. */
export function padShape(width: number, height: number | undefined, keys: DefaultPadKeys): PadShape {
  const ring = Math.round(clamp(width * RING_SHARE, RING_MIN, RING_MAX))
  const keyWidth = Math.max(TARGET, Math.floor((width - KEY_GAP * 3) / 4))
  const keyHeight = Math.round(clamp(keyWidth * KEY_SHARE, TARGET, KEY_HEIGHT_MAX))
  const full = { compact: false, ring, keyWidth, keyHeight }
  if (height === undefined) return { ...full, extraRows: Number.POSITIVE_INFINITY }
  const row = keyHeight + SECTION_GAP
  const captioned = keys.volume.length + keys.channel.length > 0
  const ringed = Object.values(keys.ring).some((key) => key !== null)
  const whole = (ringed ? ring : 0) + (keys.menuRow.length > 0 ? row : 0) + (captioned ? row + CAPTION_HEIGHT : 0)
  if (whole > height) {
    return { compact: true, ring: clamp(height - row, RING_MIN, ring), keyWidth, keyHeight, extraRows: 0 }
  }
  return { ...full, extraRows: Math.floor((height - whole) / row) }
}

/** The one row of the compact pad. */
export function compactRow(keys: DefaultPadKeys): readonly RemoteLayoutButton[] {
  return [...keys.menuRow.filter((key) => key.role === 'back' || key.role === 'home'), ...keys.volume]
}
