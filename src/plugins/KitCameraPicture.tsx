/**
 * KitCameraPicture — the picture of a camera tile of an app (planning#1696): a still, live on a tap, or live by itself
 * where the tile says so. A thin join of the viewer's own pieces: the snapshot of the camera cards, the player of the
 * camera page, the stream choice of the wall.
 *
 * - `auto` NEVER opens a stream on a battery camera; only `playing`, a person's ask, does.
 * - A stream is closed, not hidden, when the picture is not looked at. An ask ends with it, and with the tile; `auto` resumes.
 * - A failure returns to the still and says `unavailable`. Nothing tries again before the next visit or ask.
 */
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { View, StyleSheet, type LayoutChangeEvent } from 'react-native'

import { isProfileUnassignedError, nextEnlarged, wallTileStream } from '../../embed/src/embed/wall-tile-target.js'
import { CameraPictureView, type CameraPictureFit } from '../components/ui/CameraPictureView.js'
import type { PictureSize } from '../components/ui/camera-picture-box.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { useBattery } from '../data/use-battery.js'
import { FEATURE, useCameras } from '../data/use-cameras.js'
import { useSnapshot } from '../data/use-snapshot.js'
import { snapshotWidthForCssPx } from '../hooks/use-responsive.js'
import type { LiveViewProps, PlayerStatus } from '../live/live-view-types.js'
import type { WebrtcTarget } from '../live/signaling-types.js'
import { useNewTry } from '../lib/lazy-block.js'
import { log } from '../lib/logger.js'
import { useContribution, type ContributedBlock } from '../shell/contributions.js'
import { useKitFrameActive } from './kit-frame.js'
import { liveSlots } from './kit-live-slots.js'
import { useOnScreen, usePageSeen } from './kit-on-screen.js'
import { photoDesk } from './kit-photo-desk.js'

/** A stream that shows no picture for this long is given up. Longer than a camera on battery may take to wake. */
export const KIT_LIVE_START_TIMEOUT_MS = 35_000

export type KitCameraLive = 'never' | 'request' | 'auto'

export type KitCameraPictureState = 'still' | 'starting' | 'live' | 'asleep' | 'offline' | 'unavailable'

export interface KitCameraPictureStatus {
  readonly state: KitCameraPictureState
  /** When the still on screen was taken, epoch ms; `null` when the hub did not say or there is none. */
  readonly stillAt: number | null
}

export interface KitCameraPictureProps {
  readonly deviceId: number
  readonly live: KitCameraLive
  /** A person asked to see it live. */
  readonly playing?: boolean
  /** Told `false` when the ask ends without the person: not looked at, failed, another camera, the tile removed. */
  readonly onPlayingChange?: (playing: boolean) => void
  readonly fit?: CameraPictureFit
  readonly accessibilityLabel: string
  readonly onStatusChange?: (status: KitCameraPictureStatus) => void
}

/** The wall's own two streams, one object each: the player reads a new object as a new choice. */
const LOW: WebrtcTarget = { kind: 'profile', profile: 'low' }
const ADAPTIVE: WebrtcTarget = { kind: 'adaptive' }

export function KitCameraPicture(props: KitCameraPictureProps): React.JSX.Element {
  const { deviceId, playing = false, onPlayingChange } = props
  const [seen, setSeen] = useState({ deviceId, playing, isStale: false })
  // An ask that was there before the camera changed was for the other one; one made together with the change is not.
  if (seen.deviceId !== deviceId) setSeen({ deviceId, playing, isStale: seen.playing && playing })
  else if (seen.playing !== playing) setSeen({ ...seen, playing })
  useAskEndsWithTile(playing, onPlayingChange)
  // One instance per camera: nothing of the one before stays.
  return <Picture key={deviceId} {...props} isAskStale={seen.isStale} />
}

/**
 * A tile that is removed ends its ask: shown again, it would otherwise stream, and wake a camera, with no tap. Said a
 * moment later, and not when the tile is there again by then: StrictMode runs the effects twice.
 */
function useAskEndsWithTile(playing: boolean, onPlayingChange: KitCameraPictureProps['onPlayingChange']): void {
  const isMounted = useRef(false)
  const latest = useRef({ playing, onPlayingChange })
  useEffect(() => {
    latest.current = { playing, onPlayingChange }
  })
  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
      queueMicrotask(() => {
        if (!isMounted.current && latest.current.playing) latest.current.onPlayingChange?.(false)
      })
    }
  }, [])
}

/** The camera of a photo is the one screen of the viewer that covers an app whole without leaving it. */
function useCovered(): boolean {
  const isTakingPhoto = (): boolean => photoDesk.view().capture !== null
  return useSyncExternalStore(photoDesk.subscribe, isTakingPhoto, isTakingPhoto)
}

function Picture({
  deviceId,
  live,
  playing = false,
  onPlayingChange,
  fit = 'cover',
  accessibilityLabel,
  onStatusChange,
  isAskStale,
}: KitCameraPictureProps & { readonly isAskStale: boolean }): React.JSX.Element {
  const frameActive = useKitFrameActive()
  const pageSeen = usePageSeen()
  const isCovered = useCovered()
  const active = frameActive && pageSeen && !isCovered

  const cameras = useCameras({ includeHidden: true }).data
  const camera = cameras?.find((c) => c.id === deviceId)
  const isBattery = camera?.features.includes(FEATURE.battery) === true
  const sleeping = useBattery(deviceId, isBattery && active).data?.sleeping ?? null

  const [isDenied, setDenied] = useState(false)
  const [isFailed, setFailed] = useState(false)
  const [isLowMissing, setLowMissing] = useState(false)
  const [player, setPlayer] = useState<{ readonly state: PlayerStatus['state']; readonly hasDrawn: boolean } | null>(null)
  /** The ask was ended here: `playing` counts again after it has been `false`. */
  const [isDropped, setDropped] = useState(isAskStale && playing)

  const isDisabled = camera?.disabled === true
  const isOffline = camera !== undefined && !camera.online && sleeping !== true
  const isShowable = camera !== undefined && !isDisabled && !isDenied
  const canStream = isShowable && !isOffline
  const isAsked = live !== 'never' && playing && !isDropped
  // Never by itself on battery: a stream wakes the camera.
  const isByItself = live === 'auto' && camera !== undefined && !isBattery
  const boxRef = useRef<React.ComponentRef<typeof View> | null>(null)
  const isWatched = active && canStream && (isAsked || isByItself)
  const onScreen = useOnScreen(boxRef, isWatched)

  const [box, setBox] = useState<PictureSize | null>(null)
  const [enlarged, setEnlarged] = useState<boolean | undefined>(undefined)
  const onLayout = useCallback((event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout
    setBox({ width, height })
    setEnlarged((previous) => nextEnlarged(previous, width, height, undefined))
  }, [])

  const wantsPlace = isWatched && onScreen === true && box !== null && (isAsked || !isFailed)
  const [token] = useState(() => ({}))
  const isAskedRef = useRef(isAsked)
  useEffect(() => {
    isAskedRef.current = isAsked
    liveSlots.setAsked(token, isAsked)
  }, [token, isAsked])
  useEffect(() => (wantsPlace ? liveSlots.claim(token, isAskedRef.current) : undefined), [token, wantsPlace])
  const slot = useSyncExternalStore(liveSlots.subscribe, () => liveSlots.status(token), () => 'none' as const)
  const isStreaming = wantsPlace && slot === 'granted'

  // The ask ends without the person: nothing to show it on, not looked at, or its place was taken by a later tap.
  const isUnseen = !active || onScreen === false
  const isRefused = live === 'never' || isOffline || isDisabled || isDenied || (cameras !== undefined && camera === undefined)
  if (!playing && isDropped) setDropped(false)
  else if (playing && !isDropped && (isUnseen || isRefused || (isAsked && slot === 'bumped'))) setDropped(true)
  // A new visit, or a new ask, may try again.
  if (isFailed && (isUnseen || isAsked)) setFailed(false)
  if (!isStreaming && player !== null) setPlayer(null)

  const fail = useCallback(
    (reason: string): void => {
      log.warn('kit:camera-picture', 'live gave up, the still stays', { deviceId, reason })
      setFailed(true)
      setDropped(true)
    },
    [deviceId],
  )
  const stream = wallTileStream('auto', enlarged, isLowMissing)
  const target = stream?.target.kind === 'adaptive' ? ADAPTIVE : LOW
  const isLow = target === LOW
  const onPlayerState = useCallback(
    (status: PlayerStatus): void => {
      if (status.isDenied === true) {
        setDenied(true)
        return
      }
      if (status.state === 'error') {
        // A camera with no low stream is asked the way the wall asks it, once.
        if (isLow && status.reason !== undefined && isProfileUnassignedError(status.reason)) setLowMissing(true)
        else fail(status.reason ?? 'the player failed')
        return
      }
      setPlayer((previous) => ({ state: status.state, hasDrawn: previous?.hasDrawn === true || status.state === 'playing' }))
    },
    [isLow, fail],
  )
  const isPlaying = player?.state === 'playing'
  useEffect(() => {
    if (!isStreaming || isPlaying) return undefined
    const timer = setTimeout(() => fail('no picture in time'), KIT_LIVE_START_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [isStreaming, isPlaying, fail])

  // The cards' rule: asked for while somebody looks at the page, never forced, so a sleeping camera is answered from the hub's cache.
  const width = box === null ? undefined : snapshotWidthForCssPx(box.width)
  const snapshot = useSnapshot(deviceId, active && camera !== undefined && !isDenied && box !== null, width)

  const state: KitCameraPictureState = (() => {
    if (cameras === undefined) return 'still'
    if (camera === undefined || isDisabled || isDenied) return 'unavailable'
    if (isStreaming) return isPlaying ? 'live' : 'starting'
    if (isOffline) return 'offline'
    if (isFailed) return 'unavailable'
    if (isBattery && sleeping === true) return 'asleep'
    return 'still'
  })()
  const stillAt = camera !== undefined && !isDenied ? snapshot.capturedAt : null

  const callbacks = useRef({ onPlayingChange, onStatusChange })
  useEffect(() => {
    callbacks.current = { onPlayingChange, onStatusChange }
  })
  useEffect(() => {
    if (playing && isDropped) callbacks.current.onPlayingChange?.(false)
  }, [playing, isDropped])
  useEffect(() => {
    callbacks.current.onStatusChange?.({ state, stillAt })
  }, [state, stillAt])

  // The player is Cameras' own, put in the Shell's place for it (`cameras/contributions.ts`).
  const LivePlayer = useContribution('livePlayer')
  const liveView = useMemo(
    () =>
      isStreaming && LivePlayer !== null ? (
        <LivePlayerBlock
          key={target.kind}
          player={LivePlayer}
          onError={() => fail('the player could not be drawn')}
          deviceId={deviceId}
          target={target}
          muted
          isTile
          power={isBattery ? 'battery' : 'mains'}
          onPlayerState={onPlayerState}
        />
      ) : null,
    [isStreaming, LivePlayer, deviceId, target, isBattery, onPlayerState, fail],
  )

  return (
    <View
      ref={boxRef}
      style={styles.box}
      collapsable={false}
      pointerEvents="none"
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={`kit-camera-picture-${String(deviceId)}`}
    >
      <CameraPictureView
        deviceId={deviceId}
        still={camera !== undefined && !isDenied ? snapshot : null}
        fit={fit}
        box={box}
        live={liveView}
        isLiveDrawn={player?.hasDrawn === true}
      />
    </View>
  )
}

/** The player loads the first time it is drawn: a load that fails is a stream that fails. */
function LivePlayerBlock({ player: Player, onError, ...props }: LiveViewProps & { readonly player: ContributedBlock<LiveViewProps>; readonly onError: () => void }): React.JSX.Element {
  useNewTry(Player.renew)
  return (
    <RenderErrorBoundary fallback={null} onError={onError}>
      <Suspense fallback={null}>
        <Player {...props} />
      </Suspense>
    </RenderErrorBoundary>
  )
}

const styles = StyleSheet.create({ box: { width: '100%', height: '100%' } })
