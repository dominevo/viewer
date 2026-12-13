/**
 * What the camera surface hands the wrapped playback bar's first row
 * (`playback-bar-fit.ts`, planning#1197): the camera header's own quality
 * choice. The mute is not among them — it lives on the video overlay only. Types only, so the timeline host can name them
 * without importing the bar.
 */

/** The quality choice of the camera header, handed over to the bar. */
export interface PlaybackBarQuality {
  readonly value: string
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly onSelect: (value: string) => void
  /** What the chip says when no badge text exists (live, nothing resolved yet). */
  readonly label: string
}
