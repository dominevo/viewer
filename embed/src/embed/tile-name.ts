/**
 * tile-name — how the grid's `showName` setting reaches the shared `cameraName`
 * row. The tile has no name bar of its own: the camera's name is the same row
 * the single view draws, at the camera's own anchor, in its own size step.
 *
 *  - `showName` on  → the row is always there.
 *  - `showName` off → the row is flagged `fade`, so it appears only while the
 *    tile's tap-to-reveal controls are up (the old transient name bar).
 *
 * The name text is the camera's own: the app sends the local rename as
 * `cameraNameText`; else the hub's name the page read (`name`, only when the hub
 * answered with one — never a composed "Camera <id>"); else the row resolves
 * `identity.name` itself.
 * Pure — no React.
 */
import type { TileOverlayConfig } from './embed-grid-config'
import type { OverlayAnchor } from './tile-overlays'

/** Where the name sits when a camera's overlay did not place it. */
export const TILE_NAME_DEFAULT_ANCHOR: OverlayAnchor = 'top-left'

export function withTileName(
  overlay: TileOverlayConfig | undefined,
  tile: { readonly showName: boolean; readonly name: string | undefined },
): TileOverlayConfig {
  const base: TileOverlayConfig = overlay ?? {}
  const others = (base.fade ?? []).filter((id) => id !== 'cameraName')
  const fade = tile.showName ? others : [...others, 'cameraName']
  const { fade: _previous, ...rest } = base
  return {
    ...rest,
    cameraName: base.cameraName ?? TILE_NAME_DEFAULT_ANCHOR,
    ...(base.cameraNameText ?? tile.name) !== undefined ? { cameraNameText: base.cameraNameText ?? tile.name } : {},
    ...(fade.length > 0 ? { fade } : {}),
  }
}

/**
 * The `chrome=watch` tile: the camera's name is never drawn — not always, not faded in on reveal, not from a
 * per-camera overlay's own placement or text.
 */
export function withoutTileName(overlay: TileOverlayConfig | undefined): TileOverlayConfig {
  const { cameraName: _anchor, cameraNameText: _text, fade, ...rest } = overlay ?? {}
  const others = (fade ?? []).filter((id) => id !== 'cameraName')
  return others.length > 0 ? { ...rest, fade: others } : rest
}

/**
 * The `chrome=watch` tile asks the hub nothing but its own camera: the live token is pinned to that camera and its
 * methods (planning#1439), and the viewers pill reads `streamBroker.getLiveViewerCounts`, a call it refuses. The
 * indicator is dropped from the placement, so nothing polls (the poller starts with its first subscriber).
 */
export function withoutViewers(overlay: TileOverlayConfig): TileOverlayConfig {
  const { viewers: _anchor, fade, ...rest } = overlay
  const others = (fade ?? []).filter((id) => id !== 'viewers')
  return others.length > 0 ? { ...rest, fade: others } : rest
}
