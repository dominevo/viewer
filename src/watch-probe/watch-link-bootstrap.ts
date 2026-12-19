/**
 * The order the watch link is brought up in (planning#1242): subscribe to what the watch sends FIRST, then activate the
 * session, then tell the pairer the link state. Reversed, the watch's first report would be missed.
 */
import { parsePairingEvent, type PairingEvent } from './watch-pairing.js'

export interface WatchLinkKit {
  readonly isWatchProbeAvailable: boolean
  readonly subscribeWatchProbeResults: (listener: (body: unknown) => void) => () => void
  readonly activateWatchProbe: () => Promise<{ readonly installed: boolean; readonly activated?: boolean }>
}

export interface WatchLinkSink {
  readonly pushEvent: (event: PairingEvent) => void
  readonly receive: (body: unknown) => void
  /** Sees every message from the watch first (the walkie registration is kept by someone other than the pairer). */
  readonly observe?: (body: unknown) => void
}

/** Brings the link up; returns the unsubscribe, or null when the kit is absent or the caller cancelled meanwhile. */
export async function bringUpWatchLink(
  kit: WatchLinkKit,
  sink: WatchLinkSink,
  isCancelled: () => boolean,
): Promise<(() => void) | null> {
  if (isCancelled() || !kit.isWatchProbeAvailable) return null
  const unsubscribe = kit.subscribeWatchProbeResults((body) => {
    sink.observe?.(body)
    const event = parsePairingEvent(body)
    if (event !== null) sink.pushEvent(event)
    else sink.receive(body)
  })
  const link = await kit.activateWatchProbe()
  // A native build older than `activated` does not say it; the session was activated then.
  if (isCancelled()) {
    unsubscribe()
    return null
  }
  sink.receive({ kind: 'watch-state', installed: link.installed, activated: link.activated })
  return unsubscribe
}
