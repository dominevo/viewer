/**
 * live-refusal-text: why the hub does not show a camera, in the viewer's language. The page passes on the hub's word
 * (`@dominevo/types/media-protocol`); any other failure is a sentence already, and is shown as it came.
 */
const KEYS: Readonly<Record<string, string>> = {
  'not-found': 'v2.live.refused.notFound',
  scope: 'v2.live.refused.scope',
  'battery-asleep': 'v2.live.refused.asleep',
  'battery-unavailable': 'v2.live.refused.asleep',
  'source-unavailable': 'v2.live.refused.camera',
  'producer-failed': 'v2.live.refused.camera',
  capacity: 'v2.live.refused.busy',
  busy: 'v2.live.refused.busy',
  'rate-limited': 'v2.live.refused.busy',
  other: 'v2.live.error',
}

export function liveRefusalText(t: (key: string) => string, message: string): string {
  const key = Object.hasOwn(KEYS, message) ? KEYS[message] : undefined
  return key === undefined ? message : t(key)
}
