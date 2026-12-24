/**
 * Render-level types of the device tile (planning#1282).
 *
 * Nothing here knows a device or a hub type: an adapter maps the server's generated tile data onto
 * these props, and the components only draw them.
 */

export type TileTone = 'success' | 'warning' | 'danger' | 'info' | 'primary' | 'heat' | 'muted'
export type TileFill = 'solid' | 'outline' | 'dashed'
export type TileBadge = 'lock' | 'alert'

/** What the glyph looks like. `icon` is a key of the icon catalog (`CatalogIcon`). */
export interface TileVisual {
  readonly icon: string
  readonly tone: TileTone
  readonly fill: TileFill
  readonly badge?: TileBadge
  /** The icon turns: a running device. */
  readonly spinning?: boolean
}

export interface TileAction {
  /** Already translated. */
  readonly label: string
  readonly onPress: () => void
  readonly disabled?: boolean
  readonly busy?: boolean
}

export interface TilePill {
  readonly icon: string
  readonly text: string
}

/** Props every tile variant shares (everything but the glyph-only one). */
export interface TileProps {
  readonly visual: TileVisual
  readonly title: string
  /** The state text ("On", "Locked", "Offline"). */
  readonly subtitle: string
  readonly action?: TileAction
  /** At most two are drawn. */
  readonly pills?: readonly TilePill[]
  readonly testID?: string
}
