/**
 * workspace-options — what the control bar of the camera page's wall set, as the session store keeps it
 * (`workspace-store.ts`). How it combines with the primary camera's documents is the wall's own
 * (`screens/camera-detail/workspace-wall-options.ts`).
 */
import type { OverlayConfig } from '../lib/overlay-config.js'
import type { OverlayPosition } from '../lib/overlay-position.js'
import type { GridHighlightSettings, GridLayout } from './grid-store.js'
import type { StreamQuality } from './settings-store.js'

/** What the bar has said, field by field. Absent ⇒ the primary's value. */
export interface WorkspaceWallOptions {
  readonly quality?: StreamQuality
  /** `'auto'` keeps the wall's own split (the primary enlarged); a number pins
   *  that many columns, evenly. */
  readonly layout?: GridLayout
  /** The highlight TRIGGERS the bar's menu edited. Merged over the primary's. */
  readonly highlight?: Partial<GridHighlightSettings>
  /** The overlay document the bar's Overlay menu edited — this wall's copy of
   *  the single view's, for every tile. */
  readonly overlay?: OverlayConfig
  /** Where the viewing device's pill sits on the whole wall. */
  readonly deviceInfo?: OverlayPosition
  readonly activeOnly?: boolean
}

export const NO_WALL_OPTIONS: WorkspaceWallOptions = {}
