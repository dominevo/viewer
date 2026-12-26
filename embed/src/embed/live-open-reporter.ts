/**
 * live-open-reporter — tells the app how far the opening of this player got (planning#1652).
 *
 * The same watchers that time the notification extension's tile (`live-timing.ts`), turned into the messages of
 * `src/live/live-open-report.ts`. The host owns the press and writes the line; this only says when the connection came
 * up, over which kind of path, and when the first picture was PRESENTED. Times are milliseconds since this page's own
 * navigation. After the picture nothing is watched any more: a later reconnect is not an opening.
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
  /** Each connection of this player, retries included: the last one before the picture is the one that carried it. */
  peer(pc: WatchedPeer): void
  video(el: WatchedVideo): void
  /** The broker said which live profile it serves. Until it does, the picture's profile is reported as unknown. */
  servedProfile(profile: string): void
}

export function createLiveOpenReporter(deps: LiveOpenReporterDeps): LiveOpenReporter {
  let drawn = false
  let served: LiveProfile | null = null
  let watching: ReadonlyArray<() => void> = []
  const report = (body: LiveTimingBody, signal: 'frame' | 'playing'): boolean => {
    if (drawn) return false
    const base = { type: LIVE_OPEN_MESSAGE, deviceId: deps.deviceId, pageMs: body.at } as const
    if (body.step === 'dtls-connected') deps.post({ ...base, step: 'connected' })
    else if (body.step === 'ice-connected') {
      deps.post({ ...base, step: 'path', ice: icePathOf(body.detail.localType, body.detail.remoteType, body.detail.protocol) })
    } else if (body.step === 'first-frame') {
      drawn = true
      watching.forEach((stop) => stop())
      watching = []
      deps.post({ ...base, step: 'drawn', signal, served })
    } else return false
    return true
  }
  const timing = (signal: 'frame' | 'playing'): LiveTimingReporter =>
    createLiveTimingReporter({ deviceId: deps.deviceId, now: deps.pageNow, post: (body) => report(body, signal) })

  return {
    servedProfile: (profile) => {
      served = liveProfileOf(profile)
    },
    ready: () => deps.post({ type: LIVE_OPEN_MESSAGE, step: 'ready', deviceId: deps.deviceId, pageMs: deps.pageNow() }),
    peer: (pc) => {
      if (!drawn) watching = [...watching, watchPeer(pc, timing('frame'))]
    },
    video: (el) => {
      if (!drawn) watchFirstFrame(el, timing(typeof el.requestVideoFrameCallback === 'function' ? 'frame' : 'playing'))
    },
  }
}
