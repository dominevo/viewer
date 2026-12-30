/**
 * live-refusal-text: why there is no picture, in the viewer's language. The page passes on a word: the hub's own for a
 * camera it does not show (`@dominevo/types/media-protocol`), or the media player's for what it is trying to mend. Any
 * other failure is a sentence already, and is shown as it came.
 */
const KEYS: Readonly<Record<string, string>> = {
  'not-found': 'v2.live.refused.notFound',
  scope: 'v2.live.refused.scope',
  revoked: 'v2.live.refused.scope',
  'battery-asleep': 'v2.live.refused.asleep',
  'battery-unavailable': 'v2.live.refused.asleep',
  'codec-unsupported': 'v2.live.refused.codec',
  // Only a view that opens in a recording is refused as a whole for it.
  'command-unsupported': 'v2.live.refused.recorded',
  // Nothing tries again for the first two. What helps is the person's to do.
  'no-media-source': 'v2.live.refused.noMediaSource',
  'insecure-address': 'v2.live.refused.address',
  'old-hub': 'v2.live.refused.oldHub',
  invalid: 'v2.live.error',
  expired: 'v2.live.error',
  'bad-request': 'v2.live.error',

  'no-source': 'v2.live.refused.camera',
  busy: 'v2.live.refused.busy',
  'ticket-late': 'v2.live.trouble.noAnswer',
  'no-connection': 'v2.live.trouble.noAnswer',
  'switched-off': 'v2.live.trouble.switchedOff',
  'connection-lost': 'v2.live.trouble.lost',
  'ticket-refused': 'v2.live.trouble.noPicture',
  'no-picture': 'v2.live.trouble.noPicture',
  refused: 'v2.live.trouble.noPicture',
  frozen: 'v2.live.trouble.frozen',
  'buffer-error': 'v2.live.trouble.decoder',

  // Of a clip (`embed/src/live-media/clip-end-word.ts`). Nothing tries again: a person does.
  'clip-old-hub': 'v2.live.clip.oldHub',
  'clip-unavailable': 'v2.live.clip.unavailable',
  'clip-busy': 'v2.live.clip.busy',
  'clip-stopped': 'v2.live.clip.stopped',
  'clip-not-asked': 'v2.live.clip.notAsked',
  'clip-failed': 'v2.clips.playFailed',
}

/** The hub's words for a camera the person may not see. `not-found` is said for that as for one that was removed. */
export const isDeniedWord = (message: string): boolean =>
  message === 'not-found' || message === 'scope' || message === 'revoked'

export function liveRefusalText(t: (key: string) => string, message: string): string {
  const key = Object.hasOwn(KEYS, message) ? KEYS[message] : undefined
  return key === undefined ? message : t(key)
}

/** Every word that has a sentence, with it: for a page that draws them itself, as a wall does. */
export function liveRefusalTexts(t: (key: string) => string): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(KEYS).map(([word, key]) => [word, t(key)]))
}
