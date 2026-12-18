/**
 * record-menu — what the REC button's menu offers.
 *
 * The button used to START one thing; now it opens a short list, and WHICH list
 * is a rule of the mode and the role:
 *
 *   • live      — a snapshot of the picture on screen, plus the live clip
 *                 recording this button has always started (kept: removing a
 *                 working feature was not part of the redesign).
 *   • playback  — select a period to export, a snapshot, and — admins only —
 *                 delete a recorded period.
 *
 * Pure, so "a non-admin never sees Delete" is asserted, not read off JSX.
 */
import type { PlaybackMachineMode } from '@dominevo/ui-library/playback'

export type RecordMenuAction = 'snapshot' | 'selectExport' | 'deleteRecording' | 'recordLive'

export interface RecordMenuInput {
  readonly mode: PlaybackMachineMode
  /** The hub has CONFIRMED an admin (`useIsAdmin`): unknown is false. */
  readonly isAdmin: boolean
  /** The player can hand over its current frame. */
  readonly canSnapshot: boolean
  /** A selection can be armed here (recorded mode with a known epoch). */
  readonly canSelect: boolean
  /** The live clip recorder is wired (live mode, a picture to record). */
  readonly canRecordLive: boolean
}

export function resolveRecordMenu(input: RecordMenuInput): readonly RecordMenuAction[] {
  if (input.mode === 'live') {
    return [
      ...(input.canSnapshot ? (['snapshot'] as const) : []),
      ...(input.canRecordLive ? (['recordLive'] as const) : []),
    ]
  }
  return [
    ...(input.canSelect ? (['selectExport'] as const) : []),
    ...(input.canSnapshot ? (['snapshot'] as const) : []),
    ...(input.canSelect && input.isAdmin ? (['deleteRecording'] as const) : []),
  ]
}

/**
 * How far behind "now" a live training frame is taken. The hub decodes the
 * still from the RECORDING, which trails the live edge by the segment being
 * written; asking for the instant itself is refused as unavailable.
 */
export const LIVE_TRAINING_LAG_MS = 5_000

/**
 * The instant "send this frame to training" freezes, or `null` when there is
 * none. Always available: on a recorded frame it is the playhead (playing,
 * paused or with a selection armed alike — the hub decodes any recorded
 * instant); at the live edge it is the recording's newest moment, `now` minus
 * the lag. The gate used to demand "paused, recorded, nothing armed", so the
 * row was dimmed or absent in every other state.
 */
export function trainingFrameInstant(input: {
  readonly playheadMs: number | null
  readonly isLive: boolean
  readonly nowMs: number
}): number | null {
  if (input.playheadMs !== null) return input.playheadMs
  return input.isLive ? input.nowMs - LIVE_TRAINING_LAG_MS : null
}
