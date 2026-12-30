/**
 * clip-end-word: the word the host is given for a clip that is over (planning#1368); it has the sentence for it
 * (`src/live/live-refusal-text.ts`). Not the player's own word where that would say something untrue of a clip: nothing
 * tries again by itself, and a clip that is gone says nothing of its camera.
 */
const SAID_AS: Readonly<Record<string, string>> = {
  'command-unsupported': 'clip-old-hub',
  'not-found': 'clip-unavailable',
  scope: 'clip-unavailable',
  revoked: 'clip-unavailable',
  'not-asked': 'clip-not-asked',
  'page-hidden': 'clip-not-asked',
  busy: 'clip-busy',
  capacity: 'clip-busy',
  'rate-limited': 'clip-busy',
}
/** True of a clip as of the live picture. */
const AS_IT_IS: ReadonlySet<string> = new Set([
  'battery-asleep',
  'battery-unavailable',
  'codec-unsupported',
  'switched-off',
])

export function clipEndWord(reason: string, wasDrawn: boolean): string {
  if (AS_IT_IS.has(reason)) return reason
  if (Object.hasOwn(SAID_AS, reason)) return SAID_AS[reason] ?? 'clip-failed'
  return wasDrawn ? 'clip-stopped' : 'clip-failed'
}
