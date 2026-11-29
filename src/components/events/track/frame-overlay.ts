/**
 * frame-overlay — which stored image of a track may carry the camera's zones
 * and the track's detection box, and where they land on it. Pure, RN-free.
 *
 * Zones and the box are expressed in the DETECTION FRAME's space (0..1 zones,
 * pixel box + frame size), so they can only be drawn on a picture that IS the
 * whole frame. A crop (best shot, object, face, plate) is a different image;
 * putting a zone on it would draw it in the wrong place by construction.
 * The cadence frames (first / last / snapshot) already carry a server-burned
 * box, and a second one would double it.
 */
import { containRect, type ScreenRect } from '../../camera/theater/detail/cluster-detail.js'
import type { LogicalMediaKind } from '../../../data/track-media-groups.js'
import type { PixelSize } from '../../../data/track-media-groups.js'
import type { OverlayZone, ZoneEmphasis } from '../../camera/ZoneOverlayLayer.js'

/** The clean full frames — the whole detection frame, no burned box. */
const FRAME_OVERLAY_KINDS: readonly LogicalMediaKind[] = ['keyFrame', 'frame']

/** May the zones and the box be drawn over an image of this kind? */
export function hostsFrameOverlay(kind: LogicalMediaKind | null): boolean {
  return kind !== null && FRAME_OVERLAY_KINDS.includes(kind)
}

/**
 * The rect (in the hero container's px) the picture occupies under
 * `contentFit="contain"` — the box the 0..1 zone geometry is projected onto.
 * `null` until the image's own size is known (never guessed).
 */
export function frameImageRect(
  image: PixelSize | null,
  container: { readonly width: number; readonly height: number },
): ScreenRect | null {
  if (image === null || image.width <= 0 || image.height <= 0) return null
  if (container.width <= 0 || container.height <= 0) return null
  return containRect(image.width, image.height, container.width, container.height)
}

export interface OutlineLike {
  readonly id: string
  readonly name: string
  readonly points: readonly { readonly x: number; readonly y: number }[]
}

/**
 * The camera's zones, each marked against the track: those it visited read
 * as `visited`, the rest recede as `dimmed`. A track that visited none leaves
 * every zone `normal` — dimming everything would say nothing.
 */
export function emphasiseZones(
  zones: readonly OutlineLike[],
  visited: readonly string[],
  visitedNames: readonly string[],
): readonly OverlayZone[] {
  const ids = new Set(visited)
  const names = new Set(visitedNames)
  const anyVisited = zones.some((z) => ids.has(z.id) || names.has(z.name))
  return zones.map((z) => {
    const emphasis: ZoneEmphasis = !anyVisited
      ? 'normal'
      : ids.has(z.id) || names.has(z.name)
        ? 'visited'
        : 'dimmed'
    return { id: z.id, name: z.name, points: z.points, emphasis }
  })
}
