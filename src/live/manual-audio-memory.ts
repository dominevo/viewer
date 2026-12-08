/**
 * Which cameras' remembered audio choice (`camera-local` `audioOn`, read by
 * `audioOnOpen: 'last-selected'`) a MANUAL grid / wall toggle writes, and to
 * what.
 *
 * Only a gesture decides. Opening a grid, restoring stored ids and a camera
 * swap never come through here, so the memory stays the last DECISION and not a
 * copy of the last resolution (see `onToggleMute` in CameraDetailScreen).
 */

export interface CameraAudioWrite {
  readonly id: number
  readonly on: boolean
}

/** One tile's toggle: that camera, flipped from `currentlyOn`. */
export function singleAudioWrites(id: number, currentlyOn: boolean): readonly CameraAudioWrite[] {
  return [{ id, on: !currentlyOn }]
}

/** The bar's Mute all / Unmute all: every visible camera gets the new state. */
export function massAudioWrites(
  anyAudioOn: boolean,
  visibleIds: readonly number[],
): readonly CameraAudioWrite[] {
  return visibleIds.map((id) => ({ id, on: !anyAudioOn }))
}
