/**
 * overlay-view — the client-driven STATE of the overlay component that is not
 * a config: the safe-area insets it must keep clear, and what the transport
 * state hides. Pure — no React.
 */
import type { PlaybackOverlayFrame } from '../../../src/playback-overlay/playback-overlay-source'

/** The recorded frame as the embed draws it: the stored-track frame plus the
 *  level from its own held range, which does not depend on `availability`. */
export type RecordedPlaybackFrame = PlaybackOverlayFrame & { readonly audioDbfs: number | null }

/** The client's safe-area padding, in px: what its own chrome keeps clear of
 *  the notch, the home bar and a side timeline. Added to the stack gutter. */
export interface Insets {
  readonly top: number
  readonly left: number
  readonly right: number
  readonly bottom: number
}

export const NO_INSETS: Insets = { top: 0, left: 0, right: 0, bottom: 0 }

function px(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

/** Narrow a wire value to insets; anything else is no inset at all. */
export function parseInsets(v: unknown): Insets {
  if (typeof v !== 'object' || v === null) return NO_INSETS
  const r: Record<string, unknown> = { ...v }
  return { top: px(r['top']), left: px(r['left']), right: px(r['right']), bottom: px(r['bottom']) }
}

/** What the transport says about the picture under the indicators. */
export interface OverlayGate {
  /** The LIVE stream is held (paused on a poster). Meaningless in playback. */
  readonly livePaused: boolean
  /** Recorded playback's frame; absent = the live edge. */
  readonly playback: PlaybackOverlayFrame | undefined
}

/** Identity and diagnostics stay whatever the transport does. */
const ALWAYS = new Set<string>(['cameraName', 'stats', 'deviceInfo'])

/**
 * True when an indicator must not draw right now — the single view's old
 * gates, in one place. The live feeds describe what the camera sees NOW, so a
 * held live stream shows none of them; recorded playback draws what the hub
 * stored (motion and occupancy only when that range is known; the audio meter
 * always, with a dash where there is no level), and has no doorbell, viewers or
 * hub lines (they are live facts).
 */
export function isGatedOut(id: string, gate: OverlayGate): boolean {
  if (ALWAYS.has(id)) return false
  const playback = gate.playback
  if (playback === undefined) return gate.livePaused
  if (id === 'motionBadge' || id === 'occupancy') return playback.availability !== 'known'
  if (id === 'audioMeter') return false
  return true
}
