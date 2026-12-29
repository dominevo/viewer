/**
 * tile-opening: how far one tile of a wall got with its picture, for the host's `live:open` line of it. It knows the
 * player that draws, whichever of the two that is.
 */
import type { LiveSession } from '@dominevo/ui-library/media-player'
import { emitHost } from '../embed/host-bridge'
import { createLiveOpenReporter, type LiveOpenReporter } from '../embed/live-open-reporter'
import { howOfMedia, howOfPeer } from './opening-words'
import type { WallMedia } from './use-wall-media'

export interface TileOpening extends Omit<LiveOpenReporter, 'peer'> {
  /** The WebRTC player's connection, once the tile is there. */
  readonly webrtc: (peer: RTCPeerConnection) => void
  /** The media connection's session, or `null` when it is gone. */
  readonly session: (session: LiveSession | null) => void
  /** That session is connected, as it says itself. */
  readonly sessionConnected: () => void
}

export function createTileOpening({ media, seats }: WallMedia, deviceId: number): TileOpening {
  let session: LiveSession | null = null
  let since = 0
  let peer: RTCPeerConnection | null = null
  const reporter = createLiveOpenReporter({
    deviceId,
    post: emitHost,
    pageNow: () => performance.now(),
    how: () => {
      if (session === null) return howOfPeer(peer)
      const seat = seats.seatOf(deviceId)
      return howOfMedia(session.opening, seat.kind === 'link' ? media.channelSetUp(seat.at) : null)
    },
  })
  return {
    ...reporter,
    webrtc: (next) => {
      peer = next
      reporter.peer(next)
    },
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
