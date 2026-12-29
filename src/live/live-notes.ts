/**
 * live-notes: what the page says of a picture that plays (planning#1368), for the places where the camera page already
 * says such things. A failure is not one of them: that is the page's `state`.
 */
export const LIVE_NOTES_MESSAGE = 'liveNotes'

const QUALITY_NOTES = ['link-slow', 'detection-busy'] as const
/** Why the picture is smaller than what was asked for. The hub's own words. */
export type QualityNote = (typeof QUALITY_NOTES)[number]

export interface LiveNotes {
  readonly deviceId: number
  /** `null`: nothing to say. */
  readonly quality: QualityNote | null
}

export interface LiveNotesMessage extends LiveNotes {
  readonly type: typeof LIVE_NOTES_MESSAGE
}

const TEXT_KEYS: Readonly<Record<QualityNote, string>> = {
  'link-slow': 'v2.live.note.linkSlow',
  'detection-busy': 'v2.live.note.detectionBusy',
}

/** A smaller picture for another reason passes by itself, or says nothing to a person. */
export const qualityNoteOf = (word: unknown): QualityNote | null => QUALITY_NOTES.find((known) => known === word) ?? null

export const qualityNoteKey = (note: QualityNote): string => TEXT_KEYS[note]

/** Every note with its text: for a page that draws them itself. */
export const liveNoteTexts = (t: (key: string) => string): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(TEXT_KEYS).map(([word, key]) => [word, t(key)]))

/** Validate an already-parsed page message; `null` for anything else. */
export function coerceLiveNotes(data: unknown): LiveNotes | null {
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'type') !== LIVE_NOTES_MESSAGE) return null
  const deviceId: unknown = Reflect.get(data, 'deviceId')
  if (typeof deviceId !== 'number') return null
  return { deviceId, quality: qualityNoteOf(Reflect.get(data, 'quality')) }
}

/** The same validator for the native host's JSON string form. */
export function parseLiveNotes(raw: string): LiveNotes | null {
  if (!raw.includes(`"${LIVE_NOTES_MESSAGE}"`)) return null
  try {
    return coerceLiveNotes(JSON.parse(raw))
  } catch {
    return null
  }
}
