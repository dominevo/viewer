/**
 * embed-log-level — which embed diagnostic scopes are worth shipping.
 *
 * The embed WebViews emit `{type:'log', scope, msg, data}`; the native host
 * forwards each one into the app logger as `embed:<scope>`. The LEVEL that
 * forward picks is what decides whether the line ever leaves the device,
 * because the shipper drops `info` unless the scope is in
 * `ALWAYS_SHIP_SCOPES` (`lib/logger.ts`) and drops `debug` outright unless
 * debug mode is on — and the operator files reports with debug mode off.
 *
 * So a scope only reaches the hub when BOTH halves agree: this function must
 * return `info` AND `logger.ts` must list `embed:<scope>`. Neither half is
 * sufficient, and neither half is visible from the other — which is exactly
 * how the promotion here and the allowlist there can drift apart. The pairing
 * is asserted in `__tests__/embed-log-level.spec.ts`; add a scope in one place
 * without the other and that test fails.
 */
export type EmbedLogLevel = 'info' | 'debug'

/**
 * Embed scopes promoted to `info`. Each is low-rate and bounded — a handful of
 * lines per connection or per gesture — and each answers a question that has
 * been asked in a report filed with debug mode off.
 */
const EMBED_INFO_SCOPES: ReadonlySet<string> = new Set([
  // Cold-start phase breakdown, once per connect.
  'webrtc-timing',
  // Recorded-playback census + land/play intent.
  'playback',
  // The client's half of the adaptive-tier join: what this app SENT (measured
  // viewport, pixel ratio, the downlink it managed to measure and the origin
  // it probed) and the live profile it ended up on. The hub logs its own pick
  // from those same inputs; without this line the report has only one side of
  // the join and "the quality always drops to low" cannot be told apart from
  // "the client never sent anything to score". One line per decision CHANGE.
  'adaptive',
  // A highlight trigger rising, and the tone / vibration it asked for or the
  // reason it was skipped. Rate-limited in the page; without it "did not fire"
  // and "fired silently" look the same (planning#936).
  'highlight',
  // A grid tile reconnecting, with the reason (watchdog stall vs the player's own
  // reconnect) — one line per rebuild, backed off by the watchdog (planning#1215).
  'grid-tile',
  // One one-frame press as the page saw it: the wire message, the hub's first
  // answers and anything that moved the pointer after (planning#1295).
  'step',
  // The receiver's half of an `auto` session: a change of the served profile or a
  // distress sample (no frames decoded, freeze, PLI burst, drops), rate-limited.
  'receiver',
  // The media connection (planning#1368): a view that is on WebRTC and why, each attempt that failed and the picture
  // coming back, and the one climb of "Automatic". Attempts are 30 seconds apart when a failure lasts.
  'transport',
  // One line for each talk over the media connection that ended or did not begin, with the words that no person is
  // shown (planning#1368).
  'talk',
  // What came of the sound a person asked for on the media connection (planning#1368): how long until the first was
  // heard, or why none was. One line 2 s after an unmute, and one when that changes.
  'sound',
])

/** The level `embed:<scope>` must be logged at by the native host bridge. */
export function embedLogLevel(scope: string): EmbedLogLevel {
  return EMBED_INFO_SCOPES.has(scope) ? 'info' : 'debug'
}

/** The scopes this module promotes — the test joins these to the allowlist. */
export function embedInfoScopes(): readonly string[] {
  return [...EMBED_INFO_SCOPES]
}
