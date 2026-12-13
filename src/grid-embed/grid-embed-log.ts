/**
 * The grid page's `{type:'log'}` messages, routed through the same
 * `EmbedLogRouter` the single-camera hosts use.
 *
 * The grid host used to drop every one of them, so a tile reconnect (and every
 * other embed diagnostic of the wall) never reached the hub's client log. The
 * grid is multi-camera: the camera id travels in `data.deviceId`, which the
 * hub-side ingest lifts into `tags.deviceId`. There is no per-camera status
 * card on a wall, so a 1 Hz stream-debug sample has nowhere to go and is
 * dropped here rather than shipped as a log line.
 */
import { EmbedLogRouter } from '../live/embed-log-route.js'

export interface GridEmbedLogSink {
  readonly info: (scope: string, msg: string, data: unknown) => void
  readonly debug: (scope: string, msg: string, data: unknown) => void
}

export function createGridEmbedLogRouter(sink: GridEmbedLogSink): EmbedLogRouter {
  return new EmbedLogRouter({
    reportSample: () => {},
    info: sink.info,
    debug: sink.debug,
    nowMs: () => Date.now(),
  })
}
