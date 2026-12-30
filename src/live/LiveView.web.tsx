/**
 * LiveView (web) — single-camera live via the stream-broker embed in an
 * `<iframe>`. Mirrors `LiveViewWebView.tsx` (iOS) but over the web postMessage
 * bridge instead of RN injectedJavaScript. Registers a per-device `EmbedChannel`
 * so the talk button (`use-intercom.web`) can post `setMic` / read `micState`.
 */
import { useConnection } from '../connection/ConnectionProvider.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { View, Text, ActivityIndicator, Pressable, StyleSheet } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import { RotateCw } from '../lib/icons.js'
import { useServer } from '../app/ServerProvider.js'
import { useTheme } from '../theme/theme-provider.js'
import { StreamPoster } from '../components/camera/StreamPoster.js'
import { SPACING, RADIUS, BACKDROP_ALPHA, withAlpha } from '../theme/tokens.js'
import {
  DEFAULT_TARGET,
  type LiveViewHandle,
  type LiveViewProps,
  type PlayerStatus,
} from './live-view-types.js'
import { useHostAutoRetry } from './use-host-auto-retry.js'
import { buildPlayerEmbedConfig, clipConfigOf } from './embed-player-config.js'
import { answerChannelRequest } from './answer-channel-request.js'
import { answerTicketRequest } from './answer-ticket-request.js'
import { AwaitProtocol } from './AwaitProtocol.js'
import { isAbout, useDeniedView, useOffersMedia, useOpeningPass, useViewTarget } from './use-view-opening.js'
import { LiveProtocolLink } from './LiveProtocolLink.js'
import { playerStatusOf } from './player-status.js'
import { coerceHubWord } from '../lib/hub-word.js'
import { coerceLiveNotes } from './live-notes.js'
import { coerceChannelRequest } from './page-channel.js'
import { coerceTicketRequest } from './page-ticket.js'
import { hapticAlert } from '../lib/haptics.js'
import { coercePlayerHostMessage, type PlayerCommand } from './embed-player-messages.js'
import { coerceRecordingHostMessage } from '../recording/recording-messages.js'
import { log } from '../lib/logger.js'
import { noteStepCommand, noteStepPlayerCommand } from '../lib/step-trace.js'
import { controlsReadyAnswer } from './mute-inject.js'
import { createEmbedChannel, registerEmbedChannel } from './embed-channel.js'
import { useEmbedIframe } from './use-embed-iframe.js'
import { coerceLiveOpenReport } from './live-open-report.js'
import { coerceTimelineGestureReport } from './timeline-gesture-report.js'
import { useLiveOpen } from './use-live-open.js'
import { useScreenWakeLock } from './use-screen-wake-lock.js'
import { playbackCommandToMessage } from '../lib/live-control-map.js'
import type { PipStartResult } from '../lib/pip-request.js'
import { LiveCaptureAssembler, parseLiveCapturePayload } from './live-capture-protocol.js'
import { createLiveCaptureWait, type LiveCaptureWait } from './live-capture-wait.js'
import { SnapshotBroker, parseSnapshotPayload } from './frame-snapshot-protocol.js'
// ONE mapper for both hosts — and the one place `ended` stops being an error.
import { mapRecState } from './rec-state.js'
import { EmbedLogRouter, streamStatsFromSample } from './embed-log-route.js'
import type { StreamDebugSample } from './stream-debug-sample.js'
import { knownHubFeatures, useHubWordStore } from '../store/hub-word-store.js'
import { useStreamDebugStore } from '../store/stream-debug-store.js'

export type { LiveViewHandle, LiveViewProps } from './live-view-types.js'

/** Cross-fade duration for the poster cover → live video handoff (mirrors iOS). */
const COVER_FADE_MS = 220

export const LiveView = forwardRef<LiveViewHandle, LiveViewProps>(function LiveView(props, ref) {
  /** Another protocol is another page: nothing of the old one, stream or microphone, stays in it. */
  const protocol = useOffersMedia() ? 'hub' : 'webrtc'
  return (
    <AwaitProtocol meanwhile={<StreamPoster deviceId={props.deviceId} enabled />}>
      <LiveViewFrame key={protocol} ref={ref} {...props} />
    </AwaitProtocol>
  )
})

const LiveViewFrame = forwardRef<LiveViewHandle, LiveViewProps>(function LiveViewFrame(
  {
    deviceId,
    target: wantedTarget = DEFAULT_TARGET,
    targetChoice,
    muted = true,
    isTile = false,
    videoStyle,
    showStats = false,
    highlight,
    overlayBridge,
    onOverlayPress,
    initialSeekMs,
    initialClip,
    power,
    onPlaybackState,
    onPlayerState,
    onPosition,
    onPresented,
    onServedProfile,
    onClipDuration,
    onClipAudio,
    onClipIncomplete,
    onLiveCaptureError,
    onLiveCaptureEnded,
    onClipAllows,
    onClipRate,
    timelineMeasure,
    onLiveNotes,
  },
  ref,
) {
  const { token } = useServer()
  const { colors } = useTheme()
  const { t } = useTranslation()
  // The hub's media connection (`page-ticket.ts`). Read when the page is loaded, like the rest of its configuration.
  const offersMedia = useOffersMedia()
  const openingPass = useOpeningPass(deviceId)
  const target = useViewTarget({ deviceId, target: wantedTarget, targetChoice, offersMedia })
  // A live picture on screen keeps the screen on: the muted iframe video does
  // not reliably inhibit auto-lock in a PWA, and native gets this from its
  // audio session for free. A tile asks for no lock.
  useScreenWakeLock(!isTile)
  // State AND its reason as one value — see `PlayerStatus`.
  const [status, setStatus] = useState<PlayerStatus>({ state: 'connecting' })
  const state = status.state
  const { isDenied, heard } = useDeniedView(deviceId)
  // Mirror every transition to the host so it can render the indicator — and
  // the FAILURE — where the operator is looking (the toolbar ring); same
  // contract as the iOS host. This prop used to be silently ignored here, which
  // left the screen's player state stuck at its 'connecting' seed on web.
  // The mirror moved BELOW `shownStatus` — the host bar must be told what the
  // operator is being shown, not the raw state, or it would draw a danger ring
  // for a failure the picture is deliberately still hiding.
  // Mirrors the iOS host (LiveViewWebView): once the embed has played once, a
  // reconnect keeps its last decoded frame inside the iframe — so the cover must
  // NOT blank it again. Web previously had no such guard and re-covered the
  // frame on every reconnect.
  const [hasPlayed, setHasPlayed] = useState(false)

  // The route the app actually resolved, never the saved profile URL (which can be a dead domain).
  const serverUrl = useLiveHubUrl()
  // The same connection `useLiveHubUrl` reads: the hub this surface loads from.
  const connection = useConnection()
  // One `live:open` line per opening, from the press to the first drawn picture.
  const liveOpen = useLiveOpen({
    deviceId,
    state,
    target,
    recorded: initialSeekMs !== undefined || initialClip !== undefined,
    power,
    getRoute: () => connection.controller.getRoute(),
  })

  const buildConfig = useCallback(
    () =>
      serverUrl
        ? buildPlayerEmbedConfig({
            serverUrl,
            token: token ?? '',
            deviceId,
            target,
            muted,
            stats: showStats,
            highlight,
            ...(overlayBridge?.overlay ? { overlay: overlayBridge.overlay } : {}),
            // Deep-link go-to-moment — handed over in the embed-ready→embed-config
            // handshake (page boot only); cleared by the host once settled so an
            // iframe reload never re-seeks to a stale instant.
            ...(initialSeekMs !== undefined ? { initialSeekMs } : {}),
            // The clip twin of the line above: the page opens on the file and never dials live.
            ...clipConfigOf(initialClip),
            ...(offersMedia ? { media: true, ...knownHubFeatures() } : {}),
            // Asked at each handshake, so it is also right for a page that was loaded again.
            ...(openingPass.isUsed() ? { unasked: true } : {}),
          })
        : {},
    [serverUrl, token, deviceId, target, muted, showStats, highlight, overlayBridge?.overlay, initialSeekMs, initialClip, offersMedia, openingPass],
  )

  const channelRef = useRef(createEmbedChannel())
  // Stable sender ref so the channel object is created ONCE per deviceId and
  // survives postCommand identity changes (serverUrl hydration / failover) —
  // otherwise use-intercom.web's subscription would bind to a discarded channel.
  const sendRef = useRef<(command: PlayerCommand) => void>(() => {})
  sendRef.current = (command: PlayerCommand) => postCommand(command)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const captureAssemblerRef = useRef(new LiveCaptureAssembler())
  const snapshotBrokerRef = useRef(new SnapshotBroker())
  const captureWaiterRef = useRef<LiveCaptureWait | null>(null)

  // The embed's 1 Hz stream-debug sample and its diagnostics — the SAME router
  // the native host uses (`embed-log-route.ts`). Without it the PWA's status
  // card said "No measurement yet" for ever and the stats read-out was empty:
  // the iframe posted every sample and this host dropped them all.
  const lastSampleRef = useRef<StreamDebugSample | null>(null)
  const logRouter = useMemo(
    () =>
      new EmbedLogRouter({
        reportSample: (sample) => {
          lastSampleRef.current = sample
          if (!isTile) useStreamDebugStore.getState().report(deviceId, sample)
        },
        info: (scope, msg, data) => log.info(scope, msg, data),
        debug: (scope, msg, data) => log.debug(scope, msg, data),
        nowMs: () => Date.now(),
      }),
    [deviceId, isTile],
  )
  // The numbers stop being true the moment this player goes away — a card
  // opened afterwards must say "no measurement yet", not a dead stream's rate.
  useEffect(() => {
    return () => {
      lastSampleRef.current = null
      if (!isTile) useStreamDebugStore.getState().clear(deviceId)
    }
  }, [deviceId, isTile])

  const onHostMessage = useCallback((data: unknown): void => {
    const ticketAsked = coerceTicketRequest(data)
    if (ticketAsked !== null) {
      void answerTicketRequest(ticketAsked, connection.controller.getSystem(), (value) =>
        sendRef.current({ kind: 'ticketAnswer', value }),
      )
      return
    }
    const channelAsked = coerceChannelRequest(data)
    if (channelAsked !== null) {
      void answerChannelRequest(channelAsked, connection.controller.getSystem(), (value) =>
        sendRef.current({ kind: 'channelAnswer', value }),
      )
      return
    }
    const word = coerceHubWord(data)
    if (word !== null) {
      useHubWordStore.getState().heard(word.features)
      return
    }
    const notes = coerceLiveNotes(data)
    if (notes !== null) {
      onLiveNotes?.(notes)
      return
    }
    const snap = parseSnapshotPayload(data)
    if (snap !== null) {
      snapshotBrokerRef.current.accept(snap)
      return
    }
    const cap = parseLiveCapturePayload(data)
    if (cap) {
      captureWaiterRef.current?.touch()
      const result = captureAssemblerRef.current.push(cap)
      if (result) {
        const waiter = captureWaiterRef.current
        captureWaiterRef.current = null
        if (result.kind === 'complete') {
          const clip = { mime: result.mime, base64: result.base64 }
          if (waiter) waiter.resolve(clip)
          else {
            log.info('live:capture', 'the embed ended the recording by itself', { deviceId, mime: clip.mime })
            onLiveCaptureEnded?.(clip)
          }
        } else if (waiter) {
          log.warn('live:capture', 'embed reported a capture error', { deviceId, reason: result.message })
          waiter.reject(new Error(result.message))
        } else {
          log.warn('live:capture', 'embed reported a capture error while recording', { deviceId, reason: result.message })
          onLiveCaptureError?.(result.message)
        }
      }
      return
    }
    const opened = coerceLiveOpenReport(data)
    if (opened !== null) {
      liveOpen.pageReported(opened)
      openingPass.pageReported(opened)
      timelineMeasure?.openReported(opened)
      return
    }
    const gesture = coerceTimelineGestureReport(data)
    if (gesture !== null) {
      timelineMeasure?.pageReported(gesture)
      return
    }
    const msg = coercePlayerHostMessage(data)
    if (msg) {
      if (msg.type === 'state') {
        if (!isAbout(msg, deviceId)) return
        openingPass.pageSaid(msg)
        // Tagged with the camera — the only grouping this line is ever read by.
        log.debug('live:state', msg.state, { deviceId, reason: msg.message })
        const next = playerStatusOf(msg, t)
        setStatus(next)
        heard(next)
        if (msg.state === 'playing') setHasPlayed(true)
      } else if (msg.type === 'micState') channelRef.current.setMicState(msg.state, msg.reason ?? null)
      else if (msg.type === 'highlightVibrate') hapticAlert(msg.intensity) // web: a no-op in the driver
      // highlightSound: the web build has no host; the page plays the tone itself
      return
    }
    // Recorded-playback embed→host messages (distinct types from the live
    // `{type:'state'}` above), mirroring the iOS `onMessage` path: playhead
    // position + recorded state drive the timeline + LIVE/recorded chip.
    if (typeof data !== 'object' || data === null) return
    const m = data as Record<string, unknown>
    if (m.type === 'position' && typeof m.positionMs === 'number') {
      onPosition?.(m.positionMs)
      return
    }
    if (m.type === 'presented' && typeof m.positionMs === 'number') {
      onPresented?.(m.positionMs)
      return
    }
    if (m.type === 'recState' && typeof m.state === 'string') {
      onPlaybackState?.(mapRecState(m.state))
      return
    }
    // Through the SAME validator the native host uses on its string form: a
    // second hand-written check here is how a message ends up forwarded on
    // one platform and not the other — which is exactly how `servedProfile`
    // reached the iOS bar and never the web one: the tier badge by the play
    // control was blank on web for every recorded seek that fell to Mid.
    const rec = coerceRecordingHostMessage(m)
    if (rec === null) return
    if (rec.type === 'log') {
      logRouter.route(rec)
      return
    }
    if (rec.type === 'controlsReady') {
      // planning#937: a mute posted before the page mounted was dropped.
      sendRef.current(controlsReadyAnswer(mutedRef.current).command)
      log.info('live:mute', 'mute sent to embed (controls ready)', { tags: { deviceId }, muted: mutedRef.current })
    } else if (rec.type === 'servedProfile') {
      onServedProfile?.({ profile: rec.profile, requested: rec.requested })
    } else if (rec.type === 'clipDuration') {
      onClipDuration?.({ clipId: rec.clipId, durationMs: rec.durationMs })
    } else if (rec.type === 'clipAudio') {
      onClipAudio?.(rec)
    } else if (rec.type === 'overlayPress') {
      onOverlayPress?.(rec.id)
    } else if (rec.type === 'clipIncomplete') {
      // Through the SAME validator as the native host, one arm further down.
      // The clip played and was cut short; the host chrome says so and the
      // player is left exactly as it is.
      onClipIncomplete?.(rec)
    } else if (rec.type === 'clipAllows') {
      onClipAllows?.(rec)
    } else if (rec.type === 'clipRate') {
      onClipRate?.(rec)
    }
  }, [onPosition, onPresented, onPlaybackState, onServedProfile, onOverlayPress, onClipDuration, onClipAudio, onClipIncomplete, onClipAllows, onClipRate, onLiveCaptureError, onLiveCaptureEnded, deviceId, logRouter, liveOpen, timelineMeasure, connection, t, openingPass, heard, onLiveNotes])

  const { iframeRef, src, postCommand: postCommandRaw, reload } = useEmbedIframe({
    serverUrl,
    mode: 'player',
    buildConfig,
    onHostMessage,
  })
  // A command inside a ±10 s / frame press's window is the suspected rewind
  // (planning#1295); the step command itself is logged by its own press line.
  const postCommand = useCallback(
    (command: unknown): void => {
      noteStepPlayerCommand(deviceId, command)
      postCommandRaw(command)
    },
    [postCommandRaw, deviceId],
  )

  useEffect(() => {
    // The registered channel is where the camera's talk goes; a tile is never that.
    if (isTile) return undefined
    const channel = createEmbedChannel((command: PlayerCommand) => sendRef.current(command))
    channelRef.current = channel
    return registerEmbedChannel(deviceId, channel)
  }, [deviceId, isTile])

  useEffect(() => postCommand({ kind: 'setMuted', value: muted }), [muted, postCommand])
  useEffect(() => postCommand({ kind: 'setTarget', value: target }), [target, postCommand])
  useEffect(() => postCommand({ kind: 'setStats', value: showStats }), [showStats, postCommand])
  // The overlay contract (`overlay-bridge`): the page draws every indicator.
  const overlayKey = JSON.stringify(overlayBridge ?? null)
  useEffect(() => {
    if (!overlayBridge) return
    postCommand({ kind: 'setOverlay', value: overlayBridge.overlay })
    postCommand({ kind: 'setReservedSlots', value: overlayBridge.reservedSlots })
    postCommand({ kind: 'setControlsVisible', value: overlayBridge.controlsVisible })
    postCommand({ kind: 'setPictureOnly', value: overlayBridge.pictureOnly })
    postCommand({ kind: 'setInsets', value: overlayBridge.insets })
    postCommand({ kind: 'setLivePaused', value: overlayBridge.livePaused })
    postCommand({ kind: 'setDeviceInfo', value: overlayBridge.deviceInfo })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayKey, state, postCommand])
  // Renewed access token (D812): the host SessionKeeper slides the session;
  // the iframe must adopt it or dies at the 2 h access-token mark. The page
  // no-ops when the value matches what it already holds.
  useEffect(() => {
    if (token === null || token.length === 0) return
    postCommand({ kind: 'setToken', value: token })
  }, [token, postCommand])

  /** Rebuild the SURFACE: reload the iframe (fresh page → fresh embed → fresh
   *  session). The only cure for a page that failed to load or a script that
   *  wedged — the failures the embed's own retry loop can never reach. */
  const rebuildSurface = useCallback((): void => {
    noteStepCommand(deviceId, 'iframe-reload')
    setStatus({ state: 'connecting' })
    reload()
  }, [reload, deviceId])

  // Auto-retry in EVERY case, backing off. The manual affordance (on the host's
  // playback bar) only makes the next attempt sooner.
  const autoRetry = useHostAutoRetry({
    deviceId,
    status,
    connection,
    rebuild: (byPerson) => {
      liveOpen.pageRetried()
      if (byPerson) openingPass.asked()
      rebuildSurface()
    },
    askPage: () => postCommand({ kind: 'reconnect' }),
  })
  // What the OPERATOR sees. A failure in its first fast retry is presented as
  // connecting: it is about to be retried in two seconds and most of them come
  // back, so a red card would be a question the operator did not need to be
  // asked. A second failure shows through unchanged.
  const shownState = state === 'error' && autoRetry.settling ? 'connecting' : state
  const shownStatus: PlayerStatus = useMemo(
    () => (shownState === status.state ? status : { state: shownState }),
    [shownState, status],
  )
  useEffect(() => {
    onPlayerState?.(shownStatus)
  }, [shownStatus, onPlayerState])
  const handleRetry = autoRetry.retryNow

  useImperativeHandle(
    ref,
    () => ({
      startPip(): Promise<PipStartResult> {
        // Browser PiP can't reach a cross-origin iframe's <video>. A definitive
        // no, not a silent one: the caller logs it and the screen stays, on
        // every platform (`screens/camera-detail/pip-handoff.ts`).
        return Promise.resolve('unavailable')
      },
      // The player's own last sample, measured on the embed's peer — the full
      // webrtc set. This used to be a constant `null`, which is why the PWA's
      // stats read-out never showed a number.
      getStats: () => Promise.resolve(streamStatsFromSample(lastSampleRef.current, Date.now())),
      // Recorded-playback control — same shared `PlaybackCommand` vocabulary the
      // iOS handle uses (LiveViewWebView), but encoded for the postMessage bridge
      // (`playbackCommandToMessage`) instead of injectedJS. `postCommand` wraps it
      // in the `{type:'embed-command', command}` envelope the embed accepts.
      playRecorded: (epochMs: number, profile: string): void =>
        postCommand(playbackCommandToMessage({ kind: 'playRecorded', deviceId, epochMs, profile })),
      playClip: (clipId: string, provider: string, offsetMs: number, profile?: string, onlyIfMissing = false, isLoop = false): void =>
        postCommand(
          playbackCommandToMessage({
            kind: 'playClip',
            deviceId,
            clipId,
            provider,
            offsetMs,
            ...(profile === undefined ? {} : { profile }),
            ...(onlyIfMissing ? { onlyIfMissing } : {}),
            ...(isLoop ? { isLoop } : {}),
          }),
        ),
      seek: (epochMs: number, stepId?: string): void =>
        postCommand(
          playbackCommandToMessage(stepId === undefined ? { kind: 'seek', epochMs } : { kind: 'seek', epochMs, stepId }),
        ),
      scrubStart: (dragId?: string): void =>
        postCommand(playbackCommandToMessage({ kind: 'scrubStart', dragId })),
      scrubTo: (epochMs: number, m?: 'fine' | 'coarse', v?: number): void =>
        postCommand(playbackCommandToMessage({ kind: 'scrubTo', epochMs, m, v })),
      scrubEnd: (epochMs: number): void => postCommand(playbackCommandToMessage({ kind: 'scrubEnd', epochMs })),
      scrubCommit: (epochMs: number, dragId?: string): void =>
        postCommand(playbackCommandToMessage({ kind: 'scrubCommit', epochMs, dragId })),
      setRate: (rate: number): void => postCommand(playbackCommandToMessage({ kind: 'setRate', rate })),
      stepFrame: (dir: 1 | -1, stepId?: string): void =>
        postCommand(
          playbackCommandToMessage(stepId === undefined ? { kind: 'stepFrame', dir } : { kind: 'stepFrame', dir, stepId }),
        ),
      goLive: (): void => postCommand(playbackCommandToMessage({ kind: 'goLive' })),
      measureGesture: (id: string | null): void => postCommand(playbackCommandToMessage({ kind: 'measureGesture', id })),
      timelineWarm: (epochMs: number): void =>
        postCommand(playbackCommandToMessage({ kind: 'timelineWarm', epochMs })),
      startLiveCapture: (): void => postCommand(playbackCommandToMessage({ kind: 'startLiveCapture' })),
      stopLiveCapture: (): Promise<{ mime: string; base64: string }> => {
        const wait = createLiveCaptureWait(undefined, () => {
          if (captureWaiterRef.current === wait) captureWaiterRef.current = null
          log.warn('live:capture', 'stop timed out waiting for the embed', { deviceId })
        })
        captureWaiterRef.current = wait
        postCommand(playbackCommandToMessage({ kind: 'stopLiveCapture' }))
        return wait.promise
      },
      captureSnapshot: () =>
        snapshotBrokerRef.current.request((id) =>
          postCommand(playbackCommandToMessage({ kind: 'snapshot', id })),
        ),
      // The host bar's recovery control — see `LiveViewHandle.retry`.
      retry: handleRetry,
      unmuteAgain: () => postCommand({ kind: 'setMuted', value: false }),
    }),
    [postCommand, deviceId, handleRetry],
  )

  // Cover lifecycle — same model as the iOS host: opaque until the embed reports
  // `playing`, then a short fade-out so the poster dissolves into the video.
  const coverActive = state !== 'playing' && !hasPlayed
  useLayoutEffect(() => liveOpen.covered(coverActive), [liveOpen, coverActive])
  const [coverMounted, setCoverMounted] = useState(true)
  const coverOpacity = useSharedValue(1)
  useEffect(() => {
    if (coverActive) {
      coverOpacity.value = 1
      setCoverMounted(true)
      return undefined
    }
    coverOpacity.value = withTiming(0, { duration: COVER_FADE_MS, easing: Easing.out(Easing.quad) })
    const timer = setTimeout(() => setCoverMounted(false), COVER_FADE_MS)
    return () => clearTimeout(timer)
  }, [coverActive, coverOpacity])
  const coverStyle = useAnimatedStyle(() => ({ opacity: coverOpacity.value }))

  if (!src) {
    return (
      <View style={[styles.container, { borderColor: colors.border, backgroundColor: colors.mediaBlack }]}>
        <View style={styles.center}>
          <Text style={[styles.errorText, { color: colors.danger }]}>{t('v2.live.error')}</Text>
        </View>
      </View>
    )
  }

  return (
    <View style={[styles.container, videoStyle, { borderColor: colors.border, backgroundColor: colors.mediaBlack }]}>
      { }
      <iframe
        ref={iframeRef}
        src={src}
        // An iframe says `load` for an error page too.
        onLoad={() => liveOpen.pageLoaded('unsure')}
        title={t('v2.embedFrame.camera', { id: deviceId })}
        allow="microphone; autoplay; fullscreen"
        style={{ width: '100%', height: '100%', border: 'none', background: colors.mediaBlack }}
      />
      {coverMounted && (
        <Animated.View
          style={[styles.overlay, { backgroundColor: colors.mediaBlack }, coverStyle]}
          // Mirrors the native host: the cover claimed the touch stream on
          // 'error' only so its retry button could be pressed. That button now
          // lives on the playback bar (the one place a press actually lands),
          // so the cover must stop swallowing the picture's gestures.
          pointerEvents={
            coverActive && shownState === 'error' && onPlayerState === undefined ? 'auto' : 'none'
          }
        >
          {/* Last known frame instead of a black box; still fully opaque. */}
          {isDenied ? null : <StreamPoster deviceId={deviceId} enabled={coverMounted} />}
          {/* Branch on the CURRENT state only — while fading out state is
              already 'playing', so nothing must render on top. */}
          {shownState === 'connecting' && onPlayerState === undefined ? (
            // Fallback only, mirroring the iOS host: when the host takes
            // `onPlayerState` the connecting indicator is the ring around the
            // playback bar's play button — a second spinner on the picture is
            // duplicate furniture.
            <View style={styles.center}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.hint, { color: colors.foregroundMuted }]}>{t('v2.live.connecting')}</Text>
            </View>
          ) : shownState === 'error' && onPlayerState === undefined ? (
            // Fallback only, exactly like the spinner above it: a host that
            // listens draws the failure — reason included — as a DANGER ring on
            // its playback bar and carries the retry there, where a press
            // actually lands.
            //
            // Scrim so the error card stays legible over the poster photo.
            <View style={[styles.errorScrim, { backgroundColor: withAlpha(colors.mediaBlack, BACKDROP_ALPHA) }]}>
              <View style={styles.center}>
                <Text style={[styles.errorText, { color: colors.danger }]}>{t('v2.live.error')}</Text>
                {status.reason !== undefined ? (
                  <Text style={[styles.hint, { color: colors.foregroundMuted }]}>{status.reason}</Text>
                ) : null}
                {status.offersProtocol === true ? <LiveProtocolLink fontSize={styles.hint.fontSize} /> : null}
                <Pressable
                  onPress={handleRetry}
                  style={[styles.retryButton, { borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('v2.live.retry')}
                >
                  <RotateCw size={16} color={colors.foreground} />
                  <Text style={[styles.retryLabel, { color: colors.foreground }]}>{t('v2.live.retry')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </Animated.View>
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  // The WRAPPER owns the box (16:9 of the width in `stack`, the rail's stream
  // box in `wide`, the whole window in `fill`); this host fills it, like the
  // iOS host's `flex: 1`. It used to be `aspectRatio: 16 / 9` of the width —
  // in `fill` on a landscape phone that was an iframe taller than the window,
  // pinned to the top and clipped: the bottom of the picture was cut off and
  // the detection boxes landed too high (operator report 2026-09-06, "the
  // stream did not take the header into account"). No `borderRadius` either:
  // a full-window picture with rounded corners shows the background through
  // them, and the iOS picture never had any.
  container: { width: '100%', height: '100%', overflow: 'hidden' },
  // Opacity comes from StreamPoster (last frame → shimmer → themed surface);
  // `colors.mediaBlack` (at render) is only the last-resort base beneath it.
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  errorScrim: { ...StyleSheet.absoluteFill },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.xl, gap: SPACING.md },
  hint: { fontSize: 13, textAlign: 'center' },
  errorText: { fontSize: 13, textAlign: 'center' },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  retryLabel: { fontSize: 13, fontWeight: '600' },
})
