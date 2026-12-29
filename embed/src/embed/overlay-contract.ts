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
 *    controls are showing. The indicators the config flags `fade`
 *    go away with them. `setPictureOnly(boolean)`: the picture is zoomed in, so
 *    everything over it goes, placed by the config or by the hub.
 * 4. DEVICE INFO — `setDeviceInfo` ({@link DeviceInfo}): the VIEWING device's
 *    battery and link, which only the client can know. Drawn at
 *    `overlay.deviceInfo`, in the single view only (a wall carries one pill of
 *    its own).
 *
 *    THE ONE EXCEPTION to "the page reads every value itself": a WebView cannot
 *    read the phone's battery level or its network link, so these facts travel
 *    from the client. Everything else an indicator shows comes from the hub on
 *    the page's own connection.
 * 5. INSETS — `setInsets({ top, left, right, bottom })` (`overlay-view`): the
 *    safe area the client's own chrome keeps clear (notch, home bar, a side
 *    timeline in landscape). Added to the stack gutter on each edge, so the
 *    indicators sit where the client's own stack sat.
 * 6. LIVE PAUSED — `setLivePaused(boolean)`: the LIVE stream is held. The live
 *    indicators step aside (`overlay-view.isGatedOut`); the camera name, the
 *    stream stats and the device pill stay. Recorded playback needs no flag:
 *    the page knows it is playing back, and draws only what the hub stored.
 * 7. WORDS — the config's `labels` (`tile-labels`): every word the indicators
 *    write (On/Off, Ringing, "Ring {{time}} ago", Offline) in the client's
 *    language, per label, English when absent. No literal reaches the screen.
 * 8. CAMERA NAME — the config's `cameraNameText`: the name the client shows
 *    when it differs from the hub's (the operator's local rename), which the
 *    page cannot read. The dot beside it (state, recording mode, the moon of a
 *    sleeping camera) is the page's own, from the hub.
 * 9. TAP ON THE AUDIO METER — the page posts `{ type: 'overlayPress', id:
 *    'audioMeter' }` to the client, which opens ITS placement picker. The page
 *    draws the meter but never owns the picker: where an indicator lives is the
 *    client's setting. Single view only: a wall tile draws the meter but sends
 *    no press. Only the meter takes taps; the rest of the stack is
 *    `pointer-events: none`.
 * 10. PLAYBACK — there is NOTHING to send. In recorded playback the embed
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
  setPictureOnly: 'setPictureOnly',
  setDeviceInfo: 'setDeviceInfo',
  setInsets: 'setInsets',
  setLivePaused: 'setLivePaused',
} as const
