import type { System } from '@dominevo/sdk'
import {
  CameraStreamPlayer,
  type PlayerConnectionState,
  useDeviceWebrtc,
  type WebrtcTarget,
} from '@dominevo/ui-library'
import { type ReactElement, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GridHighlightConfig, GridQuality, TileOverlayConfig } from '../embed/embed-grid-config'
import { TileOverlayStacks } from './TileOverlayStacks'
import { useStallWatchdog } from '../embed/use-stall-watchdog'
import { emitDeviceLog } from '../embed/device-log'
import { postLiveTiming } from '../embed/host-bridge'
import {
  reporterFor,
  timedBridge,
  watchFirstFrame,
  watchPeer,
  type LiveTimingReporter,
} from '../embed/live-timing'
import { tileReconnectLog } from '../embed/tile-reconnect-log'
import { drawsRemoveControl, resolveTileControls, type TileAction } from '../embed/tile-controls'
import { fitInside, VIDEO_ASPECT } from '../embed/cell-fit'
import { DEFAULT_OVERLAY_SIZE, overlayScale, scaleVarStyle } from '../embed/overlay-size'
import type { CellSpan } from '../embed/grid-layout'
import { SpanEditChrome } from './SpanEditChrome'
import { DEFAULT_TILE_LABELS, type TileLabels } from '../embed/tile-labels'
import { useTileHighlight } from '../embed/use-tile-highlight'
import { THEME } from '../../../src/theme/tokens'
import { TileBoxLayers } from './TileBoxLayers'
import { TileHighlightBorder } from './TileHighlightBorder'
import { withTileName, withoutTileName, withoutViewers } from '../embed/tile-name'
import { useVideoAspect } from '../embed/use-video-aspect'
import { ZoomPan } from './ZoomPan'
import { posterUrlFromLinkRows, type SnapshotLinkRow } from './grid-tile-poster'
import { createTileOfferBridge } from './grid-tile-offer'
import { useAutoReceiverDiagnostics } from '../embed/use-auto-receiver-diagnostics'
import { nextEnlarged, wallTileStream, withLowFallback } from '../embed/wall-tile-target'
import { createTilePlayback, type WallPlayback } from '../playback/grid-tile-playback'
import { MediaTile, type TakenOver, type TileTransport } from '../live-media/MediaTile'
import { TileNote } from '../live-media/TileNote'
import type { MediaTalkPlane } from '../live-media/use-page-talk'
import type { WallMedia } from '../live-media/use-wall-media'

/** How long the in-tile control overlay stays up after a tap (ms). */
const OVERLAY_HIDE_MS = 3500

/** Between the press on a tile's play button and the host's word that it plays. */
const PLAY_PRESS_MS = 5_000

/** The target handed to the offer bridge while the tile has not decided (never dialled). */
const ADAPTIVE_PLACEHOLDER: WebrtcTarget = { kind: 'adaptive' }

interface GridTilePlayerProps {
  readonly system: System
  readonly deviceId: number
  /** The hub's name for the camera, when the page has read one. Never a composed fallback. */
  readonly name: string | undefined
  readonly quality: GridQuality
  readonly muted: boolean
  readonly paused: boolean
  readonly showName: boolean
  /** `watch`: only the video and the speaker — no name row, no PTZ, no linked-devices button. */
  readonly chrome?: 'watch'
  /** Inside the iOS notification content extension (`isNotificationExtensionHost`): no pause/play disc, the speaker
   *  stays visible, and audio turns on by itself once the tile plays. Absent ⇒ the tile every other host draws. */
  readonly notificationHost?: boolean
  /** This tile currently owns the (exclusive) audio. */
  readonly audioActive: boolean
  /** This tile currently owns the (exclusive) mic — wired in F3 (intercom). */
  readonly micActive: boolean
  /** The session's scope allows talk-back; false (a view-only share token) draws no mic disc. */
  readonly talkAllowed?: boolean
  readonly onTogglePause: (deviceId: number) => void
  readonly onToggleAudio: (deviceId: number) => void
  readonly onToggleMic: (deviceId: number) => void
  /** The in-tile "open" button → host navigates to camera detail. */
  readonly onOpen: (deviceId: number) => void
  /** Camera supports PTZ (host-supplied) → show the in-tile PTZ button. */
  readonly ptzSupported?: boolean
  /** The in-tile PTZ button → host opens the native PTZ controls. */
  readonly onPtz?: (deviceId: number) => void
  /** Measured cell size (CSS px) — decides whether the secondary actions fit
   *  as their own buttons or collapse behind one "more" (see tile-controls). */
  readonly cellW?: number
  readonly cellH?: number
  /** The aspect the cell was cut for, when it is not 16:9 (a justified wall
   *  sizes each cell to its own camera). Defaults to 16:9. */
  readonly pictureAspect?: number
  /** Reports this camera's real stream aspect, so the wall can size its cell. */
  readonly onAspect?: (deviceId: number, aspect: number) => void
  /** A secondary in-tile button (linked devices / view options) or the
   *  compact "more" button → the HOST mounts the matching panel. The tile
   *  hosts none of them: they are the app's components, not the page's. */
  readonly onCellPanel?: (deviceId: number, panel: TileAction | 'actions') => void
  /** Per-grid highlight config (enabled + triggers). */
  readonly highlight?: GridHighlightConfig
  /** Live detection bounding-box overlay (grid-wide session toggle). */
  readonly showBoxes?: boolean
  /** The grid's motion layer: motion regions on this tile (grid-wide setting). */
  readonly showMotion?: boolean
  /** THIS camera's own indicators, as its per-cell view-options menu set them
   *  (`GridConfig.overlays[deviceId]`). Absent ⇒ this camera placed none, and
   *  none of the subscriptions behind them are opened. */
  readonly overlay?: TileOverlayConfig
  /** Host-driven fast reconnect nonce — bump to reconnect keeping the last frame. */
  readonly reconnectSignal?: number
  /** A stall was detected and a session rebuild was triggered for this device.
   *  Reported so the symptom is visible to the host instead of silent. */
  readonly onStall?: (deviceId: number) => void
  /** Last-known snapshot data URL — cold-start poster only (before first frame). */
  readonly posterUrl?: string
  /** This wall is the operator's VIEW: the cell carries a remove control and
   *  the host answers it. Absent ⇒ a saved grid, unchanged. */
  readonly editable?: boolean
  /** The operator is sizing the wall in place: the cell wears the span editor
   *  (outline, size chip, cycle button, corner handle) and nothing else. */
  readonly spanEdit?: boolean
  /** This camera's current size in TRACKS. Absent ⇒ 1×1, today's cell. */
  readonly span?: CellSpan
  /** The remove control → the host drops this camera from the wall's set. */
  readonly onRemove?: (deviceId: number) => void
  /** The span editor → the host records a new span and pushes it back. The
   *  page keeps no optimistic copy: the wall it draws is always the host's. */
  readonly onResize?: (deviceId: number, cw: number, ch: number) => void
  /** The page's words, injected by the host in the config it already sends.
   *  Absent ⇒ the English that ships — an older host, or an external iframe
   *  that sends no strings, draws exactly the wall it drew before. */
  readonly labels?: TileLabels
  /** The grid's kind dictionary (what a detection's class is called). */
  readonly kindLabels?: Readonly<Record<string, string>>
  /** The config's bearer, for `/adaptive-probe` only (D635): a `file://`
   *  page has no session cookie. Never logged. */
  readonly probeAuthToken?: string
  /** The wall's playback registry: the tile registers the verbs the host's timeline sends. */
  readonly playback?: WallPlayback
  /** The hub's media connection, where the host offered it. `null`: the WebRTC player, and nothing else of it. */
  readonly wallMedia?: WallMedia | null
  readonly talk?: MediaTalkPlane | null
  /** Why talking through this camera came to nothing just now, in the viewer's language. */
  readonly talkNote?: string | null
}

export function GridTilePlayer({
  system,
  deviceId,
  name,
  quality,
  muted,
  paused,
  showName,
  chrome,
  notificationHost = false,
  audioActive,
  micActive,
  talkAllowed = true,
  onTogglePause,
  onToggleAudio,
  onToggleMic,
  onOpen,
  ptzSupported,
  onPtz,
  cellW,
  cellH,
  pictureAspect,
  onAspect,
  onCellPanel,
  highlight,
  showBoxes,
  showMotion,
  overlay,
  reconnectSignal,
  onStall,
  posterUrl,
  labels = DEFAULT_TILE_LABELS,
  kindLabels,
  editable,
  spanEdit,
  span,
  onRemove,
  onResize,
  probeAuthToken,
  playback,
  wallMedia = null,
  talk = null,
  talkNote = null,
}: GridTilePlayerProps) {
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

  const highlightType = useTileHighlight(system, deviceId, highlight)

  // Notification extension only: the steps of this open (offer, answer, ICE, first picture) go to its timeline
  // (planning#1314). Observes, decides nothing; every other host gets null and the bridge untouched.
  const timing = useMemo<LiveTimingReporter | null>(
    () => reporterFor(notificationHost, { deviceId, now: Date.now, post: postLiveTiming }),
    [notificationHost, deviceId],
  )
  const onTimedVideo = useCallback(
    (el: HTMLVideoElement | null): void => {
      setVideoEl(el)
      if (el !== null && timing !== null) watchFirstFrame(el, timing)
    },
    [timing],
  )

  /**
   * Stall watchdog — a FROZEN tile, which is not an errored one.
   *
   * The player reports `playing` and the peer connection stays up while the
   * last decoded frame never changes, so every existing recovery path (all of
   * which key off an error) sleeps through it. The operator's only remedy was
   * closing and reopening the grid.
   *
   * Recovery reuses the reconnect nonce the HOST already drives — the exact
   * path `__dominevoGrid.reconnect()` takes — so a rebuild here goes through
   * the same code as a manual one, including `CameraStreamPlayer`'s explicit
   * `video.play()` (Chrome will not start a MediaStream without it).
   */
  const tileRef = useRef<HTMLDivElement | null>(null)
  const [selfReconnect, setSelfReconnect] = useState(0)
  const [playerState, setPlayerState] = useState<PlayerConnectionState>('idle')
  const watchdog = useStallWatchdog({
    containerRef: tileRef,
    playing: playerState === 'playing' && !paused,
    onRecover: (stall) => {
      const line = tileReconnectLog({ reason: 'stall', ...stall })
      emitDeviceLog(line.scope, line.msg, deviceId, line.data)
      setSelfReconnect((n) => n + 1)
      onStall?.(deviceId)
    },
  })

  // The player rebuilds ITS OWN connection (ICE failed / closed) without the
  // tile knowing why. Its state going down while it was streaming is the only
  // signal that reaches this layer; log it so a reconnect is never invisible
  // and Loki can tell it from a watchdog `stall`.
  const wasPlayingRef = useRef(false)
  useEffect(() => {
    if (playerState === 'playing') {
      wasPlayingRef.current = true
      return
    }
    if (playerState === 'error') timing?.failure('player', { state: playerState })
    if (wasPlayingRef.current && (playerState === 'disconnected' || playerState === 'error')) {
      wasPlayingRef.current = false
      const line = tileReconnectLog({ reason: 'player', playerState })
      emitDeviceLog(line.scope, line.msg, deviceId, line.data)
    }
  }, [playerState, deviceId, timing])

  // Notification extension: the viewer's tap on the live tile is the gesture, so audio starts with the picture. The
  // decision is taken ONCE, at the first `playing`, whatever the audio state then is: a mute the viewer makes later,
  // or a reconnect, never turns it back on. Acts through the speaker's own path (`onToggleAudio`).
  const autoAudioDecided = useRef(false)
  useEffect(() => {
    if (!notificationHost || autoAudioDecided.current || playerState !== 'playing') return
    autoAudioDecided.current = true
    if (!audioActive) onToggleAudio(deviceId)
  }, [notificationHost, playerState, audioActive, deviceId, onToggleAudio])

  // Cold-start poster: the injected last-known snapshot wins (host-provided,
  // survives restarts); otherwise mint a signed link so a tile opens on the
  // last frame instead of a black loader. Used ONLY before the first WebRTC
  // frame — the live stream + its retained frame take over after. Bytes travel
  // the HTTP link plane, not a base64 `getSnapshot` through hub-main.
  const [fetchedPoster, setFetchedPoster] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (posterUrl || paused) return // injected poster wins; don't fetch while paused
    let cancelled = false
    const width = cellW !== undefined && cellW > 0 ? Math.round(cellW) : undefined
    void system.trpcClient.snapshot.getSnapshotLinks
      .query({
        targets: [{ deviceId, ...(width !== undefined ? { width } : {}) }],
      })
      .then((rows: readonly SnapshotLinkRow[] | null) => {
        if (cancelled) return
        const uri = posterUrlFromLinkRows(system.serverUrl, rows ?? [])
        if (uri !== null) setFetchedPoster(uri)
      })
      .catch(() => {
        /* best-effort cold-start poster — fall back to the loader */
      })
    return () => {
      cancelled = true
    }
  }, [posterUrl, paused, system, deviceId, cellW])
  const effectivePoster = posterUrl ?? fetchedPoster

  // `auto` on a wall is the camera's LOW stream until the tile is enlarged
  // (planning#1260). The verdict is a boolean, so a resize tick that does not
  // cross it changes neither the target nor the key. A camera with no low
  // profile is refused by the hub (a profile target has no fallback): the tile
  // then asks adaptive, and stays there.
  // The verdict has memory (hysteresis) and stays undecided until the cell is
  // measured, so a big tile connects once at boot instead of low-then-adaptive.
  const enlargedRef = useRef<boolean | undefined>(undefined)
  const enlarged = nextEnlarged(enlargedRef.current, cellW, cellH, span)
  enlargedRef.current = enlarged
  // Keyed by camera: a reused tile never inherits another camera's refusal.
  const [lowMissingFor, setLowMissingFor] = useState<number | null>(null)
  const lowMissing = lowMissingFor === deviceId
  const stream = useMemo(
    () => wallTileStream(quality, enlarged, lowMissing),
    [quality, enlarged, lowMissing],
  )
  const webrtcTarget = stream?.target ?? ADAPTIVE_PLACEHOLDER
  const key = `grid:${deviceId}:${stream?.mode ?? 'pending'}`
  // Receiver diagnostics on an `auto` (adaptive) tile only; observes, decides nothing.
  const onPeerConnection = useAutoReceiverDiagnostics({
    deviceId,
    enabled: stream?.mode === 'auto-adaptive',
    connected: playerState === 'playing' && !paused,
    servedProfile: null,
  })
  const guardedOffer = useMemo<typeof handleOffer>(
    () => withLowFallback(handleOffer, quality === 'auto', () => setLowMissingFor(deviceId)),
    [handleOffer, quality, deviceId],
  )

  // The player hands its auto-derived client hints as the LAST argument; the
  // bridge forwards them. See `grid-tile-offer.ts` for what dropping them cost.
  const baseBridge = useMemo(
    () => createTileOfferBridge(guardedOffer, webrtcTarget),
    [guardedOffer, webrtcTarget],
  )
  const streamMode = stream?.mode ?? 'pending'
  const offerBridge = useMemo(
    () => timedBridge(baseBridge, timing, Date.now, () => ({ target: streamMode })),
    [baseBridge, timing, streamMode],
  )
  const diagnosticsPeer = onPeerConnection
  const onTimedPeer = useCallback(
    (pc: RTCPeerConnection): void => {
      diagnosticsPeer(pc)
      if (timing !== null) watchPeer(pc, timing)
    },
    [diagnosticsPeer, timing],
  )

  // ── Control overlay (tap to reveal, auto-hide) ────────────────────────────
  const [controlsOn, setControlsOn] = useState(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const armHide = (): void => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setControlsOn(false), OVERLAY_HIDE_MS)
  }
  const reveal = (): void => {
    setControlsOn(true)
    armHide()
  }
  // A clean single tap on the tile (from ZoomPan) toggles the overlay; tapping a
  // button reveals + keeps it up (the button handler calls keepAlive first).
  const onBackgroundTap = (): void => {
    setControlsOn((v) => {
      const next = !v
      if (next) armHide()
      return next
    })
  }
  // Does this cell have room for the secondary buttons, or do they collapse
  // behind one "more"? Pure + unit-tested (mirrors the native wall's copy).
  const secondary = resolveTileControls(cellW ?? 0, cellH ?? 0)

  const keepAlive = (e: { stopPropagation: () => void }): void => {
    e.stopPropagation()
    reveal()
  }

  // ── The picture inside a cell that may not be the picture's shape ──────────
  //
  // A 1×1 cell IS 16:9 and this resolves to the whole cell, byte for byte. A
  // spanned one is not, and the operator settled what happens then: bands, no
  // crop (see `cell-fit`). Only the things anchored to the VIDEO move with it —
  // the detection boxes and the motion regions are in frame coordinates, and
  // leaving them on the cell would put every rectangle beside its object. The
  // name, the highlight border and the controls stay on the cell, which is the
  // camera's territory whatever shape it has.
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  // Recorded playback for THIS tile: one session on this tile's control channel.
  const videoElRef = useRef<HTMLVideoElement | null>(null)
  videoElRef.current = videoEl
  const mediaTransportRef = useRef<TileTransport | null>(null)
  const [isSoundBlocked, setSoundBlocked] = useState(false)
  // On, and held back by the browser until somebody touches the page: shown off, so that a press asks again.
  const speakerOn = audioActive && !isSoundBlocked
  const playPressedAtRef = useRef(-PLAY_PRESS_MS)
  const tilePlayback = useMemo(
    () =>
      createTilePlayback({
        deviceId,
        waiting: () => mediaTransportRef.current,
        video: () => videoElRef.current,
        onGap: () => {
          /* the tile is live and the channel is not open yet: nothing to say to the viewer */
        },
      }),
    [deviceId],
  )
  useEffect(() => {
    const off = playback?.register(deviceId, tilePlayback.controller)
    return () => {
      off?.()
      tilePlayback.dispose()
    }
  }, [playback, deviceId, tilePlayback])
  const videoAspect = useVideoAspect(videoEl)
  const measured = cellW !== undefined && cellH !== undefined && cellW > 0 && cellH > 0
  useEffect(() => {
    onAspect?.(deviceId, videoAspect)
  }, [onAspect, deviceId, videoAspect])
  const picture = fitInside(cellW ?? 0, cellH ?? 0, pictureAspect ?? VIDEO_ASPECT)
  // The tile's indicators are the single view's: the grid's `showName` only
  // decides whether the shared name row is always there or follows the controls.
  const watching = chrome === 'watch'
  const stackOverlay = useMemo(
    () => (watching ? withoutViewers(withoutTileName(overlay)) : withTileName(overlay, { showName, name })),
    [overlay, showName, name, watching],
  )
  const stackScale = overlayScale(measured ? picture.width : (cellW ?? 0), overlay?.size ?? DEFAULT_OVERLAY_SIZE)
  const pictureStyle = measured
    ? {
        position: 'absolute' as const,
        left: picture.left,
        top: picture.top,
        width: picture.width,
        height: picture.height,
      }
    : { position: 'absolute' as const, inset: 0 }

  // The editor moves the span one TRACK at a time, and a track is this cell's
  // own size divided by the span it already has — so the step stays right
  // without the page ever being told the wall's geometry.
  const spanCw = Math.max(1, Math.round(span?.cw ?? 1))
  const spanCh = Math.max(1, Math.round(span?.ch ?? 1))
  const trackW = measured && cellW !== undefined ? cellW / spanCw : 0
  const trackH = measured && cellH !== undefined ? cellH / spanCh : 0
  const canEdit = drawsRemoveControl(editable === true, cellW ?? 0, cellH ?? 0)
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    },
    [],
  )

  /** The tile's player of always. `taken`: it takes over from the media connection. */
  const webrtcPlayer = (taken: TakenOver | null): ReactElement => (
    <CameraStreamPlayer
      key={key}
      applyDownlinkProbe={applyDownlinkProbe}
      onPeerConnection={taken?.onPeerConnection ?? onTimedPeer}
      serverUrl={system.serverUrl}
      streamKey={key}
      autoPlay
      muted={muted}
      showControls={false}
      className="w-full h-full"
      handleOffer={offerBridge.handleOffer}
      reoffer={offerBridge.reoffer}
      getSessionState={getSessionState}
      getSessionDebug={getSessionDebug}
      getIceServers={getIceServers}
      addIceCandidate={addIceCandidate}
      getIceCandidates={getIceCandidates}
      closeSession={closeSession}
      onVideoElement={taken?.onVideoElement ?? onTimedVideo}
      onControlChannel={taken?.onControlChannel ?? tilePlayback.bindChannel}
      // The host's nonce and the watchdog's are summed: either can
      // rebuild the session, and neither can cancel the other out.
      reconnectSignal={(reconnectSignal ?? 0) + selfReconnect}
      onStateChange={setPlayerState}
      posterUrl={taken === null ? effectivePoster : taken.posterUrl}
      // D635: the downlink probe needs a session credential.
      probeAuthToken={probeAuthToken}
      // Feed the broker's adaptive ladder the client's live conditions
      // (only for 'auto' — a pinned tier ignores the ladder).
      onClientNetworkSample={
        stream?.mode === 'auto-adaptive'
          ? (sample) => {
              void system.trpcClient.networkQuality.reportClientStats
                .mutate({ deviceId, ...sample })
                .catch(() => {
                  /* best-effort telemetry */
                })
            }
          : undefined
      }
      {...(taken === null ? {} : { onServedProfile: taken.onServedProfile })}
    />
  )

  return (
    <div
      ref={tileRef}
      data-stall-recovering={watchdog.recovering ? 'true' : undefined}
      style={{ position: 'relative', width: '100%', height: '100%', background: THEME.dark.mediaBlack }}
    >
      <div style={pictureStyle}>
      <ZoomPan onTap={onBackgroundTap}>
        {stream === null ? null : paused ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: THEME.dark.onMedia,
            }}
          >
            <PlayIcon size={28} />
            {talkNote === null ? null : <TileNote text={talkNote} />}
          </div>
        ) : wallMedia === null || talk === null ? (
          webrtcPlayer(null)
        ) : (
          <MediaTile
            key={deviceId}
            wall={wallMedia}
            hubUrl={system.serverUrl}
            token={probeAuthToken ?? ''}
            deviceId={deviceId}
            target={stream.target}
            isMuted={muted}
            talk={talk}
            isTalking={micActive}
            talkNote={talkNote}
            onSoundBlocked={setSoundBlocked}
            posterUrl={effectivePoster}
            reconnectSignal={(reconnectSignal ?? 0) + selfReconnect}
            isAsked={() => performance.now() - playPressedAtRef.current < PLAY_PRESS_MS}
            onVideoElement={setVideoEl}
            onPeerConnection={onTimedPeer}
            onControlChannel={tilePlayback.bindChannel}
            // The watchdog and its log are for the WebRTC player: the other one mends itself.
            onMedia={() => setPlayerState('idle')}
            transportRef={mediaTransportRef}
            run={tilePlayback.run}
            renderWebrtc={webrtcPlayer}
          />
        )}
        {/* The picture layers ride the zoomable surface, so a pinch or a pan
            moves the boxes with the video they describe. */}
        <TileBoxLayers
          system={system}
          deviceId={deviceId}
          overlay={overlay}
          wall={{ showBoxes, showMotion }}
          livePaused={paused}
          aspect={videoAspect}
          labels={labels}
          kindLabels={kindLabels}
        />
      </ZoomPan>
      </div>
      {/* The anchored indicators live in a frame laid over the PICTURE (not the
          cell: a spanned cell is banded) that publishes the device's overlay
          size as `--ov`, the multiplier every indicator's dimensions use. */}
      <div
        style={{
          ...pictureStyle,
          pointerEvents: 'none',
          ...scaleVarStyle(stackScale),
        }}
      >
        <TileOverlayStacks
          system={system}
          deviceId={deviceId}
          overlay={stackOverlay}
          labels={labels}
          controlsVisible={controlsOn}
          livePaused={paused}
          scale={stackScale}
          containerRef={tileRef}
        />
      </div>

      <TileHighlightBorder type={highlightType} highlight={highlight} />

      {/* Control overlay — wrapper never captures pointers so taps on empty
          space fall through to ZoomPan (toggle); only the buttons are hit
          targets, and only while the overlay is shown. */}
      <div
        className="cs-fade"
        data-on={controlsOn}
        style={{
          position: 'absolute',
          inset: 0,
          // The notification extension keeps the speaker up; every other control still follows `controlsOn`.
          opacity: controlsOn || notificationHost ? 1 : 0,
          pointerEvents: 'none',
        }}
      >
        {/* Center pause/play — the inset:0 wrapper must NOT capture pointers
            (it'd block ZoomPan / tap-to-hide); only the button does. */}
        {notificationHost ? null : (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <OverlayButton
              label={paused ? labels.play : labels.pause}
              big
              enabled={controlsOn}
              onClick={(e) => {
                keepAlive(e)
                if (paused) playPressedAtRef.current = performance.now()
                onTogglePause(deviceId)
              }}
            >
              {paused ? <PlayIcon size={22} /> : <PauseIcon size={22} />}
            </OverlayButton>
          </div>
        )}

        {/* Bottom-left: audio + mic */}
        <div
          style={{
            position: 'absolute',
            left: 8,
            bottom: 8,
            display: 'flex',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          <OverlayButton
            label={speakerOn ? labels.mute : labels.listen}
            active={speakerOn}
            enabled={controlsOn || notificationHost}
            onClick={(e) => {
              keepAlive(e)
              // In the touch itself. The host's answer to the line below comes after it.
              mediaTransportRef.current?.setMuted(speakerOn)
              if (speakerOn === audioActive) onToggleAudio(deviceId)
            }}
          >
            {speakerOn ? <SpeakerOnIcon size={18} /> : <SpeakerOffIcon size={18} />}
          </OverlayButton>
          {talkAllowed ? (
            <OverlayButton
              label={micActive ? labels.stopTalk : labels.talk}
              active={micActive}
              enabled={controlsOn || notificationHost}
              onClick={(e) => {
                keepAlive(e)
                onToggleMic(deviceId)
              }}
            >
              <MicIcon size={18} muted={!micActive} />
            </OverlayButton>
          ) : null}
          {/* PTZ collapses with the other secondary actions on a compact cell —
              it is offered by the host's list instead (and it is the first
              disc that stops fitting). Without a host that can show that list
              (`onCellPanel`) it stays put: a button that vanishes with no way
              back is worse than a cramped row. */}
          {!watching && ptzSupported && onPtz && (!onCellPanel || !secondary.overflow) ? (
            <OverlayButton
              label={labels.ptz}
              enabled={controlsOn || notificationHost}
              onClick={(e) => {
                keepAlive(e)
                onPtz(deviceId)
              }}
            >
              <PtzIcon size={18} />
            </OverlayButton>
          ) : null}
          {/* Secondary actions — the camera's LINKED DEVICES panel, hosted
              by the app (the same component the single-camera view uses). On a cell too small to carry two more
              discs they collapse behind one "more" that opens the same panels
              as a list. */}
          {onCellPanel && !watching
            ? secondary.inline.map((action) => (
                <OverlayButton
                  key={action}
                  label={labels.linkedDevices}
                  enabled={controlsOn || notificationHost}
                  onClick={(e) => {
                    keepAlive(e)
                    onCellPanel(deviceId, action)
                  }}
                >
                  <DevicesIcon size={18} />
                </OverlayButton>
              ))
            : null}
          {onCellPanel && !watching && secondary.overflow ? (
            <OverlayButton
              label={labels.moreActions}
              enabled={controlsOn || notificationHost}
              onClick={(e) => {
                keepAlive(e)
                onCellPanel(deviceId, 'actions')
              }}
            >
              <MoreIcon size={18} />
            </OverlayButton>
          ) : null}
        </div>

        {/* Bottom-right: open */}
        <div
          style={{
            position: 'absolute',
            right: 8,
            bottom: 8,
            pointerEvents: 'none',
            opacity: controlsOn ? 1 : 0,
          }}
        >
          <OverlayButton
            label={labels.open}
            enabled={controlsOn}
            onClick={(e) => {
              keepAlive(e)
              onOpen(deviceId)
            }}
          >
            <OpenIcon size={18} />
          </OverlayButton>
        </div>

        {/* Top-right: take THIS camera off the wall.
            The only per-cell verb that removes anything: `open` promotes a
            camera and the host's own close button empties the whole view, so
            without this there is no way to say "this one no, the others yes".
            It posts an intent — the wall's membership is the host's, and a page
            that edited its own set would disagree with the next `setDevices`. */}
        {canEdit && onRemove ? (
          <div style={{ position: 'absolute', right: 8, top: 8, pointerEvents: 'none' }}>
            <OverlayButton
              label={labels.removeFromView}
              enabled={controlsOn}
              onClick={(e) => {
                keepAlive(e)
                onRemove(deviceId)
              }}
            >
              <CloseIcon size={18} />
            </OverlayButton>
          </div>
        ) : null}
      </div>

      {spanEdit === true && onResize ? (
        <SpanEditChrome
          span={{ cw: spanCw, ch: spanCh }}
          trackW={trackW}
          trackH={trackH}
          cycleLabel={labels.cycleSize}
          resizeLabel={labels.resizeTile}
          onResize={(cw, ch) => onResize(deviceId, cw, ch)}
        />
      ) : null}
    </div>
  )
}

// ── Overlay button + icons ────────────────────────────────────────────────────

function OverlayButton({
  children,
  label,
  onClick,
  big = false,
  active = false,
  enabled = true,
}: {
  children: ReactNode
  label: string
  onClick: (e: { stopPropagation: () => void }) => void
  big?: boolean
  active?: boolean
  enabled?: boolean
}) {
  const d = big ? 52 : 40
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="cs-glass cs-glass-btn"
      data-active={active}
      style={{
        width: d,
        height: d,
        borderRadius: d / 2,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        padding: 0,
        WebkitTapHighlightColor: 'transparent',
        pointerEvents: enabled ? 'auto' : 'none',
      }}
    >
      {children}
    </button>
  )
}

interface IconProps {
  size: number
}
const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

function PlayIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" />
    </svg>
  )
}
function PauseIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <rect x="6" y="4" width="4" height="16" fill="currentColor" />
      <rect x="14" y="4" width="4" height="16" fill="currentColor" />
    </svg>
  )
}
function SpeakerOnIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07" />
    </svg>
  )
}
function SpeakerOffIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="23" y1="9" x2="17" y2="15" />
      <line x1="17" y1="9" x2="23" y2="15" />
    </svg>
  )
}
function MicIcon({ size, muted }: IconProps & { muted: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v4" />
      {muted && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  )
}
function OpenIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M15 3h6v6M21 3l-9 9M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
    </svg>
  )
}
/** A bulb — the camera's LINKED devices (siren, floodlight, switches …). */
function DevicesIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5A5.5 5.5 0 1 0 7.5 11.5c.8.8 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 22h4" />
    </svg>
  )
}
/** Sliders — the per-camera view-options menu. */
function SlidersIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M3 6h18M3 12h18M3 18h18" />
      <circle cx="8" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="10" cy="18" r="2" />
    </svg>
  )
}
/** Ellipsis — the compact cell's single "more actions" button. */
function MoreIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <circle cx="5" cy="12" r="2" fill="currentColor" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <circle cx="19" cy="12" r="2" fill="currentColor" />
    </svg>
  )
}
/** A cross — take this camera off the wall (not "close the view"). */
function CloseIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  )
}
/** Four-way move (PTZ) — a directional pad glyph. */
function PtzIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...stroke}>
      <path d="M12 2v20M2 12h20" />
      <path d="M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3" />
    </svg>
  )
}
