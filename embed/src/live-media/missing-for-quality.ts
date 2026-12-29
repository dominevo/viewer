import type { MissingFunction } from '@dominevo/ui-library/media-player'
import type { EmbedTarget } from '../embed/set-device-command'

/**
 * What a view of this quality needs and the media connection does not have. Automatic: nothing there steps down on a
 * weak link until the hub decides the quality itself (planning#1368, S6). Then the first line goes.
 */
export function missingForQuality(target: EmbedTarget): MissingFunction | null {
  if (target.kind === 'adaptive') return 'automatic-quality'
  return null
}
