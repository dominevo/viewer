/**
 * The log line a grid tile emits each time it reconnects, with WHY.
 *
 * Two different triggers rebuild a tile and used to look identical (both were
 * silent): the stall watchdog (frames stopped while the player said `playing`)
 * and the player's own reconnect (its connection went down). The `reason`
 * field is what lets Loki tell them apart.
 */
export const TILE_RECONNECT_SCOPE = 'grid-tile'
export const TILE_RECONNECT_MSG = 'tile-reconnect'

export type TileReconnectCause =
  | { readonly reason: 'stall'; readonly sinceLastFrameMs: number; readonly attempt: number }
  | { readonly reason: 'player'; readonly playerState: string }

export interface TileReconnectLine {
  readonly scope: string
  readonly msg: string
  readonly data: Readonly<Record<string, unknown>>
}

export function tileReconnectLog(cause: TileReconnectCause): TileReconnectLine {
  const data =
    cause.reason === 'stall'
      ? { reason: 'stall', sinceLastFrameMs: Math.round(cause.sinceLastFrameMs), attempt: cause.attempt }
      : { reason: 'player', playerState: cause.playerState }
  return { scope: TILE_RECONNECT_SCOPE, msg: TILE_RECONNECT_MSG, data }
}
