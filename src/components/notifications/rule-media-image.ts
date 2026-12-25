/**
 * rule-media-image — the ONE picture choice of a notification rule (D897,
 * D1249), mirrored from the hub's `packages/types/src/notification/media-image.ts`.
 *
 * A rule says what its picture SHOWS: `clean` (the whole scene, the default),
 * `crop` (the subject cut out of it) or `none`. Nothing is drawn on it.
 *
 * An absent `image` is a legal stored state and means
 * {@link NC_MEDIA_IMAGE_DEFAULT} for every kind; it is resolved where it is
 * used and never written back. The functions are mirrored rather than imported
 * because they are published on the bare `@dominevo/types` entry only, which
 * this app imports for types alone; `rule-media-image-parity.spec.ts` runs both
 * copies over the same inputs, so a hub change turns it red on the next types
 * bump.
 */
import { ruleKindOf, ruleKindSpec } from '@dominevo/types/client'
import type { NcRuleKind } from '@dominevo/types'
import type { NcConditions, NcDelivery, NcMediaImage, NcMediaPolicy } from '../../data/notification-center.js'

/** Every mode, in the order the editor offers them: the default first. */
export const NC_MEDIA_IMAGE_MODES: readonly NcMediaImage[] = ['clean', 'crop', 'none']

/** What a rule that stores no choice ships, whatever its kind. */
export const NC_MEDIA_IMAGE_DEFAULT: NcMediaImage = 'clean'

/**
 * The modes a rule of this kind can honour. A kind that carries no media gets
 * none; a kind whose subject has no region of the frame (a sound) is never
 * offered `crop`.
 */
export function imageModesForKind(kind: NcRuleKind): readonly NcMediaImage[] {
  const spec = ruleKindSpec(kind)
  if (!spec.carriesMedia) return []
  return spec.carriesSubjectCrop ? NC_MEDIA_IMAGE_MODES : NC_MEDIA_IMAGE_MODES.filter((mode) => mode !== 'crop')
}

/** A mode the kind cannot honour, mapped to the nearest one it can. */
function clampToKind(mode: NcMediaImage, kind: NcRuleKind): NcMediaImage {
  const offered = imageModesForKind(kind)
  if (offered.length === 0 || offered.includes(mode)) return mode
  return NC_MEDIA_IMAGE_DEFAULT
}

/** The mode a rule's picture is rendered in: the stored one, else the default, clamped to the kind. */
export function resolveNcMediaImage(media: NcMediaPolicy, kind: NcRuleKind): NcMediaImage {
  return clampToKind(media.image ?? NC_MEDIA_IMAGE_DEFAULT, kind)
}

/** The rule fields the normalisation reads. */
export interface NcMediaRuleSubject {
  readonly delivery: NcDelivery
  readonly conditions: NcConditions
}

/**
 * The stored shape of a media policy: a mode the kind cannot honour becomes one
 * it can. An absent choice STAYS absent. Every other field is carried through
 * untouched. Pure.
 */
export function normalizeMediaPolicy(media: NcMediaPolicy, rule: NcMediaRuleSubject): NcMediaPolicy {
  if (media.image === undefined) return media
  const image = resolveNcMediaImage(media, ruleKindOf(rule))
  return image === media.image ? media : { ...media, image }
}
