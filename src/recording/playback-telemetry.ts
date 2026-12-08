/**
 * What the viewer observes about the shared playback machine
 * (`@dominevo/ui-library/playback`): its logger, and the first-frame clock that
 * a scrub drag starts. One module-level object, so `usePlaybackMachine` keeps a
 * stable dependency and never rebuilds its bridge.
 */

import type { PlaybackTelemetry } from '@dominevo/ui-library/playback'
import { log } from '../lib/logger.js'
import { scrubDragStarted } from './scrub-first-frame.js'

export const VIEWER_PLAYBACK_TELEMETRY: PlaybackTelemetry = {
  log: (level, scope, message, fields) => log[level](scope, message, fields),
  onDragStarted: scrubDragStarted,
}
