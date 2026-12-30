/**
 * talk-notes: why talking over the hub's live connection did not begin, or stopped (planning#1368), as the word that
 * the page gives to whoever draws the talk button. The words of the player and of the hub are not for a person.
 */
const KEYS = {
  'talk-busy': 'native.watch.talk.busy',
  'talk-asleep': 'v2.live.refused.asleep',
  'talk-microphone': 'v2.cameraDetail.talkFailed',
  'talk-failed': 'native.walkie.failed',
  /** This page is given no microphone at all: it is not a secure one. */
  'talk-no-microphone': 'v2.live.talk.noMicrophone',
  /** The hub is too old. */
  'talk-not-offered': 'v2.live.talk.notOffered',
  /** The hub does not say which of the two it is. */
  'talk-camera': 'v2.live.talk.camera',
  /** There is no live picture to talk on. */
  'talk-live': 'v2.live.talk.live',
  /** It was on, and is over without the person having let go. */
  'talk-ended': 'v2.live.talk.ended',
} as const

export type TalkNote = keyof typeof KEYS

const isTalkNote = (word: string): word is TalkNote => Object.hasOwn(KEYS, word)

/** Untrusted input: a page's message. */
export const talkNoteOf = (word: unknown): TalkNote | null =>
  typeof word === 'string' && isTalkNote(word) ? word : null

export const talkNoteKey = (note: TalkNote): string => KEYS[note]

/** What to show for a talk that failed. The WebRTC talk has one sentence for everything. */
export const talkErrorKey = (error: string): string => KEYS[talkNoteOf(error) ?? 'talk-microphone']

/** Every note with its text: for a page that draws them itself, as a wall does. */
export const talkNoteTexts = (t: (key: string) => string): Readonly<Record<string, string>> =>
  Object.fromEntries(Object.entries(KEYS).map(([word, key]) => [word, t(key)]))
