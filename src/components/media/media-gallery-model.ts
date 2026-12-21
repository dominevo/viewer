/**
 * media-gallery-model — the pure rules of the kit `MediaGallery` (planning#1289): which order the
 * files are shown in, which one is selected first, which actions are offered in which state, what the
 * detail line says, where the selection goes after a delete. React-free so it runs under node.
 *
 * Two rules the operator fixed:
 *  - A live view NEVER starts, and is never preselected, by itself: it only starts on a tap.
 *  - The still comes first among the recorded files, and it is the picture the other kinds borrow as
 *    their poster.
 */

export type GalleryKind = 'live' | 'still' | 'gif' | 'clip' | 'audio' | 'crop'

/** Which crop a `crop` item is: the label says "Person crop" / "Face crop" instead of plain "Crop". */
export type GalleryCropOf = 'person' | 'face'

export interface GalleryMissing {
  /** Why the file is gone, in the caller's words (`retention`). Shown only through the `date`. */
  readonly reason: string
  /** When it was removed, already formatted for the person. */
  readonly date?: string
}

export interface GalleryItem {
  readonly id: string
  readonly kind: GalleryKind
  /** Bold line under the pane; absent = the kind's name. */
  readonly label?: string
  /** Already formatted. */
  readonly time?: string
  /** Already formatted (`1.2 MB`). */
  readonly size?: string
  /** Where it came from (a camera, a device). */
  readonly source?: string
  /** `0:12`, drawn on the tile. */
  readonly durationLabel?: string
  readonly cropOf?: GalleryCropOf
  /** The bytes (picture, gif, clip, audio). Live has none. */
  readonly url?: string
  /** A small picture for the tile and the pane poster; falls back to `url` on a still / crop. */
  readonly thumbUrl?: string
  readonly headers?: Record<string, string>
  readonly missing?: GalleryMissing
}

/** `loading` = not answered yet, `ready` = answered (possibly with nothing), `unknown` = the read failed. */
export type GalleryLoad = 'loading' | 'ready' | 'unknown'

/** The order the files are always shown in. */
export const GALLERY_KIND_ORDER: readonly GalleryKind[] = ['live', 'still', 'gif', 'clip', 'audio', 'crop']

const kindRank = (kind: GalleryKind): number => GALLERY_KIND_ORDER.indexOf(kind)

/** Live, still, gif, clip, audio, crop; the order the caller gave is kept inside a kind. Never mutates. */
export function orderGalleryItems(items: readonly GalleryItem[]): readonly GalleryItem[] {
  return items
    .map((item, position) => ({ item, position }))
    .sort((a, b) => kindRank(a.item.kind) - kindRank(b.item.kind) || a.position - b.position)
    .map((entry) => entry.item)
}

/**
 * The file selected when the gallery opens: the first still, else the first file that is not live, else
 * the first. A live view is never the default (it would start a stream nobody asked for). Takes the
 * ORDERED list.
 */
export function defaultSelectionId(ordered: readonly GalleryItem[]): string | null {
  const still = ordered.find((item) => item.kind === 'still')
  if (still !== undefined) return still.id
  const recorded = ordered.find((item) => item.kind !== 'live')
  if (recorded !== undefined) return recorded.id
  return ordered[0]?.id ?? null
}

/** The selection that holds after the list changed: the one asked for when it still exists, else the default. */
export function resolveSelectionId(ordered: readonly GalleryItem[], selectedId: string | null): string | null {
  if (selectedId !== null && ordered.some((item) => item.id === selectedId)) return selectedId
  return defaultSelectionId(ordered)
}

/** The picture gif / clip / live borrow: the first still's. `undefined` when there is no still (audio has none either way). */
export function posterOf(ordered: readonly GalleryItem[]): GalleryItem | undefined {
  return ordered.find((item) => item.kind === 'still' && item.missing === undefined)
}

/** What a tile or the pane draws for a file: its own small picture, else (still / crop) the bytes. */
export function pictureUrl(item: GalleryItem): string | undefined {
  if (item.missing !== undefined) return undefined
  if (item.thumbUrl !== undefined) return item.thumbUrl
  return item.kind === 'still' || item.kind === 'crop' ? item.url : undefined
}

/** After deleting `id`, where the selection goes: the next file, else the previous, else nothing. */
export function selectionAfterDelete(ordered: readonly GalleryItem[], id: string): string | null {
  const index = ordered.findIndex((item) => item.id === id)
  if (index < 0) return defaultSelectionId(ordered)
  const rest = ordered.filter((item) => item.id !== id)
  if (rest.length === 0) return null
  return (rest[index] ?? rest[index - 1] ?? rest[0])?.id ?? null
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export type GalleryActionId = 'share' | 'save' | 'fullscreen' | 'delete'

export interface GalleryActionState {
  readonly id: GalleryActionId
  readonly disabled: boolean
  readonly danger: boolean
}

export interface GalleryActionContext {
  readonly load: GalleryLoad
  /** The signed-in person may delete files of this notification. */
  readonly canDelete: boolean
}

/**
 * The action row for the selected file, in display order. Nothing is offered while the read failed (the
 * error state has its own Try again). While loading the three non-destructive actions are drawn
 * disabled. Delete is NOT rendered for a live view, a missing file, an unknown selection, or a person
 * who may not delete. Share and Save are disabled for live and missing; Full screen for missing and live
 * (no player to show it in).
 */
export function galleryActions(item: GalleryItem | null, context: GalleryActionContext): readonly GalleryActionState[] {
  if (context.load === 'unknown') return []
  const base = (id: GalleryActionId, disabled: boolean): GalleryActionState => ({ id, disabled, danger: false })
  if (context.load === 'loading' || item === null) {
    return [base('share', true), base('save', true), base('fullscreen', true)]
  }
  const gone = item.missing !== undefined
  const live = item.kind === 'live'
  const out: GalleryActionState[] = [base('share', gone || live), base('save', gone || live), base('fullscreen', gone || live)]
  if (context.canDelete && !gone && !live) out.push({ id: 'delete', disabled: false, danger: true })
  return out
}

// ─── Full screen ──────────────────────────────────────────────────────────────

/** The files the full screen pages through: everything but the live view (no player to hold it there). */
export function fullscreenItems(ordered: readonly GalleryItem[]): readonly GalleryItem[] {
  return ordered.filter((item) => item.kind !== 'live')
}

export type FullscreenMediaKind = 'image' | 'video' | 'audio' | 'unavailable'

/** How the full screen draws a file. A missing file, or one without bytes, is `unavailable`. */
export function fullscreenMediaKind(item: GalleryItem): FullscreenMediaKind {
  if (item.missing !== undefined || item.url === undefined) return 'unavailable'
  if (item.kind === 'clip') return 'video'
  if (item.kind === 'audio') return 'audio'
  return 'image'
}

// ─── Detail line ──────────────────────────────────────────────────────────────

export interface GalleryDetailWords {
  readonly kindName: string
  readonly missing: string
  readonly notRecorded: string
}

export interface GalleryDetail {
  /** The bold part. */
  readonly title: string
  /** The rest, joined by the caller with ` · `. */
  readonly parts: readonly string[]
}

/** `label · time · size (or "missing") · source`; a live view: `source · not recorded`. */
export function galleryDetail(item: GalleryItem, words: GalleryDetailWords): GalleryDetail {
  const title = item.label ?? words.kindName
  const parts: string[] = []
  if (item.kind === 'live') {
    if (item.source !== undefined) parts.push(item.source)
    parts.push(words.notRecorded)
    return { title, parts }
  }
  if (item.time !== undefined) parts.push(item.time)
  if (item.missing !== undefined) parts.push(words.missing)
  else if (item.size !== undefined) parts.push(item.size)
  if (item.source !== undefined) parts.push(item.source)
  return { title, parts }
}

const KIND_NAME_KEY: Readonly<Record<GalleryKind, string>> = {
  live: 'v2.kit.gallery.kind.live',
  still: 'v2.kit.gallery.kind.still',
  gif: 'v2.kit.gallery.kind.gif',
  clip: 'v2.kit.gallery.kind.clip',
  audio: 'v2.kit.gallery.kind.audio',
  crop: 'v2.kit.gallery.kind.crop',
}

/** The i18n key of a file's kind name ("Person crop" / "Face crop" for a crop that says whose). */
export function kindNameKey(item: Pick<GalleryItem, 'kind' | 'cropOf'>): string {
  if (item.kind === 'crop' && item.cropOf === 'person') return 'v2.kit.gallery.kind.personCrop'
  if (item.kind === 'crop' && item.cropOf === 'face') return 'v2.kit.gallery.kind.faceCrop'
  return KIND_NAME_KEY[item.kind]
}

/** `m:ss` for a playback position in seconds; never negative, never NaN. */
export function formatClock(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  return `${minutes}:${rest < 10 ? '0' : ''}${rest}`
}

/** Playback progress as a fraction in 0..1; 0 while the duration is unknown. */
export function playbackFraction(elapsed: number, duration: number): number {
  if (!(duration > 0) || !Number.isFinite(elapsed)) return 0
  return Math.min(1, Math.max(0, elapsed / duration))
}
