/**
 * What the camera surface hands the one-row playback bar's speed / quality
 * chip (planning#1296): the camera header's own quality choice. The mute is not among them — it lives on the video overlay only. Types only, so the timeline host can name them
 * without importing the bar.
 */

/** The quality choice of the camera header, handed over to the bar. */
export interface PlaybackBarQuality {
  readonly value: string
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly onSelect: (value: string) => void
  /** What the chip says when no badge text exists (live, nothing resolved yet). */
  readonly label: string
  /** `auto` is pinned to `low` on a remote route: the chip adds the note, in warning colour. */
  readonly clamped?: boolean
  /** Why the picture is smaller than chosen, as a sentence: the chip says it as it says `clamped`. */
  readonly reduced?: string
}

/** One quality option of the camera header's list. */
export type PlaybackBarQualityOption = PlaybackBarQuality['options'][number]

/**
 * What the timeline host hands the playback bar for the selector: the header's
 * own value, options and handler, and the callback that tells it whether the
 * bar holds the selector. A surface with no single camera has no selector, so
 * the bar mounts no callback and the header keeps its own button.
 */
export function playbackBarQualityProps<Q extends string>(
  camera: { readonly quality: Q; readonly remoteClamped?: boolean; readonly reduced?: string } | undefined,
  options: readonly PlaybackBarQualityOption[],
  onSelect: (value: string) => void,
  labelOf: (quality: Q) => string,
  onMoved: (moved: boolean) => void,
): { readonly quality?: PlaybackBarQuality; readonly onQualityMoved?: (moved: boolean) => void } {
  if (camera === undefined) return {}
  return {
    quality: {
      value: camera.quality,
      options,
      onSelect,
      label: labelOf(camera.quality),
      clamped: camera.remoteClamped === true,
      ...(camera.reduced === undefined ? {} : { reduced: camera.reduced }),
    },
    onQualityMoved: onMoved,
  }
}

/**
 * The camera header's own quality button: label and badge while the bar does
 * NOT hold the selector, nothing once it does (never shown twice).
 */
export function headerQualityButton<Q extends string>(
  camera: { readonly quality: Q; readonly remoteClamped?: boolean } | undefined,
  barHoldsSelector: boolean,
  labelOf: (quality: Q) => string,
  badgeOf: (quality: Q) => string,
  remoteOf: (label: string) => string = (label) => label,
): { readonly qualityLabel?: string; readonly qualityBadge?: string } {
  if (camera === undefined || barHoldsSelector) return {}
  const label = labelOf(camera.quality)
  const badge = badgeOf(camera.quality)
  // Clamped: both words carry the remote note (the header has no colour slot).
  return camera.remoteClamped === true
    ? { qualityLabel: remoteOf(label), qualityBadge: remoteOf(badge) }
    : { qualityLabel: label, qualityBadge: badge }
}
