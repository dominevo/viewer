/**
 * live-timing — the steps of one live open, reported to the iOS notification content extension (planning#1314).
 *
 * The extension times the open from the tap: it owns the web view's navigation steps and merges what the page
 * reports here (offer sent, answer received, ICE connected, first picture) into ONE timeline per open, so the
 * operator can see where the time goes. Every step carries `at`, the page's wall clock in epoch milliseconds; the
 * extension runs on the same device clock and subtracts its tap time. Measurement only: nothing here decides.
 *
 * Only the extension defines the handler (`host-bridge.postLiveTiming`); the web, Android and the app's WebView
 * get a no-op. A body carries step names, counts and candidate TYPES, never a URL, a token or an address.
 */
import type { TileOfferBridge } from '../components/grid-tile-offer'

export type LiveTimingStep =
  | 'embed-boot'
  | 'offer-sent'
  | 'answer-received'
  | 'ice-connected'
  | 'dtls-connected'
  | 'first-frame'
  | 'retry'
  | 'failure'

export type LiveTimingDetail = Readonly<Record<string, string | number | boolean>>

/** A step on the wire; `deviceId` is absent for the boot mark, which precedes the config. */
export interface LiveTimingBody {
  readonly step: LiveTimingStep
  readonly at: number
  readonly deviceId?: number
  readonly detail: LiveTimingDetail
}

export interface LiveTimingReporter {
  /** An offer left for the hub. The first is `offer-sent`; every later one is a `retry` carrying its attempt. */
  offerSent(detail?: LiveTimingDetail): void
  /** The hub answered. Only the first answer is a step; `ms` is how long the offer call took. */
  answerReceived(ms: number): void
  /** ICE reached connected. Once. */
  iceConnected(detail?: LiveTimingDetail): void
  /** The peer connection reached `connected`, which needs DTLS done (ICE alone does not). Once. */
  dtlsConnected(detail?: LiveTimingDetail): void
  /** The first picture was presented. Once. */
  firstFrame(detail?: LiveTimingDetail): void
  /** A step failed, named by `step` (`offer`, `ice`, `dtls`, `player`). Every failure is reported. */
  failure(step: string, detail?: LiveTimingDetail): void
}

export interface LiveTimingDeps {
  readonly deviceId: number
  readonly now: () => number
  readonly post: (body: LiveTimingBody) => boolean
}

export function createLiveTimingReporter(deps: LiveTimingDeps): LiveTimingReporter {
  let offers = 0
  let answered = false
  let connected = false
  let dtls = false
  let framed = false
  const emit = (step: LiveTimingStep, detail: LiveTimingDetail = {}): void => {
    deps.post({ step, at: deps.now(), deviceId: deps.deviceId, detail })
  }
  return {
    offerSent(detail) {
      offers += 1
      if (offers === 1) emit('offer-sent', detail)
      else emit('retry', { ...detail, attempt: offers })
    },
    answerReceived(ms) {
      if (answered) return
      answered = true
      emit('answer-received', { ms: Math.round(ms) })
    },
    iceConnected(detail) {
      if (connected) return
      connected = true
      emit('ice-connected', detail)
    },
    dtlsConnected(detail) {
      if (dtls) return
      dtls = true
      emit('dtls-connected', detail)
    },
    firstFrame(detail) {
      if (framed) return
      framed = true
      emit('first-frame', detail)
    },
    failure(step, detail) {
      emit('failure', { ...detail, step })
    },
  }
}

/** The boot mark: the page's script started. `pageMs` is the time since the page's own navigation began. */
export function bootBody(now: number, pageMs: number): LiveTimingBody {
  return { step: 'embed-boot', at: now, detail: { pageMs: Math.round(pageMs) } }
}

const MAX_REASON = 60

const KNOWN_ERROR_NAMES: ReadonlySet<string> = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'AbortError',
  'NetworkError',
  'NotAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'InvalidStateError',
  'OperationError',
  'TimeoutError',
  'SecurityError',
])

/** A failure reason that is an error NAME from a closed set: a message may carry an address or a host, so it is never read. */
export function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return typeof error
  return (KNOWN_ERROR_NAMES.has(error.name) ? error.name : 'Error').slice(0, MAX_REASON)
}

/**
 * Wrap the offer call so its two ends are steps. The answer is timed from the call; a rejection is a failure of
 * `offer` and is rethrown untouched, so the player's own retry and the low-profile fallback behave as before.
 */
export function timeOffer<A extends readonly unknown[], R>(
  offer: (...args: A) => Promise<R>,
  reporter: LiveTimingReporter,
  now: () => number,
  detail: () => LiveTimingDetail,
): (...args: A) => Promise<R> {
  return async (...args: A): Promise<R> => {
    const started = now()
    reporter.offerSent(detail())
    try {
      const result = await offer(...args)
      reporter.answerReceived(now() - started)
      return result
    } catch (error) {
      reporter.failure('offer', { reason: failureReason(error), ms: Math.round(now() - started) })
      throw error
    }
  }
}

/** How the selected candidate pair reaches the hub: the one number that says whether the media is relayed. */
export interface SelectedPair {
  /** `relay` when either end is relayed, else `srflx` when either is reflexive, else `host`. */
  readonly pair: 'relay' | 'srflx' | 'host' | 'unknown'
  readonly localType: string
  readonly remoteType: string
  readonly protocol: string
}

interface StatsEntry {
  readonly type?: unknown
  readonly id?: unknown
  readonly selectedCandidatePairId?: unknown
  readonly nominated?: unknown
  readonly state?: unknown
  readonly selected?: unknown
  readonly localCandidateId?: unknown
  readonly remoteCandidateId?: unknown
  readonly candidateType?: unknown
  readonly protocol?: unknown
}

const str = (v: unknown): string => (typeof v === 'string' ? v : 'unknown')

function pairKind(local: string, remote: string): SelectedPair['pair'] {
  if (local === 'relay' || remote === 'relay') return 'relay'
  if (local === 'srflx' || remote === 'srflx' || local === 'prflx' || remote === 'prflx') return 'srflx'
  if (local === 'host' || remote === 'host') return 'host'
  return 'unknown'
}

/** Read the selected pair out of a stats report. `unknown` when the browser exposes no selection. */
export function selectedPair(report: { forEach(cb: (entry: StatsEntry) => void): void }): SelectedPair {
  const byId = new Map<string, StatsEntry>()
  let selectedId: string | null = null
  report.forEach((entry) => {
    if (typeof entry.id === 'string') byId.set(entry.id, entry)
    if (entry.type === 'transport' && typeof entry.selectedCandidatePairId === 'string') {
      selectedId = entry.selectedCandidatePairId
    }
  })
  let chosen: StatsEntry | undefined = selectedId === null ? undefined : byId.get(selectedId)
  if (chosen === undefined) {
    byId.forEach((entry) => {
      const picked = entry.selected === true || (entry.nominated === true && entry.state === 'succeeded')
      if (chosen === undefined && entry.type === 'candidate-pair' && picked) chosen = entry
    })
  }
  if (chosen === undefined) return { pair: 'unknown', localType: 'unknown', remoteType: 'unknown', protocol: 'unknown' }
  const local = byId.get(str(chosen.localCandidateId))
  const remote = byId.get(str(chosen.remoteCandidateId))
  const localType = str(local?.candidateType)
  const remoteType = str(remote?.candidateType)
  return { pair: pairKind(localType, remoteType), localType, remoteType, protocol: str(local?.protocol) }
}

/** The part of a peer connection this watches; a real `RTCPeerConnection` satisfies it. */
export interface WatchedPeer {
  readonly iceConnectionState: string
  readonly connectionState: string
  addEventListener(type: 'iceconnectionstatechange' | 'connectionstatechange', listener: () => void): void
  removeEventListener(type: 'iceconnectionstatechange' | 'connectionstatechange', listener: () => void): void
  getStats(): Promise<{ forEach(cb: (entry: StatsEntry) => void): void }>
}

const watchedPeers = new WeakSet<object>()

/**
 * Report ICE reaching connected (with the pair), ICE going down, and the peer reaching `connected` (DTLS done, which
 * ICE alone does not say). A peer is watched once, however often it is handed in, and its statistics are read once.
 * Returns the way to stop watching.
 */
export function watchPeer(pc: WatchedPeer, reporter: LiveTimingReporter): () => void {
  if (watchedPeers.has(pc)) return () => undefined
  watchedPeers.add(pc)
  let iceFailed = false
  let statsRead = false
  const onState = (): void => {
    const state = pc.iceConnectionState
    if (state === 'connected' || state === 'completed') {
      if (statsRead) return
      statsRead = true
      void pc.getStats().then(
        (report) => reporter.iceConnected({ ...selectedPair(report) }),
        () => reporter.iceConnected({ pair: 'unknown' }),
      )
    } else if (state === 'failed') {
      // `disconnected` is often transient and recovers by itself: it is not a failure, so it is not reported.
      iceFailed = true
      reporter.failure('ice', { state })
    }
  }
  const onConnectionState = (): void => {
    const state = pc.connectionState
    if (state === 'connected') reporter.dtlsConnected()
    else if (state === 'failed' && !iceFailed) reporter.failure('dtls', { state })
  }
  pc.addEventListener('iceconnectionstatechange', onState)
  pc.addEventListener('connectionstatechange', onConnectionState)
  onState()
  onConnectionState()
  return () => {
    pc.removeEventListener('iceconnectionstatechange', onState)
    pc.removeEventListener('connectionstatechange', onConnectionState)
  }
}

/** The part of a video element the first picture is read from. */
export interface WatchedVideo {
  readonly videoWidth: number
  readonly videoHeight: number
  requestVideoFrameCallback?: (cb: () => void) => number
  addEventListener(type: 'playing' | 'resize', listener: () => void): void
  removeEventListener(type: 'playing' | 'resize', listener: () => void): void
}

const watchedVideos = new WeakSet<object>()

/**
 * Report the first PRESENTED frame with the resolution the hub actually sent. `requestVideoFrameCallback` fires when a
 * frame is composited; without it the `playing` event stands in, taken once the video has a size.
 */
export function watchFirstFrame(video: WatchedVideo, reporter: LiveTimingReporter): void {
  if (watchedVideos.has(video)) return
  watchedVideos.add(video)
  const report = (): void => {
    if (video.videoWidth <= 0) return
    video.removeEventListener('playing', report)
    video.removeEventListener('resize', report)
    reporter.firstFrame({ width: video.videoWidth, height: video.videoHeight })
  }
  if (typeof video.requestVideoFrameCallback === 'function') {
    video.requestVideoFrameCallback(report)
    return
  }
  video.addEventListener('playing', report)
  video.addEventListener('resize', report)
}

/** The reporter of a tile: only the notification extension has a timeline to report to, every other host gets null. */
export function reporterFor(enabled: boolean, deps: LiveTimingDeps): LiveTimingReporter | null {
  return enabled ? createLiveTimingReporter(deps) : null
}

/** The offer bridge with its two calls timed; with no reporter it is the SAME object, so no other host changes by a reference. */
export function timedBridge(
  bridge: TileOfferBridge,
  reporter: LiveTimingReporter | null,
  now: () => number,
  detail: () => LiveTimingDetail,
): TileOfferBridge {
  if (reporter === null) return bridge
  return {
    handleOffer: timeOffer(bridge.handleOffer, reporter, now, detail),
    reoffer: timeOffer(bridge.reoffer, reporter, now, detail),
  }
}
