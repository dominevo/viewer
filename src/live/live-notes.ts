/**
 * live-notes: what the page says of a picture that plays (planning#1368), for the places where the camera page already
 * says such things. A failure is not one of them: that is the page's `state`.
 */
export const LIVE_NOTES_MESSAGE = 'liveNotes'

const QUALITY_NOTES = ['link-slow', 'detection-busy'] as const
/** Why the picture is smaller than what was asked for. The hub's own words. */
export type QualityNote = (typeof QUALITY_NOTES)[number]

const SOUND_NOTES = ['sound-blocked', 'sound-not-offered', 'sound-unplayable', 'sound-failed'] as const
/** Why nothing is heard although it was asked for. `sound-blocked`: the browser waits for a touch. */
export type SoundNote = (typeof SOUND_NOTES)[number]

/** Said of a clip that is still being opened: nothing is wrong. */
const WAITING_NOTES = ['clip-opening', 'clip-waking'] as const

const RECORDED_NOTES = [
  'recorded-not-offered',
  'recorded-not-allowed',
  'recorded-failed',
  // The clip stands at its last picture.
  'clip-jump-busy',
  ...WAITING_NOTES,
] as const
/** Why the recording or the clip that was asked for is not shown, or not yet. */
export type RecordedNote = (typeof RECORDED_NOTES)[number]

const RECORDING_NOTES = ['record-blocked', 'record-no-right', 'record-unplayable', 'record-failed'] as const
/** Why a recording of the live picture is without the sound that the camera has. `record-blocked`: a touch helps. */
export type RecordingNote = (typeof RECORDING_NOTES)[number]

export interface LiveNotes {
  readonly deviceId: number
  /** `null`: nothing to say. */
  readonly quality: QualityNote | null
  readonly sound: SoundNote | null
  readonly recorded: RecordedNote | null
  readonly recording: RecordingNote | null
}

export const NO_LIVE_NOTES: Omit<LiveNotes, 'deviceId'> = { quality: null, sound: null, recorded: null, recording: null }

export interface LiveNotesMessage extends LiveNotes {
  readonly type: typeof LIVE_NOTES_MESSAGE
}

const QUALITY_KEYS: Readonly<Record<QualityNote, string>> = {
  'link-slow': 'v2.live.note.linkSlow',
  'detection-busy': 'v2.live.note.detectionBusy',
}
const SOUND_KEYS: Readonly<Record<Exclude<SoundNote, 'sound-blocked'>, string>> = {
  'sound-not-offered': 'v2.live.note.soundNotOffered',
  'sound-unplayable': 'v2.live.note.soundUnplayable',
  'sound-failed': 'v2.live.note.soundFailed',
}
const RECORDED_KEYS: Readonly<Record<RecordedNote, string>> = {
  'recorded-not-offered': 'v2.live.note.recordedNotOffered',
  'recorded-not-allowed': 'v2.live.note.recordedNotAllowed',
  'recorded-failed': 'v2.live.note.recordedFailed',
  'clip-opening': 'v2.live.note.clipOpening',
  'clip-waking': 'v2.live.note.clipWaking',
  'clip-jump-busy': 'v2.live.clip.busy',
}
const RECORDING_KEYS: Readonly<Record<RecordingNote, string>> = {
  'record-blocked': 'v2.live.note.recordBlocked',
  'record-no-right': 'v2.live.note.recordNoRight',
  'record-unplayable': 'v2.live.note.recordUnplayable',
  'record-failed': 'v2.live.note.recordFailed',
}
/** Why the player has no sound, as the hub and the player spell it. What is not here passes, or is as it should be. */
const SILENT_BECAUSE: ReadonlyMap<string | null, SoundNote> = new Map([
  ['codec', 'sound-unplayable'],
  ['no config', 'sound-unplayable'],
  ['no usable config', 'sound-unplayable'],
  ['unsupported-codec', 'sound-unplayable'],
  ['failed', 'sound-failed'],
])

/** A smaller picture for another reason passes by itself, or says nothing to a person. */
export const qualityNoteOf = (word: unknown): QualityNote | null => QUALITY_NOTES.find((known) => known === word) ?? null

export const qualityNoteKey = (note: QualityNote): string => QUALITY_KEYS[note]

/** @param hubFeatures what the hub says that it can do; `null`: not known, and then nothing is said of it. */
export function soundNoteOf(
  { state, reason }: { readonly state: string; readonly reason: string | null },
  hubFeatures: readonly string[] | null,
): SoundNote | null {
  if (state === 'blocked') return 'sound-blocked'
  if (state === 'failed') return 'sound-failed'
  if (state !== 'silent') return null
  // The player cannot tell a camera without sound from a hub that never sends any.
  if (reason === 'no-track') return hubFeatures?.includes('sound') === false ? 'sound-not-offered' : null
  return SILENT_BECAUSE.get(reason) ?? null
}

/** `null`: the speaker, shown off, says it. */
export const soundNoteKey = (note: SoundNote): string | null => (note === 'sound-blocked' ? null : SOUND_KEYS[note])

/** @param word why a recording was refused, as the hub and the player spell it. */
export function recordedNoteOf(word: string): RecordedNote {
  if (word === 'command-unsupported') return 'recorded-not-offered'
  // The hub says no more than this to a person without the right to recordings.
  return word === 'not-found' || word === 'scope' ? 'recorded-not-allowed' : 'recorded-failed'
}

export const isWaitingNote = (note: RecordedNote): boolean => WAITING_NOTES.some((known) => known === note)

export const recordedNoteKey = (note: RecordedNote): string => RECORDED_KEYS[note]

export const recordingNoteKey = (note: RecordingNote): string => RECORDING_KEYS[note]

/** Every note with its text: for a page that draws them itself. */
export const liveNoteTexts = (t: (key: string) => string): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries({ ...QUALITY_KEYS, ...SOUND_KEYS, ...RECORDED_KEYS, ...RECORDING_KEYS }).map(([word, key]) => [word, t(key)]))

/** Validate an already-parsed page message; `null` for anything else. */
export function coerceLiveNotes(data: unknown): LiveNotes | null {
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'type') !== LIVE_NOTES_MESSAGE) return null
  const deviceId: unknown = Reflect.get(data, 'deviceId')
  if (typeof deviceId !== 'number') return null
  const sound: unknown = Reflect.get(data, 'sound')
  const recorded: unknown = Reflect.get(data, 'recorded')
  const recording: unknown = Reflect.get(data, 'recording')
  return {
    deviceId,
    quality: qualityNoteOf(Reflect.get(data, 'quality')),
    sound: SOUND_NOTES.find((known) => known === sound) ?? null,
    recorded: RECORDED_NOTES.find((known) => known === recorded) ?? null,
    recording: RECORDING_NOTES.find((known) => known === recording) ?? null,
  }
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
