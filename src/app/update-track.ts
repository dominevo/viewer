/**
 * update-track — which OTA track an install follows (planning#1209).
 *
 * The track is sent to the hub that serves the update. Pure: the build read is
 * in `update-track-native.ts`.
 *
 * Order: the user's choice ("Beta updates"), then the build's own track
 * (`extra.updatesTrack`, set at build time for a beta app), then stable.
 */

export type UpdateTrack = 'beta' | 'stable'

export interface UpdateTrackInput {
  readonly platform: string
  /** `Constants.expoConfig?.extra?.updatesTrack` — anything but the two tracks counts as unset. */
  readonly buildTrack: unknown
  readonly override: UpdateTrack | null
}

export function parseUpdateTrack(value: unknown): UpdateTrack | null {
  return value === 'beta' || value === 'stable' ? value : null
}

/** The track, or `null` where there is no OTA (web). Stable unless chosen or built otherwise. */
export function resolveUpdateTrack(input: UpdateTrackInput): UpdateTrack | null {
  if (input.platform !== 'ios' && input.platform !== 'android') return null
  return input.override ?? parseUpdateTrack(input.buildTrack) ?? 'stable'
}

/** The request header the hub reads the track from. */
export const UPDATE_TRACK_HEADER = 'expo-channel-name'

/**
 * The "Update" row: the track and when the running update was published, as
 * `beta · 13/12`, or `beta · embedded` on the bundle shipped inside the binary.
 */
export function describeTrackedUpdate(input: {
  readonly track: UpdateTrack
  readonly embedded: boolean
  readonly createdAt: Date | null | undefined
  readonly embeddedLabel: string
}): string {
  const at = input.createdAt
  if (input.embedded || !at || Number.isNaN(at.getTime())) return `${input.track} · ${input.embeddedLabel}`
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${input.track} · ${pad(at.getDate())}/${pad(at.getMonth() + 1)}`
}
