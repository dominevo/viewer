/**
 * overlay-contract — the ONE message contract between a client (the native
 * app today, a Home Assistant card tomorrow) and the embed's overlay component.
 *
 * The client says WHAT and WHERE; the embed draws. Nothing here describes a
 * pixel. The component is `components/TileOverlayStacks`, mounted by BOTH
 * `EmbedPlayerPage` (the single view) and `GridTilePlayer` (a wall tile), so a
 * given config produces the same stacks in both.
 *
 * 1. CONFIG — `TileOverlayConfig` (`embed-grid-config`): which indicators are
 *    placed, at which anchor, the operator's `order` and the overlay `size`.
 *    Positions and order are the single view's own vocabulary
 *    (`overlay-stack`, shared with the app).
 * 2. RESERVED SLOTS — {@link ReservedSlots}: per anchor, the space the CLIENT's
 *    own interactive chrome (control groups, PTZ disc, anything that stays
 *    native) occupies. The embed's stack at that anchor starts after it, so
 *    nothing overlaps. Sent when the client's layout changes, never per frame.
 * 3. CONTROLS VISIBLE — `setControlsVisible(boolean)`: the client's auto-hiding
 *    controls are showing. The indicators the config flags `fade` (and the
 *    readouts flagged `fade`) go away with them.
 * 4. DEVICE INFO — `setDeviceInfo` ({@link DeviceInfo}): the VIEWING device's
 *    battery and link, which only the client can know. Drawn at
 *    `overlay.deviceInfo`, in the single view only (a wall carries one pill of
 *    its own).
 * 5. PLAYBACK — there is NOTHING to send. In recorded playback the embed
 *    reads the same stored tracks / audio history / motion episodes from the
 *    hub on its own connection and evaluates the app's shared pure source
 *    (`src/playback-overlay`) at its OWN presented clock (`playback/
 *    overlay-playback`), so indicators follow the frame on screen. The client
 *    only keeps sending the playback commands it already sends (seek, rate).
 *
 * Pure types and helpers — no React.
 */
import type { OverlayAnchor } from './tile-overlays'

/** Pixels of one anchor's corner the client's native chrome already occupies. */
export interface ReservedSlot {
  readonly width: number
  readonly height: number
}

/** Per anchor. An absent anchor reserves nothing. */
export type ReservedSlots = Readonly<Partial<Record<OverlayAnchor, ReservedSlot>>>

/** Command names the client posts to the page. One list, so a host and the
 *  page cannot name them differently. */
export const OVERLAY_COMMANDS = {
  setOverlay: 'setOverlay',
  setReservedSlots: 'setReservedSlots',
  setControlsVisible: 'setControlsVisible',
  setDeviceInfo: 'setDeviceInfo',
} as const
