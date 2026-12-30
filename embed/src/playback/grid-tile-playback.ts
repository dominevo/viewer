/**
 * grid-tile-playback — recorded playback for ONE tile of the wall.
 *
 * Each tile is its own PeerConnection with its own control channel, so each
 * owns one `RecordedTrackSession`, exactly as the single-camera page does
 * (D42). This is that page's six timeline verbs, per tile, with the same
 * gap rule: a verb that finds no open session is reported ONCE, not faked
 * with a second engine.
 *
 * A wall enters recorded playback on `low`: N tiles at a higher tier would
 * cost N times the bandwidth for pictures a few hundred pixels wide, and the
 * operator opens the single view for detail.
 */
import { createRecordedCommandRouter } from './recorded-command-router.js'
import {
  RecordedTrackSession,
  type RecordedChannelLike,
  type RecordedVideoLike,
} from './recorded-track-session.js'

/** The profile a wall tile plays recorded footage at. */
export const GRID_TILE_PLAYBACK_PROFILE = 'low'

/** The six verbs the wall's timeline sends (`GridPlaybackSink`), for one tile. */
export interface TilePlaybackController {
  scrubStart(): void
  scrubTo(epochMs: number): void
  scrubCommit(epochMs: number): void
  seek(epochMs: number): void
  setRate(rate: number): void
  goLive(): void
}

export interface TilePlaybackDeps {
  readonly deviceId: number
  readonly video: () => RecordedVideoLike | null
  /** A verb found no session to take it — once per gap. */
  readonly onGap: (what: string) => void
  /** The timeline of a tile on the media connection (`live-media/MediaTile.tsx`). `null`: WebRTC draws it. */
  readonly media?: () => TilePlaybackController | null
}

type Command = (session: RecordedTrackSession) => boolean
type OnMedia = (timeline: TilePlaybackController) => void

export interface TilePlayback {
  readonly controller: TilePlaybackController
  /** A new control channel (each reconnect builds one): replaces the session. */
  bindChannel(channel: RecordedChannelLike): void
  dispose(): void
}

export function createTilePlayback(deps: TilePlaybackDeps): TilePlayback {
  let session: RecordedTrackSession | null = null
  const router = createRecordedCommandRouter({ current: () => session, onGap: deps.onGap })
  const run = (what: keyof TilePlaybackController, action: Command, onMedia: OnMedia): void => {
    const media = deps.media?.() ?? null
    if (media !== null) return onMedia(media)
    router.run(what, action)
  }
  const finite = (n: number): boolean => Number.isFinite(n)

  const controller: TilePlaybackController = {
    scrubStart: () => {
      run('scrubStart', (s) => s.begin(), (tile) => tile.scrubStart())
    },
    scrubTo: (epochMs) => {
      if (!finite(epochMs)) return
      run('scrubTo', (s) => {
        if (!s.isActive()) return false
        s.retarget(epochMs)
        return true
      }, (tile) => tile.scrubTo(epochMs))
    },
    scrubCommit: (epochMs) => {
      if (!finite(epochMs)) return
      run('scrubCommit', (s) => s.landFromScrub(deps.deviceId, epochMs, GRID_TILE_PLAYBACK_PROFILE), (tile) => tile.scrubCommit(epochMs))
    },
    seek: (epochMs) => {
      if (!finite(epochMs)) return
      run('seek', (s) => s.playRecorded(deps.deviceId, epochMs, GRID_TILE_PLAYBACK_PROFILE), (tile) => tile.seek(epochMs))
    },
    setRate: (rate) => {
      if (!finite(rate)) return
      run('setRate', (s) => s.setRate(rate), (tile) => tile.setRate(rate))
    },
    goLive: () => {
      run('goLive', (s) => s.goLive(), (tile) => tile.goLive())
    },
  }

  return {
    controller,
    bindChannel: (channel) => {
      // A move the old session held for an open edge that never came is
      // carried into the new one, as the single-camera page does.
      const carried = session?.takeHeld() ?? null
      session?.dispose()
      router.resetGap()
      session = new RecordedTrackSession({ channel, video: deps.video })
      if (carried !== null) session.adoptHeld(carried)
    },
    dispose: () => {
      session?.dispose()
      session = null
    },
  }
}

/** The set of tiles on one wall, addressed by device id. */
export interface WallPlayback {
  register(deviceId: number, controller: TilePlaybackController): () => void
  /** The verbs, applied to every registered tile. */
  readonly all: TilePlaybackController
  size(): number
}

export function createWallPlayback(): WallPlayback {
  const tiles = new Map<number, TilePlaybackController>()
  const each = (fn: (c: TilePlaybackController) => void): void => {
    for (const c of tiles.values()) fn(c)
  }
  return {
    register: (deviceId, controller) => {
      tiles.set(deviceId, controller)
      return () => {
        if (tiles.get(deviceId) === controller) tiles.delete(deviceId)
      }
    },
    all: {
      scrubStart: () => each((c) => c.scrubStart()),
      scrubTo: (ms) => each((c) => c.scrubTo(ms)),
      scrubCommit: (ms) => each((c) => c.scrubCommit(ms)),
      seek: (ms) => each((c) => c.seek(ms)),
      setRate: (r) => each((c) => c.setRate(r)),
      goLive: () => each((c) => c.goLive()),
    },
    size: () => tiles.size,
  }
}
