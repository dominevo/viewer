import type { MissingFunction } from '@dominevo/ui-library/media-player'
import type { EmbedTarget } from '../embed/set-device-command'

/**
 * What a view of this quality needs and the media connection to this hub does not have. Automatic is the hub's to
 * decide, so an older hub that cannot does not have it: nothing there would step down on a weak link.
 *
 * A hub that has said nothing yet (`features` is `null`) lacks nothing as far as is known. It says it as soon as there
 * is a connection, before it sends any picture, and is asked again then.
 */
export function missingForQuality(
  target: EmbedTarget,
  features: readonly string[] | null,
): MissingFunction | null {
  if (target.kind !== 'adaptive' || features === null || features.includes('auto')) return null
  return 'automatic-quality'
}
