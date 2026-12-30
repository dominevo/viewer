/**
 * tile-opening: how far one tile of a wall got with its picture on the media connection, for the host's `live:open` line
 * of it.
 */
import type { LiveSession } from '@dominevo/ui-library/media-player'
import { emitHost } from '../embed/host-bridge'
import { createLiveOpenReporter, type LiveOpenReporter } from '../embed/live-open-reporter'
import { NOTHING_KNOWN } from '../../../src/live/live-open-report'
import { howOfMedia } from './opening-words'
import type { WallMedia } from './use-wall-media'

export interface TileOpening extends Omit<LiveOpenReporter, 'peer'> {
  /** The media connection's session, or `null` when it is gone. */
  readonly session: (session: LiveSession | null) => void
  /** That session is connected, as it says itself. */
  readonly sessionConnected: () => void
}

export function createTileOpening({ media, seats }: WallMedia, deviceId: number): TileOpening {
  let session: LiveSession | null = null
  let since = 0
  const reporter = createLiveOpenReporter({
    deviceId,
    post: emitHost,
    pageNow: () => performance.now(),
    how: () => {
      if (session === null) return NOTHING_KNOWN
      const seat = seats.seatOf(deviceId)
      return howOfMedia(session.opening, seat.kind === 'link' ? media.channelSetUp(seat.at) : null)
    },
  })
  return {
    ...reporter,
    session: (next) => {
      session = next
      since = performance.now()
    },
    sessionConnected: () => {
      const connectedMs = session?.opening.connectedMs ?? null
      if (connectedMs !== null) reporter.connected(since + connectedMs)
    },
  }
}
