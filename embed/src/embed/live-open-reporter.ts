/**
 * live-open-reporter — tells the app how far the opening of this player got (planning#1652).
 *
 * The same watchers that time the notification extension's tile (`live-timing.ts`), turned into the messages of
 * `src/live/live-open-report.ts`. The host owns the press and writes the line; this only says when the connection came
 * up, over which kind of path, and when the first picture was PRESENTED. Times are milliseconds since this page's own
 * navigation. A reconnect after the picture is not an opening: of it only the `path` is said, once, for the
 * `live:timeline` lines (planning#1368) of the gestures that run over it. The host's opening is closed by then.
 */
import { icePathOf, LIVE_OPEN_MESSAGE, liveProfileOf, type LiveOpenReport, type LiveProfile } from '../../../src/live/live-open-report'
import { createLiveTimingReporter, watchFirstFrame, watchPeer, type LiveTimingBody, type LiveTimingReporter, type WatchedPeer, type WatchedVideo } from './live-timing'

export interface LiveOpenReporterDeps {
  readonly deviceId: number
  readonly post: (report: LiveOpenReport) => void
  /** Milliseconds since the page's navigation (`performance.now`). */
  readonly pageNow: () => number
}

export interface LiveOpenReporter {
  /** The player is up and will report its picture. */
  ready(): void
  /**
   * Each connection of this player, retries included: the last one before the picture is the one that carried it.
   * One made after the picture has its path read and nothing else.
   */
  peer(pc: WatchedPeer): void
  video(el: WatchedVideo): void
  /** The broker said which live profile it serves. Until it does, the picture's profile is reported as unknown. */
  servedProfile(profile: string): void
}

export function createLiveOpenReporter(deps: LiveOpenReporterDeps): LiveOpenReporter {
  let drawn = false
  let served: LiveProfile | null = null
  let watching: ReadonlyArray<() => void> = []
  let newest: WatchedPeer | null = null
  const stopWatching = (): void => {
    watching.forEach((stop) => stop())
    watching = []
  }
  const postPath = ({ at, detail }: LiveTimingBody): void =>
    deps.post({
      type: LIVE_OPEN_MESSAGE,
      deviceId: deps.deviceId,
      pageMs: at,
      step: 'path',
      ice: icePathOf(detail.localType, detail.remoteType, detail.protocol),
    })
  const report = (body: LiveTimingBody, signal: 'frame' | 'playing'): boolean => {
    if (drawn) return false
    const base = { type: LIVE_OPEN_MESSAGE, deviceId: deps.deviceId, pageMs: body.at } as const
    if (body.step === 'dtls-connected') deps.post({ ...base, step: 'connected' })
    else if (body.step === 'ice-connected') postPath(body)
    else if (body.step === 'first-frame') {
      drawn = true
      stopWatching()
      deps.post({ ...base, step: 'drawn', signal, served })
    } else return false
    return true
  }
  const timing = (signal: 'frame' | 'playing'): LiveTimingReporter =>
    createLiveTimingReporter({ deviceId: deps.deviceId, now: deps.pageNow, post: (body) => report(body, signal) })

  /** The path of a connection made after the picture, unless another has replaced it before its statistics came. */
  const laterPath = (pc: WatchedPeer): LiveTimingReporter =>
    createLiveTimingReporter({
      deviceId: deps.deviceId,
      now: deps.pageNow,
      post: (body) => {
        if (body.step !== 'ice-connected' || newest !== pc) return false
        stopWatching()
        postPath(body)
        return true
      },
    })

  return {
    servedProfile: (profile) => {
      served = liveProfileOf(profile)
    },
    ready: () => deps.post({ type: LIVE_OPEN_MESSAGE, step: 'ready', deviceId: deps.deviceId, pageMs: deps.pageNow() }),
    peer: (pc) => {
      newest = pc
      if (drawn) stopWatching()
      watching = [...watching, watchPeer(pc, drawn ? laterPath(pc) : timing('frame'))]
    },
    video: (el) => {
      if (!drawn) watchFirstFrame(el, timing(typeof el.requestVideoFrameCallback === 'function' ? 'frame' : 'playing'))
    },
  }
}
