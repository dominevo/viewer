/**
 * EmbedPlayerPage — login-bypassing, chrome-less live WebRTC player.
 *
 * Served with the Viewer at `/viewer/dominevo/embed/index.html?mode=player`
 * (see `EmbedApp`), loaded inside a native iOS WKWebView: WebKit's WebRTC stack
 * decodes H.265, which the React-Native app's native libwebrtc cannot, so the
 * native app draws its own chrome and hosts this page purely as the video surface.
 *
 * Auth comes from a JWT injected by the WebView (NOT a login form): the native
 * side sets `window.__DOMINEVO_EMBED__` BEFORE the page loads. We build a fresh
 * `System` SDK from that `{ serverUrl, token }` and reuse the REAL ui-library
 * client-offer player (`CameraStreamPlayer` + `useDeviceWebrtc`); no hand-rolled
 * WebRTC signaling.
 *
 * Contract (fixed — the WebView side depends on it exactly):
 *   IN  (set before load / web handshake): window.__DOMINEVO_EMBED__ = { serverUrl, token, deviceId, target, muted }
 *   OUT (every state change): emitHost({ type:'state', state, message? }) — RN postMessage or parent.postMessage
 *   IN  (once mounted):     window.__dominevoEmbed = { setMuted(b), setTarget(t), …, setMic(on) }
 *
 * The page may also be loaded WITHOUT a camera, take one later and give it back (planning#1368): the messages are in
 * `src/lib/page-camera.ts`, what must not outlive a camera in `embed/player-attachment.ts`.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createClipOfferIntent, opensInRecorded } from './clip-offer-intent'
import { useStallWatchdog } from '../embed/use-stall-watchdog'
import {
  SystemProvider,
  trpc,
  CameraStreamPlayer,
  useDeviceWebrtc,
  type ClientOfferResult,
  type AdaptiveHintsReport,
  type ClientStreamHints,
  type PlayerConnectionState,
  type PlayerWebrtcTarget,
  type WebrtcTarget,
} from '@dominevo/ui-library'
import type { LiveSession } from '@dominevo/ui-library/media-player'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  embedTargetSchema,
  type EmbedTarget,
} from '../embed/set-device-command'
import {
  type GridHighlightConfig,
  type TileOverlayConfig,
} from '../embed/embed-grid-config'
import { TileOverlayStacks } from '../components/TileOverlayStacks'
import { useHeardSound } from '../embed/page-sound'
import { TileBoxLayers } from '../components/TileBoxLayers'
import { TileHighlightBorder } from '../components/TileHighlightBorder'
import { useVideoAspect } from '../embed/use-video-aspect'
import { resolveTileLabels } from '../embed/tile-labels'
import type { ReservedSlots } from '../embed/overlay-contract'
import { parseDeviceInfo, type DeviceInfo } from '../embed/device-info'
import { NO_INSETS, parseInsets, type Insets } from '../embed/overlay-view'
import { useOverlayPlayback } from '../playback/use-overlay-playback'
import { DEFAULT_OVERLAY_SIZE, overlayScale, scaleVarStyle } from '../embed/overlay-size'
import { PaletteBridge } from '../embed/PaletteBridge'
import { useTileHighlight } from '../embed/use-tile-highlight'
import { THEME } from '../../../src/theme/tokens'
import {
  emitHost,
  onHostCommand,
  nativeHost,
  setLogDeviceTag,
  useEmbedConfig,
} from '../embed/host-bridge'
import { parsePlayerPageConfig } from '../embed/player-config'
import type { PlayerAttachment } from '../embed/player-attachment'
import { PAGE_CAPABILITIES, usePageCamera } from '../embed/use-page-camera'
import { readSound, SOUND_REPORT_DELAY_MS } from '../embed/sound-report'
import { RecordedTrackSession } from '../playback/recorded-track-session'
import { createRecordedCommandRouter } from '../playback/recorded-command-router'
import { fireInitialSeek } from '../playback/initial-seek'
import { StepWatch } from '../playback/step-watch.js'
import { isInPictureInPicture, TimelineGestureWatch } from '../playback/timeline-gesture-watch.js'
import { createLiveCaptureSession } from '../live/live-capture.js'
import { takeSnapshot } from '../live/frame-snapshot.js'
import {
  resolvePlaybackEntryProfile,
  resolvePlaybackUpgradeProfile,
} from '../playback/playback-profile.js'
import { useAutoReceiverDiagnostics } from '../embed/use-auto-receiver-diagnostics.js'
import { useHostBox } from '../embed/use-host-box.js'
import { createLiveOpenReporter } from '../embed/live-open-reporter'
import { PlayerPicture } from '../live-media/HostPicture'
import { useHostPicture, useHostPictureTalk } from '../live-media/use-host-picture'
import { watchPlayback } from '../live-media/host-playback'
import { HOST_PICTURE } from '../../../src/live/host-picture'
import { howOfMedia, howOfPeer } from '../live-media/opening-words'
import type { PageMedia } from '../live-media/page-media'
import type { EmbedPlayerState, PlayerStateMessage } from '../../../src/live/embed-player-messages'
import {
  LIVE_NOTES_MESSAGE,
  type LiveNotes,
  NO_LIVE_NOTES,
  qualityNoteOf,
  soundNoteOf,
} from '../../../src/live/live-notes'
import { isDeniedWord } from '../../../src/live/live-refusal-text'
import { endReportOf, type PlayerStateReport } from '../live-media/state-report'
import { useRecordingSound } from '../live-media/recording-sound'
import { isSameTarget } from '../live-media/use-held-target'
import { useLiveTransport } from '../live-media/use-live-transport'
import { usePagePlayback } from '../live-media/use-page-playback'
import { usePageTalk } from '../live-media/use-page-talk'

// ── Outbound state contract (page → WebView) ───────────────────────────────

interface EmbedStateMessage extends PlayerStateMessage {
  /**
   * What this page's command surface supports (D483).
   *
   * The host must be able to tell a page that can swap the camera in place
   * from one that cannot, and it cannot ask a WebView a synchronous question.
   * So the page ADVERTISES, on a message the host already receives, and the
   * host reads ABSENCE as "an older page" — capability detection rather than a
   * version number, which is the only form that stays correct when the app and
   * the hub-served embed are deployed independently (and they are: the app
   * ships OTA, this page ships with the orchestrator addon).
   */
  readonly caps?: readonly string[]
}

declare global {
  interface Window {
    __DOMINEVO_EMBED__?: unknown
    /** Page-level command surface — survives player remounts (the per-player
     *  `__dominevoEmbed` below is torn down on every camera swap). */
    __dominevoEmbedPage?: {
      /** In-place camera swap. Untrusted input — validated by
       *  `parseSetDeviceCommand`; malformed payloads no-op. */
      setDevice: (raw: unknown) => void
      /**
       * Apply a renewed access token without rebuilding the page. Empty /
       * non-string input is a no-op. Same token as the live one is a no-op
       * (avoids a reconnect flicker when the host re-asserts on mount).
       */
      setToken: (token: unknown) => void
      /** Put the page on a camera, in place of the one it is on, if any. Untrusted input. */
      takeCamera: (raw: unknown) => void
      /** Take the camera away; the page waits. Untrusted input. */
      giveBackCamera: (raw: unknown) => void
      /** The answer to a `ticketRequest` of this page (`src/live/page-ticket.ts`). Untrusted input. */
      ticketAnswer: (raw: unknown) => void
      /** The answer to a `channelRequest` of this page (`src/live/page-channel.ts`). Untrusted input. */
      channelAnswer: (raw: unknown) => void
    }
    __dominevoEmbed?: {
      setMuted: (muted: boolean) => void
      setTarget: (target: EmbedTarget) => void
      setStats: (stats: boolean) => void
      setHighlight: (highlight: GridHighlightConfig) => void
      /** Overlay contract (`embed/overlay-contract`). */
      setOverlay: (overlay: TileOverlayConfig | null | undefined) => void
      setReservedSlots: (slots: ReservedSlots) => void
      setControlsVisible: (visible: boolean) => void
      setPictureOnly: (on: boolean) => void
      setInsets: (insets: unknown) => void
      setLivePaused: (paused: boolean) => void
      setDeviceInfo: (info: unknown) => void
      setSnapshot: (snapshot: string) => void
      setMic: (on: boolean) => void
      fit: (w: number, h: number) => void
      /** `byItself`: no person asked, so a sleeping camera is not woken. */
      reconnect: (byItself?: boolean) => void
      // Recorded-playback timeline control (D42): pointer moves on the
      // per-viewer session — recorded frames arrive on the SAME track as live.
      playRecorded: (deviceId: number, epochMs: number, profile: string) => void
      // Move the pointer into a stored CLIP (D575). A clip is another position
      // of the recorded source pointer: recorded frames already arrive on the
      // SAME track, so a file needs no player of its own and everything after
      // this call travels on the clip's file-relative axis unchanged.
      playClip: (
        deviceId: number,
        clipId: string,
        provider: string,
        offsetMs: number,
        profile?: string,
        // The host makes sure of the clip it holds, which is not a tap: said to the hub only if this connection has
        // not said it. The host cannot know: the page opens on its clip by itself, before or after the picture plays.
        onlyIfMissing?: boolean,
        // The host's own loop, and no press: the media connection opens no clip for it.
        isLoop?: boolean,
      ) => void
      seek: (epochMs: number, stepId?: string) => void
      // `dragId` names the scrub gesture this call belongs to (optional — see
      // `RecordedTrackSession.begin`/`commit`): joins this page's own
      // diagnostic lines to the host's, and rides the wire on `scrubStart`/
      // `scrubCommit` for the hub's `scrub-feeder:*` lines to do the same.
      scrubCommit: (epochMs: number, dragId?: string) => void
      scrubStart: (dragId?: string) => void
      // `m`/`v` = the host's px→time mapping hint (ui-library/playback/drag-mapping): mode and
      // velocity. Optional — a host without the mapping sends the bare epoch,
      // and the hub aggregate reports its ticks as `mapUnknown`.
      scrubTo: (epochMs: number, m?: 'fine' | 'coarse', v?: number) => void
      scrubEnd: (epochMs: number) => void
      // Pre-run locate + read + demux server-side around the instant the
      // timeline opened on (safe while live — pure cache fill).
      timelineWarm: (epochMs: number) => void
      setRate: (rate: number) => void
      stepFrame: (dir: number, stepId?: string) => void
      goLive: () => void
      /** The commands that follow belong to this timeline gesture; `null` when it is over (`timeline-gesture-watch`). */
      measureGesture: (id: string | null) => void
      startLiveCapture: () => void
      stopLiveCapture: () => void
      /** Cut the frame on screen and post it back as `snapshot`. */
      snapshot: (id: string) => void
    }
    ReactNativeWebView?: {
      postMessage: (message: string) => void
    }
  }
}

/** Post a state transition to the host (RN WebView or browser iframe). */
function postStateReport(post: (msg: unknown) => void, report: PlayerStateReport): void {
  const payload: EmbedStateMessage = { type: 'state', ...report, caps: PAGE_CAPABILITIES }
  post(payload)
}

function postState(post: (msg: unknown) => void, deviceId: number, state: EmbedPlayerState, message?: string): void {
  postStateReport(post, { state, deviceId, ...(message === undefined ? {} : { message }) })
}

/**
 * Map the player's richer connection state onto the 3-state embed contract.
 * `disconnected` (a recoverable blip the player auto-reconnects from) and the
 * cold-start `idle` both surface as `connecting` so the native app shows a
 * spinner rather than a hard error during a transient drop.
 */
function toReportState(state: PlayerConnectionState): EmbedPlayerState {
  switch (state) {
    case 'playing':
      return 'playing'
    case 'error':
      return 'error'
    case 'connecting':
    case 'disconnected':
    case 'idle':
      return 'connecting'
  }
}

/** The profile recorded playback ENTERS at. Adaptive always starts on `low`
 *  so the first picture is the cheapest available; a bandwidth probe then
 *  climbs through mid/high. A PINNED profile is honoured exactly. */
function resolvePlaybackProfile(
  target: EmbedTarget,
  liveProfile: 'high' | 'mid' | 'low',
): string {
  return resolvePlaybackEntryProfile(target, liveProfile)
}

async function probePlaybackDownlinkMbps(): Promise<number | null> {
  if (typeof window === 'undefined') return null
  const origin = window.location.origin.replace(/\/+$/, '')
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 2500)
  const started = performance.now()
  try {
    const res = await fetch(`${origin}/adaptive-probe`, { signal: ctrl.signal })
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    const elapsedMs = Math.max(1, performance.now() - started)
    if (buf.byteLength < 1024) return null
    return (buf.byteLength * 8) / elapsedMs / 1000
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

function climbRecordedAfterProbe(
  session: RecordedTrackSession,
  deviceId: number,
  epochMs: number,
  target: EmbedTarget,
): void {
  if (target.kind !== 'adaptive') return
  void probePlaybackDownlinkMbps().then((mbps) => {
    if (mbps === null) return
    const next = resolvePlaybackUpgradeProfile(target, mbps)
    session.upgradePlayback(deviceId, epochMs, next)
  })
}

/** The embed target translated into the player/hook's `WebrtcTarget` union. */
function toWebrtcTarget(target: EmbedTarget): WebrtcTarget {
  return target.kind === 'adaptive'
    ? { kind: 'adaptive' }
    : { kind: 'profile', profile: target.profile }
}

/** Opaque player streamKey for a target — a change drives the player's SEAMLESS
 *  in-place switch (make-before-break); it is deliberately NOT a React `key`,
 *  because a remount tears the PeerConnection down and pays a full cold connect
 *  (~1s of black) on every profile change. */
function targetKey(target: EmbedTarget): string {
  return target.kind === 'adaptive' ? 'embed:adaptive' : `embed:profile:${target.profile}`
}

// ── Error state ──────────────────────────────────────────────────────────────

function EmbedError({ message }: { message: string }) {
  // Surface the error to the native app too — a missing/invalid config means
  // the player will never reach `connecting`, so without this the WebView
  // would hang on its own spinner forever.
  useEffect(() => {
    postStateReport(emitHost, { state: 'error', message })
  }, [message])
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: THEME.dark.mediaBlack,
        color: THEME.dark.danger,
        fontFamily: 'system-ui, sans-serif',
        fontSize: 13,
        padding: 16,
        textAlign: 'center',
      }}
    >
      Embed config error: {message}
    </div>
  )
}

// ── Player (inside the System/tRPC providers) ────────────────────────────────

interface EmbedPlayerProps {
  /** The camera's stay on this page. An in-place swap (`setDevice`) happens inside it. */
  readonly attachment: PlayerAttachment
  readonly deviceId: number
  readonly initialTarget: EmbedTarget
  readonly initialMuted: boolean
  readonly initialStats: boolean
  readonly initialHighlight?: GridHighlightConfig
  readonly initialOverlay?: TileOverlayConfig
  readonly initialSnapshot?: string
  /** Config-carried deep-link seek (epoch ms) — see `initialSeekMs` in the schema. */
  readonly initialSeekMs?: number
  /** Config-carried clip to open on — see `initialClipId` in the schema. */
  readonly initialClipId?: string
  readonly initialClipProvider?: string
  readonly initialClipProfile?: string
  /** The config's bearer, for `/adaptive-probe` only (D635): this page runs
   *  from `file://` in the native app, so no session cookie reaches the hub.
   *  Never logged. */
  readonly probeAuthToken: string
  /** The hub's media connection; `null` when WebRTC is chosen. */
  readonly media: PageMedia | null
  /** The host draws this camera's live picture itself, where `media` draws it at all. */
  readonly isHostPicture: boolean
  /** That picture can be heard as well. */
  readonly hasHostSound: boolean
  /** The host loaded this page again by itself. */
  readonly isUnasked: boolean
}

function EmbedPlayer({
  attachment,
  deviceId,
  initialTarget,
  initialMuted,
  initialStats,
  initialHighlight,
  initialOverlay,
  initialSnapshot,
  initialSeekMs,
  initialClipId,
  initialClipProvider,
  initialClipProfile,
  probeAuthToken,
  media,
  isHostPicture,
  hasHostSound,
  isUnasked,
}: EmbedPlayerProps) {
  const { system } = attachment
  // Shadows the page's own `emitHost` on purpose: nothing in here may speak past the end of the attachment.
  const emitHost = attachment.post
  const [target, setTarget] = useState<EmbedTarget>(initialTarget)
  // Stamp the camera onto every outgoing log message (→ tags.deviceId on the hub).
  useEffect(() => setLogDeviceTag(deviceId), [deviceId])
  // The live profile selector's decision, read fresh inside the mount-once
  // command surface (which captures a stale `target` otherwise). Recorded
  // playback reuses it: a pinned profile is forced; adaptive enters at `low`
  // and a bandwidth probe climbs through mid/high. Recorded playback has no
  // live ladder of its own — the probe is the climb.
  const targetRef = useRef<EmbedTarget>(target)
  targetRef.current = target
  const [muted, setMuted] = useState(initialMuted)
  const [stats, setStats] = useState(initialStats)
  const [highlight, setHighlight] = useState<GridHighlightConfig | undefined>(initialHighlight)
  const [snapshot, setSnapshot] = useState<string | undefined>(initialSnapshot)
  /** The person may not see this camera: until a picture comes no player gets a snapshot, not even one pushed later. */
  const [isDenied, setDenied] = useState(false)
  // The overlay contract: WHAT (config), WHERE the client's own chrome already
  // is (reserved slots). Recorded-playback values are the embed's own.
  const [overlayConfig, setOverlayConfig] = useState<TileOverlayConfig | undefined>(initialOverlay)
  const [reservedSlots, setReservedSlots] = useState<ReservedSlots>({})
  const [controlsVisible, setControlsVisible] = useState(true)
  const [pictureOnly, setPictureOnly] = useState(false)
  const [insets, setInsets] = useState<Insets>(NO_INSETS)
  const [livePaused, setLivePaused] = useState(false)
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo | undefined>(undefined)
  const overlayPlayback = useOverlayPlayback(system, deviceId)
  const overlayFeed = overlayPlayback.feed
  const overlayFrameRef = useRef<HTMLDivElement | null>(null)
  // The picture's own shape, read off the element: the boxes are placed on it.
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const videoAspect = useVideoAspect(videoEl)
  const overlayWords = useMemo(() => resolveTileLabels(overlayConfig?.labels), [overlayConfig?.labels])
  // Host-driven fast reconnect: each reconnect() bump forwards a new
  // reconnectSignal to the player, which reconnects WITHOUT remounting (keeps
  // the last decoded frame). The native shell calls this on a NetInfo
  // connectivity change / foreground resume INSTEAD of reloading the WebView.
  const [{ nonce: reconnectNonce, isAsked }, setReconnect] = useState({ nonce: 0, isAsked: !isUnasked })
  const reconnectPlayer = useCallback((byItself: boolean): void => {
    setReconnect(({ nonce }) => ({ nonce: nonce + 1, isAsked: !byItself }))
  }, [])
  /**
   * The player's own view of its connection, kept because the stall watchdog
   * needs it. `onStateChange` used to forward straight to the host and keep
   * nothing — but a frozen stream reports `playing`, so the one fact that
   * distinguishes "stalled" from "still connecting" was being thrown away.
   */
  const [playerState, setPlayerState] = useState<PlayerConnectionState>('idle')
  // Host pushes the real WebView pixel frame (WKWebView innerHeight is stale on
  // rotation); fall back to the window until the first fit() arrives.
  const { box, fit: fitBox } = useHostBox(attachment.box)

  const highlightType = useTileHighlight(system, deviceId, highlight)

  // Real client-offer signaling — the SAME hook the admin shell uses. No
  // hand-rolled WebRTC anywhere; the hook talks to the `webrtc-session` cap
  // over the token-authenticated tRPC client.
  const {
    handleOffer,
    getIceServers,
    addIceCandidate,
    getIceCandidates,
    closeSession,
    getSessionState,
    getSessionDebug,
    applyDownlinkProbe,
  } = useDeviceWebrtc(system.trpcClient, deviceId)

  const webrtcTarget = useMemo<WebrtcTarget>(() => toWebrtcTarget(target), [target])
  const [servedProfile, setServedProfile] = useState<'high' | 'mid' | 'low' | null>(null)
  /** The player's current PeerConnection — the getStats source of the #852 probe. */
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null)
  /** The live player's <video> — the rvfc source for receiver-credit acks. */
  const videoElRef = useRef<HTMLVideoElement | null>(null)
  /** The media connection's half of the same; one of the two is always null. */
  const mediaSessionRef = useRef<LiveSession | null>(null)
  const howDrawn = useCallback(
    () =>
      mediaSessionRef.current === null
        ? howOfPeer(peerConnectionRef.current)
        : howOfMedia(mediaSessionRef.current.opening, media?.channelSetUp() ?? null),
    [media],
  )
  /** What there is to say of the media connection's picture. The camera page draws it, where it already says such things. */
  const notesRef = useRef(NO_LIVE_NOTES)
  const tellNotes = useCallback(
    (changed: Partial<Omit<LiveNotes, 'deviceId'>>): void => {
      notesRef.current = { ...notesRef.current, ...changed }
      emitHost({ type: LIVE_NOTES_MESSAGE, deviceId, ...notesRef.current })
    },
    [deviceId, emitHost],
  )
  const recordingSound = useRecordingSound(deviceId, mediaSessionRef, tellNotes, emitHost)
  // How far this opening got, for the host's one `live:open` line. The player remounts per camera, and so does this.
  const [liveOpen] = useState(() =>
    createLiveOpenReporter({
      deviceId,
      post: emitHost,
      pageNow: () => performance.now(),
      how: howDrawn,
    }),
  )
  // Before anything else is said of this opening: the host starts its count again here.
  useLayoutEffect(() => {
    liveOpen.ready()
    if (media !== null) liveOpen.transport('media')
  }, [liveOpen, media])
  // Which of the two players draws this camera: the person's choice, and nothing else.
  const transport = useLiveTransport({
    media,
    hubUrl: system.serverUrl,
    hostOpensChannels: attachment.config.mediaChannel === true,
    reconnectSignal: reconnectNonce,
    onEnd: (reason, detail) => {
      liveOpen.trouble(reason)
      setPlayerState('error')
      tellNotes(NO_LIVE_NOTES)
      postStateReport(emitHost, { ...endReportOf(reason), deviceId })
      emitHost({ type: 'log', scope: 'transport', msg: 'no live picture here', data: { deviceId, reason, detail } })
      // The page has this to show.
      host.controller?.pageShows()
    },
  })
  const { controls: transportControls } = transport
  // Where the host draws the live picture, this page draws only what is not live (planning#1794).
  const host = useHostPicture({
    isOn: isHostPicture && transport.link !== null,
    hasHostSound,
    deviceId,
    opensInPage: initialSeekMs !== undefined || (initialClipId !== undefined && initialClipProvider !== undefined),
    muted,
    quality: target.kind === 'adaptive' ? 'auto' : target.profile,
    isAsked,
    reconnectSignal: reconnectNonce,
    post: emitHost,
  })
  // What the phone is told about this page's sound (planning#1771).
  useHeardSound(!host.pageMuted(muted) && playerState !== 'error')
  // The host's talk button: the wall's controller, driven by this one camera.
  const intercom = usePageTalk({
    hubUrl: system.serverUrl,
    token: probeAuthToken,
    isOnMedia: media !== null,
    features: (hubUrl) => media?.hub.of(hubUrl) ?? null,
    isViewComing: host.controller !== null,
  })
  useHostPictureTalk(host.controller, intercom.plane.talks)
  const { setActiveMic } = intercom
  /** When the media connection's view began, on the page's clock. */
  const mediaSinceRef = useRef(0)
  /** Attempts of the media connection that failed since its last picture. */
  const failuresRef = useRef(0)
  const onWebrtc = !transportControls.isMedia()
  // Receiver diagnostics on an `auto` (adaptive) session only; observes, decides nothing.
  const diagnosePeerConnection = useAutoReceiverDiagnostics({
    deviceId,
    enabled: onWebrtc && target.kind === 'adaptive',
    connected: playerState === 'playing',
    servedProfile,
  })

  // Bind the selected target into the player's target-agnostic callbacks —
  // mirrors StreamPanel: the player ships only an SDP offer, we close over
  // the target. `reoffer` carries the SERVER-chosen downgrade target verbatim
  // (adaptive re-offer), so it does NOT close over `webrtcTarget`.
  // Decided once at mount (the config-carried clip OR seek — the page opens in
  // recorded playback), consumed by the first offer. `initialClipRef` and
  // `initialSeekRef` are declared later and cleared on send, so they cannot
  // answer this. The re-offer below never carries the intent.
  const clipOfferIntentRef = useRef(
    // The media connection opens a recording itself: whatever follows it is asked for by a person.
    createClipOfferIntent(onWebrtc && opensInRecorded({ initialClipId, initialSeekMs })),
  )
  const playerHandleOffer = useMemo(
    () =>
      (
        sdpOffer: string,
        sessionId?: string,
        hints?: ClientStreamHints,
      ): Promise<ClientOfferResult> =>
        handleOffer(
          webrtcTarget,
          sdpOffer,
          sessionId,
          clipOfferIntentRef.current.forOffer(hints),
        ),
    [handleOffer, webrtcTarget],
  )
  const playerReoffer = useMemo(
    () =>
      (
        sessionId: string,
        sdpOffer: string,
        reofferTarget: PlayerWebrtcTarget,
        hints?: ClientStreamHints,
      ): Promise<ClientOfferResult> =>
        handleOffer(reofferTarget, sdpOffer, sessionId, hints),
    [handleOffer],
  )

  /** THE recorded surface (D42): one session per PeerConnection, every intent
   *  a pointer-move message, every picture on the track already on screen.
   *  Rebuilt per reconnect (a fresh connection carries a fresh channel). */
  const recordedSessionRef = useRef<RecordedTrackSession | null>(null)
  /** The frame the player renders into — the stall watchdog's search root. */
  const surfaceRef = useRef<HTMLDivElement | null>(null)

  /**
   * A frozen single-camera view heals itself.
   *
   * `use-stall-watchdog` was written for exactly this and wired only into
   * `GridTilePlayer`; `?mode=player` — what the native app opens for one
   * camera — was left with error-keyed recovery only, and a freeze is not an
   * error. Reported 2026-09-20: the live view froze repeatedly with 0.00% loss
   * and the decoded-frame counter still advancing, and pause + play was the
   * only way out. That gesture works because the session CAN be rebuilt; what
   * was missing is anything that decides to.
   *
   * Recovery bumps the SAME `reconnectNonce` the host's `api.reconnect()`
   * drives, so a self-healing rebuild runs the manual path's code — reconnect
   * without remount, keeping the last decoded frame on screen.
   */
  useStallWatchdog({
    containerRef: surfaceRef,
    // The media connection watches its own picture.
    playing: onWebrtc && playerState === 'playing',
    onRecover: () => {
      stepWatchRef.current.note('reconnect', { via: 'stall-watchdog' })
      reconnectPlayer(true)
      emitHost({
        type: 'log',
        scope: 'stream-debug',
        msg: 'stall-recovery',
        data: { reason: 'no presented frame while playing' },
      })
    },
  })
  const liveProfileRef = useRef<'high' | 'mid' | 'low'>('low')
  // What the player did around each one-frame press (planning#1295): the host's
  // press id, the wire traffic and the first answers, then anything that moves
  // the pointer in the seconds after. Silent outside that window.
  const stepWatchRef = useRef(
    new StepWatch({
      deviceId,
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => {
        if (typeof handle === 'number') window.clearTimeout(handle)
      },
      emit: (msg, data) => emitHost({ type: 'log', scope: 'step', msg, data }),
    }),
  )
  // What became of the timeline gesture the host named, for its one `live:timeline` line. Silent without a name.
  const [gestureWatch] = useState(
    () =>
      new TimelineGestureWatch({
        deviceId,
        pageNow: () => performance.now(),
        inPip: isInPictureInPicture,
        readsFrames: () => !transportControls.isMedia(),
        post: emitHost,
      }),
  )
  const initialClip =
    initialClipId === undefined || initialClipProvider === undefined
      ? null
      : { clipId: initialClipId, provider: initialClipProvider, profile: initialClipProfile }
  const playback = usePagePlayback({
    coming: () => (host.controller === null ? null : { momentMs: host.controller.momentMs() }),
    deviceId,
    startMs: initialSeekMs,
    startClip: initialClip,
    isOnMedia: transportControls.isMedia,
    post: emitHost,
    overlay: overlayFeed,
    gestures: gestureWatch,
    steps: () => stepWatchRef.current,
    tellNotes,
  })
  const [timeline] = useState(() => (host.controller === null ? playback : watchPlayback(playback, host.controller)))
  /** The state of the media connection's picture, whoever draws it. */
  const tellState = (report: PlayerStateReport): void => {
    if (report.message !== undefined && isDeniedWord(report.message)) {
      setDenied(true)
      setSnapshot(undefined)
    } else if (report.state === 'playing') setDenied(false)
    setPlayerState(report.state)
    postStateReport(emitHost, { ...report, deviceId })
  }
  useLayoutEffect(() =>
    host.listen({
      state: (report) => {
        tellState(report)
        if (report.state === 'playing') liveOpen.hostDrawn()
      },
      served: (served, reduced) => {
        tellNotes({ quality: qualityNoteOf(reduced) })
        if (served !== 'high' && served !== 'mid' && served !== 'low') return
        liveOpen.servedProfile(served)
        liveProfileRef.current = served
        setServedProfile(served)
      },
      sound: (isOn, reason) =>
        tellNotes({
          sound: soundNoteOf({ state: isOn ? 'playing' : 'silent', reason }, media?.hub.of(system.serverUrl) ?? null),
        }),
    }),
  )
  // Host command → recorded session, reporting a gap once (D42).
  const commandRouterRef = useRef(
    createRecordedCommandRouter({
      current: () => recordedSessionRef.current,
      onGap: (what) => {
        emitHost({
          type: 'log',
          scope: 'recorded:session',
          msg: 'pointer move with no open session',
          data: { what },
        })
        emitHost({ type: 'recState', state: 'error' })
      },
    }),
  )
  /**
   * The last `playClip` that could not be sent because the control channel was
   * not open yet, kept so it can be asserted the moment one is.
   *
   * The host already re-asserts a held clip whenever a PLAYER appears
   * (`clip-assert-on-player.ts`), and that is the wrong readiness signal for
   * this command: a player is `playing` when the VIDEO track flows, while
   * `playClip` travels on the DATA CHANNEL, which is negotiated separately and
   * opens later. Measured on a battery camera, 2026-09-22: `mount→playing` and
   * `playClip NOT sent — no open session` one millisecond apart, and the
   * operator saw the live edge instead of the clip.
   *
   * The LAST one, never a queue: a clip on the pointer is a STATE, not an
   * event, so replaying an older one would put the pointer somewhere the
   * operator has already left.
   */
  const pendingClipRef = useRef<
    | {
        readonly deviceId: number
        readonly clipId: string
        readonly provider: string
        readonly offsetMs: number
        readonly profile?: string
      }
    | null
  >(null)

  // ── Adaptive-tier join (the app's half; the hub logs its own) ─────────────
  // Two independent halves arrive at different times: what this client SENT
  // (the player's `onAdaptiveHints`, already deduped per decision change) and
  // what it GOT (`liveProfile`, pushed by the broker over the control channel).
  // Neither alone answers "why is it stuck on low" — a hub line proves it
  // scored SOME hints but not whether this app sent any, and a profile alone
  // does not say what was asked for. Emit the pair, once per change of either.
  const adaptiveSentRef = useRef<AdaptiveHintsReport | null>(null)
  const adaptiveLineRef = useRef<string | null>(null)
  const emitAdaptiveLine = (): void => {
    const sent = adaptiveSentRef.current
    if (sent === null) return
    const got = liveProfileRef.current
    const line = `${sent.phase}|${sent.viewportWidth ?? '-'}x${sent.viewportHeight ?? '-'}|${sent.devicePixelRatio ?? '-'}|${sent.downlinkMbps ?? '-'}|${sent.prefersTier ?? '-'}|${sent.probeOrigin ?? 'unreachable'}|${got}`
    if (line === adaptiveLineRef.current) return
    adaptiveLineRef.current = line
    emitHost({
      type: 'log',
      scope: 'adaptive',
      msg: 'tier decision',
      data: {
        deviceId,
        requested: target.kind === 'adaptive' ? 'adaptive' : `pinned:${target.kind}`,
        phase: sent.phase,
        // What the app SENT — the exact inputs the hub scored.
        viewportWidth: sent.viewportWidth ?? null,
        viewportHeight: sent.viewportHeight ?? null,
        devicePixelRatio: sent.devicePixelRatio ?? null,
        downlinkMbps: sent.downlinkMbps ?? null,
        prefersTier: sent.prefersTier ?? null,
        // Null means the downlink probe had no reachable origin, so the hub
        // could never have seen a downlink no matter how fast the link is.
        probeOrigin: sent.probeOrigin,
        // What the app GOT — the broker's live profile on this connection.
        liveProfile: got,
      },
    })
  }
  /** The still-unfired config-carried initial seek. Consumed when actually
   *  SENT (a channel that dies before opening leaves it for the reconnect's
   *  channel); once fired, later reconnects must NOT yank playback back. */
  const initialSeekRef = useRef<number | null>(onWebrtc ? (initialSeekMs ?? null) : null)
  // The clip half of the same idea. Fired from the same place, once, and
  // cleared so a later reload cannot replay a stale file.
  const initialClipRef = useRef(onWebrtc ? initialClip : null)

  /** Something newer was asked for: neither the clip the page was opened on nor a held one may be asserted later. */
  const dropWaitingClips = useCallback((): void => {
    initialClipRef.current = null
    pendingClipRef.current = null
  }, [])

  // ── Recorded playback (D42: the track IS the surface) ─────────────────────
  // There is no client recorded engine any more: recorded playback and scrub
  // ride the SAME WebRTC track as live, with the broker's per-viewer
  // TimelineSession moving the source pointer. There is no client-side
  // byte-range reader, decoder or preview surface.

  // ENFORCER for "the element keeps un-muting itself". The element-state
  // diagnostic caught the element muted at one sample and UN-muted 4 s later
  // with the desired state unchanged — some actor re-enables it after the
  // player's own mute effect. Until that actor is named, this holds the line
  // while the operator WANTS silence; recorded audio now rides the same track
  // as live (D42), so the mute owner is the single `muted` flag and nothing
  // else may force-silence recorded playback.
  useEffect(() => {
    if (!muted) {
      // ── The sweep's INVERSE, and it is not optional ────────────────────
      // The sweep below sets `t.enabled = false`, which is silence at the
      // TRACK, not at the element. Nothing used to set it back, so the
      // silence outlived the request for it: the operator opened a clip with
      // the audio icon off, the sweep disabled the track, he turned the icon
      // on, `muted` went false — and he heard nothing, because un-muting a
      // <video> does not re-enable a disabled track. Measured on 1436,
      // 2026-09-23: `first audio RTP sent` (Opus, payload 111),
      // `clip-stream:first-audio lateMs 0 droppedLate 0` — every layer
      // delivered, and the app silenced it. It read as a codec fault for a
      // day. A destructive sweep with no inverse is the defect, not the sweep.
      let restored = 0
      for (const v of Array.from(document.querySelectorAll('video'))) {
        const s = v.srcObject
        if (s instanceof MediaStream) {
          for (const t of s.getAudioTracks()) {
            if (!t.enabled) {
              t.enabled = true
              restored++
            }
          }
        }
      }
      if (restored > 0) {
        emitHost({
          type: 'log',
          scope: 'live-audio',
          msg: 'un-muted',
          data: { restored },
        })
      }
      // The media connection's player says itself how its sound goes (`sound-lines.ts`).
      if (!onWebrtc) return undefined
      const report = setTimeout(() => {
        const { verdict, elements } = readSound(document)
        emitHost({
          type: 'log',
          scope: 'live-audio',
          msg: 'sound after unmute',
          data: { verdict, elements },
        })
      }, SOUND_REPORT_DELAY_MS)
      return () => clearTimeout(report)
    }
    const id = setInterval(() => {
      let corrected = 0
      for (const v of Array.from(document.querySelectorAll('video'))) {
        if (!v.muted) {
          v.muted = true
          corrected++
        }
        const s = v.srcObject
        if (s instanceof MediaStream) {
          for (const t of s.getAudioTracks()) {
            if (t.enabled) {
              t.enabled = false
              corrected++
            }
          }
        }
      }
      if (corrected > 0) {
        emitHost({
          type: 'log',
          scope: 'live-audio',
          msg: 're-muted',
          data: { corrected },
        })
      }
    }, 1000)
    return () => clearInterval(id)
  }, [muted, onWebrtc])

  useEffect(
    () => () => {
      gestureWatch.dispose()
      recordedSessionRef.current?.dispose()
      // After an in-place swap the last press still gets its summary line, as it always has.
      if (attachment.isReleased()) stepWatchRef.current.dispose()
    },
    [gestureWatch, attachment],
  )

  // Expose the WebView → page control surface once mounted. `setTarget`
  // re-points the stream (the changed `streamKey` drives the player's SEAMLESS
  // make-before-break switch); `setMuted` toggles the <video> via the muted prop.
  useEffect(() => {
    // D42: ONE recorded surface — the track. Every handler below is a pointer
    // move on the session; a page with no open channel has no recorded surface
    // (the live connection is down too), so it reports the gap honestly
    // instead of pretending with a second engine.
    // See `recorded-command-router.ts`: a negotiating channel takes the moves
    // its session can hold for the open edge; anything else is a gap.
    const router = commandRouterRef.current
    const session = (): RecordedTrackSession | null => router.session()
    const withSession: typeof router.run = (what, action) => {
      const ran = router.run(what, action)
      // A still asked for outside a drag is a stray sample, not a player that failed.
      if (!ran && what !== 'scrubTo') gestureWatch.failed()
      return ran
    }
    // Entry profile — see `resolvePlaybackProfile`.
    const playbackProfile = (): string =>
      resolvePlaybackProfile(targetRef.current, liveProfileRef.current)
    const climbAfterProbe = (session: RecordedTrackSession, epochMs: number): void => {
      climbRecordedAfterProbe(session, deviceId, epochMs, targetRef.current)
    }
    // Release a scrub drag at `epochMs`: land playback on `low` immediately
    // (same profile as the drag — often already in RAM). If auto/forced want
    // a higher tier, the session GOP-first upgrades after 5 s of playback.
    const releaseScrub = (epochMs: number, dragId?: string): void => {
      withSession('scrubCommit', (current) => {
        const ok = current.landFromScrub(deviceId, epochMs, playbackProfile(), dragId)
        if (ok) climbAfterProbe(current, epochMs)
        return ok
      })
    }
    const capture = createLiveCaptureSession({ emit: emitHost, getVideo: () => host.pageElement(videoElRef.current), sound: recordingSound })
    window.__dominevoEmbed = {
      setMuted: (next) => {
        setMuted(next)
        // At once, for the browser that wants it in the touch; and again when it is asked for again.
        transportControls.setMuted(host.pageMuted(next))
        // The app writes on the element as well (`mute-inject.ts`). This picture has no sound of its own.
        if (transportControls.isMedia() && videoElRef.current !== null) videoElRef.current.muted = true
        // The acknowledgement half of the handoff (planning#937): the host logs
        // what it sent, this line says it ARRIVED and what the owner now holds.
        emitHost({
          type: 'log',
          scope: 'live-audio',
          msg: 'host mute applied',
          data: { muted: next },
        })
      },
      setTarget: (next) => {
        const parsed = embedTargetSchema.safeParse(next)
        if (!parsed.success) return
        // Chosen again: the picture may have come back in another one than the hub refused before.
        mediaSessionRef.current?.setQuality(parsed.data.kind === 'profile' ? parsed.data.profile : 'auto')
        // The same again is not another one: the WebRTC player keeps its stream.
        setTarget((before) => (isSameTarget(before, parsed.data) ? before : parsed.data))
      },
      setStats: (next) => setStats(next),
      setHighlight: (next) => setHighlight(next),
      setOverlay: (next) => setOverlayConfig(next ?? undefined),
      setReservedSlots: (next) => setReservedSlots(next),
      setControlsVisible: (next) => {
        // What a tap on the picture does.
        recordingSound.touched()
        setControlsVisible(next !== false)
      },
      setPictureOnly: (next) => setPictureOnly(next === true),
      setInsets: (next) => setInsets(parseInsets(next)),
      setLivePaused: (next) => setLivePaused(next === true),
      setDeviceInfo: (next) => setDeviceInfo(parseDeviceInfo(next)),
      setSnapshot: (next) => setSnapshot(next),
      setMic: (on: boolean) => {
        setActiveMic(on ? deviceId : null)
      },
      fit: fitBox,
      reconnect: (byItself = false) => {
        stepWatchRef.current.note('reconnect', { via: 'host' })
        reconnectPlayer(byItself)
        if (!byItself) timeline.again()
      },
      // Recorded-playback timeline control (D42): every command is a pointer
      // move on the per-viewer session — the track is the only surface.
      playRecorded: (devId, epochMs, profile) => {
        if (!Number.isFinite(epochMs)) return
        // The newest intent wins: a clip still waiting for a channel is older
        // than this position, and asserting it later would undo this move.
        dropWaitingClips()
        if (transportControls.isMedia()) return timeline.seek(epochMs)
        withSession('playRecorded', (current) =>
          current.playRecorded(devId, epochMs, profile),
        )
      },
      playClip: (devId, clipId, provider, offsetMs, profile, onlyIfMissing, isLoop) => {
        // Every outcome of this call is reported: when the local embed does not start, the app falls back to the hub's
        // copy, which may be a different build.
        // Defensive, exactly as the seek above: a malformed command is a
        // NO-OP, never a guess. An id is the only thing that addresses the
        // file, so an empty one has nothing to play.
        if (
          !Number.isFinite(offsetMs) ||
          typeof clipId !== 'string' ||
          clipId.length === 0 ||
          typeof provider !== 'string' ||
          provider.length === 0
        ) {
          emitHost({
            type: 'log',
            scope: 'clip:play',
            msg: 'playClip REFUSED — the command is malformed',
            data: { deviceId: devId, clipId: String(clipId).slice(0, 120), provider, offsetMs },
          })
          return
        }
        if (transportControls.isMedia()) {
          return timeline.playClip(clipId, provider, offsetMs, isLoop ? 'loop' : onlyIfMissing ? 'host-makes-sure' : 'press')
        }
        emitHost({
          type: 'log',
          scope: 'clip:play',
          msg: 'playClip arrived',
          data: { deviceId: devId, clipId: clipId.slice(0, 120), provider, offsetMs, profile: profile ?? null },
        })
        if (onlyIfMissing === true && session()?.hasClip(devId, clipId, provider, profile) === true) {
          emitHost({
            type: 'log',
            scope: 'clip:play',
            msg: 'playClip not repeated: this connection has the clip',
            data: { deviceId: devId, clipId: clipId.slice(0, 120) },
          })
          return
        }
        const sent = withSession('playClip', (current) =>
          current.playClip(devId, clipId, provider, offsetMs, profile),
        )
        // Held, not dropped: the channel opens a beat after the video track,
        // and a command lost in that gap leaves the operator on the live edge
        // with nothing to retry it. It is newer than the clip the page was opened on.
        dropWaitingClips()
        pendingClipRef.current = sent
          ? null
          : { deviceId: devId, clipId, provider, offsetMs, ...(profile !== undefined ? { profile } : {}) }
        emitHost({
          type: 'log',
          scope: 'clip:play',
          msg: sent
            ? 'playClip taken by the session (sent, or held for the channel open edge)'
            : 'playClip HELD — no open session yet',
          data: { deviceId: devId, sent },
        })
      },
      seek: (epochMs, stepId) => {
        // Defensive: a malformed command (missing epoch) must be a NO-OP.
        if (!Number.isFinite(epochMs)) return
        // A ±jog press (planning#1295): its id opens the same watch a frame step does.
        if (stepId !== undefined) stepWatchRef.current.beginSeek(stepId, epochMs)
        if (!timeline.isClip()) overlayFeed.seek(epochMs)
        if (transportControls.isMedia()) return timeline.seek(epochMs)
        // A bare seek (heatmap tap, date change) is "play from here": send it
        // as playRecorded so it carries the PLAYBACK profile — a plain seek
        // would inherit whatever the server profile last was (a scrub pinned
        // `low`), and the tap would play at thumbnail quality.
        withSession('seek', (current) => {
          // On a FILE the seek is the wire's own `seek`, file-relative, which
          // the broker routes to the clip feeder. `playRecorded` would LEAVE
          // the clip (that is the server's `leaveClip` message), and there is
          // no tier to climb to afterwards — the session refuses the climb
          // by name if asked.
          if (current.holdsClip()) return current.seek(epochMs)
          dropWaitingClips()
          const ok = current.playRecorded(deviceId, epochMs, playbackProfile())
          if (ok) climbAfterProbe(current, epochMs)
          return ok
        })
      },
      scrubCommit: (epochMs, dragId) => {
        if (!Number.isFinite(epochMs)) return
        if (!timeline.isClip()) overlayFeed.seek(epochMs)
        if (transportControls.isMedia()) return timeline.scrubCommit(epochMs, dragId)
        releaseScrub(epochMs, dragId)
      },
      // Drag: the server pushes the keyframe train on the visible WebRTC track.
      // Without an open session there is no alternate scrub engine.
      scrubStart: (dragId) => {
        emitHost({
          type: 'log',
          scope: 'recorded:scrub',
          msg: 'scrubStart',
          data: { dragId },
        })
        if (transportControls.isMedia()) return timeline.scrubStart(dragId)
        withSession('scrubStart', (current) => current.begin(dragId))
      },
      scrubTo: (epochMs, m, v) => {
        if (!Number.isFinite(epochMs)) return
        if (!timeline.isClip()) overlayFeed.seek(epochMs)
        // Both halves or neither: a mode without its velocity would put a
        // guessed number into the hub's per-drag percentiles (the server
        // drops half-hints the same way).
        const hint =
          (m === 'fine' || m === 'coarse') && Number.isFinite(v)
            ? { mode: m, velocityPxPerS: v as number }
            : undefined
        if (transportControls.isMedia()) {
          return timeline.scrubTo(epochMs, hint && { mode: hint.mode, velocity: hint.velocityPxPerS })
        }
        withSession('scrubTo', (current) => {
          if (!current.isActive()) return false
          current.retarget(epochMs, hint)
          return true
        })
      },
      timelineWarm: (epochMs) => {
        if (!Number.isFinite(epochMs)) return
        if (transportControls.isMedia()) return timeline.warm(epochMs)
        // Fire-and-forget cache fill — deliberately NOT withSession: warming
        // must be silent when the session is not up yet (the timeline can
        // open before the data channel), never an error state.
        session()?.warm(epochMs)
      },
      scrubEnd: (epochMs) => {
        if (!Number.isFinite(epochMs)) return
        if (transportControls.isMedia()) return timeline.scrubCommit(epochMs)
        // Same as scrubCommit: one pointer move from drag to playback.
        releaseScrub(epochMs)
      },
      setRate: (rate) => {
        // Defensive: a malformed command (missing rate) must be a NO-OP.
        if (!Number.isFinite(rate)) return
        overlayFeed.rate(rate)
        if (transportControls.isMedia()) return timeline.setRate(rate)
        withSession('setRate', (current) => current.setRate(rate))
      },
      stepFrame: (dir, stepId) => {
        if (dir !== 1 && dir !== -1) return
        const watch = stepWatchRef.current
        watch.begin(stepId, dir, {
          sessionUp: transportControls.isMedia() || recordedSessionRef.current !== null,
        })
        if (transportControls.isMedia()) return timeline.step(dir, stepId)
        const ran = withSession('stepFrame', (current) => current.stepFrame(dir, stepId))
        if (!ran) watch.refused('no open session or channel')
      },
      // Go-live: one pointer move — the broker ungates the live feed and
      // replays the GOP pre-buffer from its keyframe, so live resumes
      // decodable immediately on the SAME track.
      goLive: () => {
        // Leaving the clip un-holds it: a pending assert that fired after this
        // would drag the pointer back into a file the operator has left.
        dropWaitingClips()
        if (transportControls.isMedia()) return timeline.goLive()
        if (withSession('goLive', (current) => current.goLive())) {
          emitHost({ type: 'recState', state: 'live' })
        }
      },
      measureGesture: (id) => gestureWatch.announce(id),
      startLiveCapture: () => capture.start(),
      stopLiveCapture: () => capture.stop(),
      snapshot: (id) => takeSnapshot({ emit: emitHost, getVideo: () => host.pageElement(videoElRef.current) }, id),
    }
    // Any mute the host injected BEFORE this point hit a missing surface and
    // was dropped (planning#937); the host re-sends its current value on this.
    emitHost({ type: 'controlsReady' })
    return () => {
      capture.abort()
      if (window.__dominevoEmbed) delete window.__dominevoEmbed
    }
    // deviceId is stable for the lifetime of this player; fitBox is stable.
  }, [deviceId, fitBox, gestureWatch, dropWaitingClips, transportControls, timeline, setActiveMic, recordingSound])

  // Report the intercom (talk-back) state to the host whenever it changes.
  const { micState, trouble: talkTrouble } = intercom
  useEffect(() => {
    emitHost({ type: 'micState', state: micState, ...(talkTrouble === null ? {} : { reason: talkTrouble.word }) })
  }, [micState, talkTrouble])

  // Web (iframe) command channel: route `embed-command` messages to the SAME
  // handlers the native host drives via injected JS. Dormant on native (no
  // embed-command messages are posted there).
  useEffect(
    () =>
      onHostCommand((command) => {
        const api = window.__dominevoEmbed
        if (!api) return
        const kind = command.kind as string
        switch (kind) {
          case 'setMuted':
            api.setMuted(command.value as boolean)
            break
          case 'setTarget':
            api.setTarget(command.value as Parameters<typeof api.setTarget>[0])
            break
          case 'setStats':
            api.setStats(command.value as boolean)
            break
          case 'setHighlight':
            api.setHighlight(command.value as Parameters<typeof api.setHighlight>[0])
            break
          case 'setOverlay':
            api.setOverlay(command.value as Parameters<typeof api.setOverlay>[0])
            break
          case 'setReservedSlots':
            api.setReservedSlots(command.value as Parameters<typeof api.setReservedSlots>[0])
            break
          case 'setControlsVisible':
            api.setControlsVisible(command.value === true)
            break
          case 'setPictureOnly':
            api.setPictureOnly(command.value === true)
            break
          case 'setInsets':
            api.setInsets(command.value)
            break
          case 'setLivePaused':
            api.setLivePaused(command.value === true)
            break
          case 'setDeviceInfo':
            api.setDeviceInfo(command.value)
            break
          case 'setSnapshot':
            api.setSnapshot(command.value as string)
            break
          case 'setMic':
            api.setMic(command.value as boolean)
            break
          case 'fit':
            api.fit(command.w as number, command.h as number)
            break
          case 'reconnect':
            api.reconnect()
            break
          case 'playRecorded':
            api.playRecorded(
              command.deviceId as number,
              command.epochMs as number,
              command.profile as string,
            )
            break
          case 'playClip': {
            // The browser host's way to the same call the app injects; a field of the wrong type is refused there or here.
            const { deviceId, clipId, provider, offsetMs, profile, onlyIfMissing, isLoop } = command
            if (
              typeof deviceId !== 'number' ||
              typeof clipId !== 'string' ||
              typeof provider !== 'string' ||
              typeof offsetMs !== 'number'
            ) {
              emitHost({ type: 'log', scope: 'clip:play', msg: 'playClip REFUSED — the message is malformed', data: {} })
              break
            }
            api.playClip(
              deviceId,
              clipId,
              provider,
              offsetMs,
              typeof profile === 'string' ? profile : undefined,
              onlyIfMissing === true,
              isLoop === true,
            )
            break
          }
          // Epoch-carrying commands: the RN host injects `epochMs` (see
          // LiveViewWebView), NOT `value` — reading only `value` passed
          // `undefined` epochs through to the feeder, which then seeked to an
          // arbitrary point (live-diagnosed 2026-07-17: heatmap tap landing on
          // a completely different recording moment; scrub commits no-oping).
          // `value` is kept as a fallback for any legacy sender.
          case 'seek':
            api.seek(
              (command.epochMs ?? command.value) as number,
              typeof command.stepId === 'string' ? command.stepId : undefined,
            )
            break
          case 'scrubCommit':
            api.scrubCommit(
              (command.epochMs ?? command.value) as number,
              command.dragId as string | undefined,
            )
            break
          case 'scrubStart':
            api.scrubStart(command.dragId as string | undefined)
            break
          case 'scrubTo':
            api.scrubTo(
              (command.epochMs ?? command.value) as number,
              command.m as 'fine' | 'coarse' | undefined,
              command.v as number | undefined,
            )
            break
          case 'scrubEnd':
            api.scrubEnd((command.epochMs ?? command.value) as number)
            break
          case 'timelineWarm':
            api.timelineWarm((command.epochMs ?? command.value) as number)
            break
          case 'setRate':
            api.setRate((command.rate ?? command.value) as number)
            break
          case 'stepFrame': {
            // Accept dir strictly as 1 | -1; anything else is a no-op.
            const dir = command.dir
            if (dir === 1 || dir === -1) {
              api.stepFrame(dir, typeof command.stepId === 'string' ? command.stepId : undefined)
            }
            break
          }
          case 'goLive':
            api.goLive()
            break
          case 'measureGesture':
            if (typeof command.id === 'string' || command.id === null) api.measureGesture(command.id)
            break
          case 'startLiveCapture':
            api.startLiveCapture()
            break
          case 'stopLiveCapture':
            api.stopLiveCapture()
            break
          case 'snapshot':
            if (typeof command.id === 'string') api.snapshot(command.id)
            break
          default:
            break
        }
      }),
    [emitHost],
  )

  const key = targetKey(target)
  const holdVideoElement = (el: HTMLVideoElement | null): void => {
    videoElRef.current = el
    if (el !== null) liveOpen.video(el)
    gestureWatch.video(el)
    setVideoEl(el)
  }

  return (
    <div
      ref={surfaceRef}
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        width: box.w,
        height: box.h,
        background: host.isTransparent ? 'transparent' : THEME.dark.mediaBlack,
      }}
    >
      {media === null ? (
        <CameraStreamPlayer
          serverUrl={system.serverUrl}
          applyDownlinkProbe={applyDownlinkProbe}
          streamKey={key}
          autoPlay
          // D42: recorded audio rides the SAME track as live (the feeder pushes
          // it on the shared audio sender), so the single mute owner covers
          // every mode — there is no second audio path to silence.
          muted={muted}
          // The native app draws its own chrome — no toolbar/overlay/controls.
          showControls={false}
          showStats={stats}
          // The numbers also travel OUT, once a second, to whoever hosts this
          // page. In the native app the overlay below cannot be opened at all —
          // the RN gesture layer owns the touches over this WebView — so the host
          // renders them in its own status card instead. On the web the overlay
          // is still the surface and this costs one postMessage a second.
          onDebugStats={(sample) =>
            emitHost({ type: 'log', scope: 'stream-debug', msg: 'sample', data: sample })
          }
          // Recorded playback census (getStats + video clock). Always shipped
          // via the host (`embed:playback`) — not gated on debug mode.
          onPlaybackStats={(data) => emitHost({ type: 'log', scope: 'playback', msg: 'stats', data })}
          // Cold-start phase breakdown → the host log (once per connect + once on
          // first decoded frame). This is the number the "stream takes ~10s"
          // investigation reads — without the bridge it dies in the WebView console.
          onConnectTiming={(timing) =>
            emitHost({
              type: 'log',
              scope: 'webrtc-timing',
              msg: 'connect',
              data: timing,
            })
          }
          // Report the client's live network conditions to the broker so the
          // ADAPTIVE ladder can downgrade "auto" under a poor link. Only relevant
          // for adaptive sessions (a pinned profile ignores the ladder).
          onClientNetworkSample={
            target.kind === 'adaptive'
              ? (sample) => {
                  void system.trpcClient.networkQuality.reportClientStats
                    .mutate({ deviceId, ...sample })
                    .catch(() => {
                      /* best-effort telemetry — a dropped sample just delays a tier change */
                    })
                }
              : undefined
          }
          // D635: the downlink probe needs a session; a `file://` page has no
          // cookie, so the config's bearer rides along. Absent it, the probe
          // reads unknown and the live ladder never climbs past its try.
          probeAuthToken={probeAuthToken}
          className="w-full h-full"
          onAdaptiveHints={(report) => {
            adaptiveSentRef.current = report
            emitAdaptiveLine()
          }}
          handleOffer={playerHandleOffer}
          reoffer={playerReoffer}
          getSessionState={getSessionState}
          getSessionDebug={getSessionDebug}
          getIceServers={getIceServers}
          addIceCandidate={addIceCandidate}
          getIceCandidates={getIceCandidates}
          closeSession={closeSession}
          reconnectSignal={reconnectNonce}
          posterUrl={isDenied ? undefined : snapshot}
          onStateChange={(s) => {
            if (s === 'playing') setDenied(false)
            setPlayerState(s)
            postState(emitHost, deviceId, toReportState(s))
          }}
          onError={(message) => postState(emitHost, deviceId, 'error', message)}
          // Every auto-retry attempt (and the exhaustion edge) ships to the hub
          // log pipeline tagged with this camera (`setLogDeviceTag`) — a retry
          // loop nobody can see is how a camera stays dark while looking busy.
          onReconnectAttempt={(action) =>
            emitHost({
              type: 'log',
              scope: 'live:retry',
              msg: action.kind === 'retry' ? 'auto-retry scheduled' : 'auto-retry exhausted',
              data: action,
            })
          }
          // The push-scrub transport: the control channel on THIS PeerConnection
          // (client-created, so it is negotiated into the offer). Each reconnect
          // builds a fresh connection + channel — replace the session with it.
          onPeerConnection={(pc) => {
            peerConnectionRef.current = pc
            attachment.holdPeer(pc)
            liveOpen.peer(pc)
            diagnosePeerConnection(pc)
          }}
          onControlChannel={(channel) => {
            // A move the old session held for an open edge that never came (an
            // auto-retry replaced a channel still negotiating) is CARRIED into
            // this one — disposing it with the move would leave the operator on
            // the live edge with the host's one re-assert already spent.
            const carried = recordedSessionRef.current?.takeHeld() ?? null
            stepWatchRef.current.note('session-recreated')
            gestureWatch.reconnected(carried !== null)
            recordedSessionRef.current?.dispose()
            commandRouterRef.current.resetGap()
            recordedSessionRef.current = new RecordedTrackSession({
              channel,
              video: () => videoElRef.current,
              // A held move that can no longer be sent (the channel closed, or
              // stayed `connecting` too long): the host's play recovery applies.
              onHeldDropped: () => emitHost({ type: 'recState', state: 'error' }),
              // Server playback state + playhead ride the same channel — the
              // page just forwards them to the host chrome.
              onWire: (msg) => {
                gestureWatch.wire(msg.t)
                // A step's own message is already said by `begin`/`refused`.
                if (msg.t === 'stepFrame') return
                stepWatchRef.current.note('send', {
                  t: msg.t,
                  epoch: msg.epoch,
                  rate: msg.rate,
                  dragId: msg.dragId,
                })
              },
              onState: (state) => {
                stepWatchRef.current.state(state)
                gestureWatch.state(state)
                overlayFeed.state(state)
                emitHost({ type: 'recState', state })
              },
              onPosition: (epochMs) => {
                stepWatchRef.current.position(epochMs)
                overlayFeed.position(epochMs)
                emitHost({ type: 'position', positionMs: epochMs })
              },
              onPositionStamp: (rtpTs, pushed) => gestureWatch.position(rtpTs, pushed),
              // The frame on screen, not the send cursor (planning#728 P2).
              presentedEveryFrame: () => stepWatchRef.current.activeId() !== null,
              onPresented: (epochMs) => {
                stepWatchRef.current.presented(epochMs)
                overlayFeed.presented(epochMs)
                emitHost({ type: 'presented', positionMs: epochMs })
              },
              onServedProfile: (served) =>
                emitHost({ type: 'servedProfile', profile: served.profile, requested: served.requested }),
              // The clip's REAL length, measured by the broker from the file's
              // own index and named by clip — the host draws its progress
              // against this, never against the camera's catalog row (which
              // freezes while a file is still growing).
              onClipDuration: (report) =>
                emitHost({ type: 'clipDuration', clipId: report.clipId, durationMs: report.durationMs }),
              // Whether the clip is carrying sound, and why not (D600, D621).
              // Re-sent by the broker whenever the rate crosses 1×, so the host
              // can tell a clip the SPEED silenced from one whose stream broke.
              onClipAudio: (report) => emitHost({ type: 'clipAudio', ...report }),
              // The camera cut this replay short (D623). One message, at the end
              // of the stream, relayed exactly as it arrived: the host names the
              // clip it is about and draws the hub's own sentence — there is no
              // retry, and nothing here re-words a measurement it did not make.
              onClipIncomplete: (report) => emitHost({ type: 'clipIncomplete', ...report }),
              onLiveProfile: (profile) => {
                liveProfileRef.current = profile
                liveOpen.servedProfile(profile)
                setServedProfile(profile)
                emitAdaptiveLine()
              },
              onFirstFrame: () => emitHost({ type: 'scrubDrawn' }),
              getStats: async () => peerConnectionRef.current?.getStats() ?? null,
              onLog: (msg, data) => {
                // Held-move flushes, upgrades and vetoes inside a press window
                // are the resync candidates; the watch tags them with the press.
                stepWatchRef.current.note(msg)
                emitHost({
                  type: 'log',
                  scope: msg.startsWith('playback:') ? 'playback' : 'scrub',
                  msg,
                  data,
                })
              },
            })
            /**
             * Put the pointer on the clip that is WAITING for a channel.
             *
             * Two can be waiting, for the same reason: a config-carried one
             * (deep link) and one the host asserted while the channel was still
             * negotiating. `playClip` rides the data channel, and this callback
             * fires right after `createDataChannel` — BEFORE the offer — so the
             * channel is `connecting` here, not open. The old comment claimed
             * this was "the channel's open edge"; it is the creation edge, and
             * that is exactly why the deep-link path had a
             * "NOT opened — no session yet" branch it could not recover from.
             *
             * So it is tried now (harmless, and correct on a reconnect where the
             * channel is already up) and again on the channel's real `open`.
             */
            const assertWaitingClip = (): void => {
              const session = recordedSessionRef.current
              if (session === null) return
              const initial = initialClipRef.current
              if (initial !== null) {
                const sent = session.playClip(deviceId, initial.clipId, initial.provider, 0, initial.profile)
                emitHost({
                  type: 'log',
                  scope: 'clip:play',
                  msg: sent ? 'initial clip opened' : 'initial clip still waiting for the channel',
                  data: { deviceId, clipId: initial.clipId.slice(0, 120), sent },
                })
                if (sent) initialClipRef.current = null
                return
              }
              const held = pendingClipRef.current
              if (held === null) return
              const sent = session.playClip(
                held.deviceId,
                held.clipId,
                held.provider,
                held.offsetMs,
                held.profile,
              )
              emitHost({
                type: 'log',
                scope: 'clip:play',
                msg: sent ? 'held clip asserted on the open channel' : 'held clip still waiting',
                data: { deviceId: held.deviceId, clipId: held.clipId.slice(0, 120), sent },
              })
              if (sent) pendingClipRef.current = null
            }
            // The channel's REAL open edge. Without it a clip tapped while the
            // player was coming up is lost: the video track reaches `playing`
            // first, the host asserts on that, and the command arrives with
            // nothing to carry it.
            channel.addEventListener('open', assertWaitingClip)
            assertWaitingClip()
            // After the waiting clip: the carried move was asked for later, and
            // the newest intent is where the pointer goes.
            if (carried !== null) recordedSessionRef.current?.adoptHeld(carried)
            if (initialSeekRef.current !== null) {
              const fire = (): void => {
                const pending = initialSeekRef.current
                if (pending === null) return
                const profile = resolvePlaybackProfile(targetRef.current, liveProfileRef.current)
                if (fireInitialSeek(recordedSessionRef.current, deviceId, pending, profile)) {
                  initialSeekRef.current = null
                  if (recordedSessionRef.current) {
                    climbRecordedAfterProbe(
                      recordedSessionRef.current,
                      deviceId,
                      pending,
                      targetRef.current,
                    )
                  }
                  emitHost({
                    type: 'log',
                    scope: 'recorded:initial-seek',
                    msg: 'config-carried seek fired',
                    data: { epochMs: pending, profile },
                  })
                }
              }
              if (channel.readyState === 'open') fire()
              else channel.addEventListener('open', fire, { once: true })
            }
          }}
          onVideoElement={holdVideoElement}
        />
      ) : transport.link === null ? (
        isDenied || snapshot === undefined ? null : <img src={snapshot} alt="" className="w-full h-full object-contain" />
      ) : (
        <PlayerPicture
          picture={host.controller}
          link={transport.link}
          hubUrl={system.serverUrl}
          media={media}
          controls={transportControls}
          timeline={timeline}
          onClip={timeline.clipNews}
          talk={intercom.plane}
          deviceId={deviceId}
          target={target}
          token={probeAuthToken}
          reconnectSignal={reconnectNonce}
          isAsked={isAsked && timeline.mayOpen()}
          isMuted={muted}
          {...(snapshot === undefined || isDenied ? {} : { posterUrl: snapshot })}
          onVideoElement={holdVideoElement}
          onSession={(session) => {
            mediaSessionRef.current = session
            mediaSinceRef.current = performance.now()
          }}
          onState={(s) => {
            tellState(timeline.stateReport(s, media.isHubOld()))
            if (s.state !== 'playing' || failuresRef.current === 0) return
            const data = { deviceId, failures: failuresRef.current }
            emitHost({ type: 'log', scope: 'transport', msg: 'live picture is back', data })
            failuresRef.current = 0
          }}
          onTrouble={(trouble) => {
            failuresRef.current = trouble.failures
            liveOpen.trouble(trouble.reason)
            const data = { deviceId, ...trouble }
            emitHost({ type: 'log', scope: 'transport', msg: 'live picture failed, trying again', data })
          }}
          onServed={(picture) => {
            const { served, reduced } = picture
            tellNotes({ quality: qualityNoteOf(reduced) })
            timeline.served(picture, target)
            const connectedMs = mediaSessionRef.current?.opening.connectedMs ?? null
            if (connectedMs !== null) liveOpen.connected(mediaSinceRef.current + connectedMs)
            if (served !== 'high' && served !== 'mid' && served !== 'low') return
            liveOpen.servedProfile(served)
            if (timeline.isClip()) return
            liveProfileRef.current = served
            setServedProfile(served)
          }}
          onSoundNote={(sound) => tellNotes({ sound })}
          onSoundThere={recordingSound.knows}
          onSoundLine={(data) => emitHost({ type: 'log', scope: 'sound', msg: 'sound after unmute', data: { tags: { deviceId }, ...data } })}
          onClimb={(report) =>
            emitHost({ type: 'log', scope: 'transport', msg: 'automatic quality', data: { deviceId, ...report } })
          }
          onSample={(sample) => emitHost({ type: 'log', scope: 'stream-debug', msg: 'sample', data: sample })}
        />
      )}

      {/* Everything over the picture. Hidden, not unmounted, while the client
          shows the picture only (zoomed in): it comes back with its values. */}
      <div data-testid="over-picture" style={{ display: 'contents', visibility: pictureOnly ? 'hidden' : 'visible' }}>
        {/* The picture layers (boxes, motion regions, parked objects, discarded
            ghosts): the SAME component a wall tile mounts. The client names
            which are on (`layers`); the page reads the hub, live or stored. */}
        <TileBoxLayers
          system={system}
          deviceId={deviceId}
          overlay={overlayConfig}
          playback={overlayPlayback.frame}
          livePaused={livePaused || host.isStill}
          aspect={host.aspect ?? videoAspect}
          labels={overlayWords}
        />

        {/* The indicators: the SAME component a wall tile mounts, over the whole
            picture frame, laid out by the shared stacking. The client's native
            chrome is reserved per anchor (`setReservedSlots`). */}
        <div
          ref={overlayFrameRef}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            ...scaleVarStyle(overlayScale(box.w, overlayConfig?.size ?? DEFAULT_OVERLAY_SIZE)),
          }}
        >
          <TileOverlayStacks
            system={system}
            deviceId={deviceId}
            overlay={overlayConfig}
            reserved={reservedSlots}
            playback={overlayPlayback.frame}
            controlsVisible={controlsVisible}
            insets={insets}
            livePaused={livePaused}
            scale={overlayScale(box.w, overlayConfig?.size ?? DEFAULT_OVERLAY_SIZE)}
            onPressAudioMeter={() => emitHost({ type: 'overlayPress', id: 'audioMeter' })}
            deviceInfo={deviceInfo}
            containerRef={surfaceRef}
          />
        </div>

        <TileHighlightBorder type={highlightType} highlight={highlight} />
      </div>
    </div>
  )
}

// ── Page entry ───────────────────────────────────────────────────────────────

/** The surface of a page without a camera: what the player's own is before its first frame. */
function WaitingSurface() {
  return (
    <div
      data-testid="player-waiting"
      style={{ position: 'fixed', inset: 0, background: THEME.dark.mediaBlack }}
    />
  )
}

export function EmbedPlayerPage() {
  // Config IN: native resolves synchronously from the injected global; web does
  // the `embed-ready`→`embed-config` handshake (null while in flight).
  const configResult = useEmbedConfig(
    'player',
    () => window.__DOMINEVO_EMBED__,
    parsePlayerPageConfig,
  )
  const { spoken, attachment, swap, authToken, media } = usePageCamera(configResult)

  if (!spoken) {
    // Web handshake in flight — render nothing (the host shows its own loader).
    // Native is non-null on first render (sync global), so this never shows there.
    if (configResult === null) return null
    if (!configResult.ok) {
      return <EmbedError message={configResult.error} />
    }
  }
  if (attachment === null) return <WaitingSurface />

  // Effective per-camera view: the attachment's config until a swap arrives, then the
  // swap's values (falling back to that config where the swap is silent).
  const { config, system, queryClient } = attachment
  const effectiveDeviceId = swap?.deviceId ?? config.deviceId
  const effectiveTarget = swap?.target ?? config.target
  const effectiveMuted = swap?.muted ?? config.muted
  const effectiveStats = swap?.stats ?? config.stats ?? false
  const effectiveSnapshot = swap !== null ? swap.snapshot : config.snapshot
  const liveToken = authToken ?? config.token

  return (
    <SystemProvider system={system}>
      <QueryClientProvider client={queryClient}>
        <trpc.Provider client={system.trpcClient} queryClient={queryClient}>
          <PaletteBridge system={system} />
          <EmbedPlayer
            // The swap contract: a deviceId change REMOUNTS the player (fresh
            // video element — no stale frame) while everything above this line
            // (system/WS, query client) is reused.
            key={`${attachment.key}:${effectiveDeviceId}`}
            attachment={attachment}
            probeAuthToken={liveToken}
            media={(swap?.media ?? config.media === true) ? media : null}
            isHostPicture={config.picture === HOST_PICTURE && nativeHost() !== null}
            hasHostSound={config.pictureSound === HOST_PICTURE}
            isUnasked={swap === null && config.unasked === true}
            deviceId={effectiveDeviceId}
            initialTarget={effectiveTarget}
            initialMuted={effectiveMuted}
            initialStats={effectiveStats}
            initialHighlight={config.highlight}
            initialOverlay={config.overlay}
            initialSnapshot={effectiveSnapshot}
            // The instant comes from the BOOT CONFIG before any swap, and from
            // the SWAP COMMAND after one — never from the boot config once a
            // swap has happened.
            //
            // That last clause is the invariant this line has always carried:
            // the boot `initialSeekMs` was chosen for the camera the page was
            // OPENED for, and applying it to a different camera would seek B to
            // an instant meant for A. A swap used to open LIVE unconditionally
            // to guarantee that, and the guarantee survives unchanged — what
            // changed (2026-09-12, D483) is that the host may now pass an
            // instant WITH the swap, because the operator's gesture means
            // "camera B at the moment I am looking at". A leaked instant is
            // still the defect; an argued one is the feature. `swap.atMs` is
            // absent for a swap that means "just show me this camera", and then
            // the new camera opens live exactly as before.
            initialSeekMs={swap === null ? config.initialSeekMs : swap.atMs}
            // The clip, too, belongs to the camera the page was opened for.
            initialClipId={swap === null ? config.initialClipId : undefined}
            initialClipProvider={swap === null ? config.initialClipProvider : undefined}
            initialClipProfile={swap === null ? config.initialClipProfile : undefined}
          />
        </trpc.Provider>
      </QueryClientProvider>
    </SystemProvider>
  )
}
