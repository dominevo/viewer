/**
 * TrackClipPlayer — the track's recorded window, looping, inside the track
 * detail's media viewer (planning#1367).
 *
 * Nothing about playback is new. The picture is the same `<LiveView>` the
 * on-demand player and the camera screen use, entered recorded through
 * `initialSeekMs`; the state is `usePlaybackMachine`; the tape is `HeatmapBar`
 * and the transport row is `TimelinePlaybackBar`, both mounted unmodified.
 *
 * What is this file's own: the tape's domain is the CLIP WINDOW, not a day, so
 * a drag or tap on it can only produce an instant inside the window
 * (`dayFractionToEpoch` over [start, end]); the jog buttons go through
 * `clampToClipWindow`; and the loop (`stepClipLoop`) sends the playhead back to
 * the start when it crosses the end. The bounds rules are in
 * `track-clip-window.ts` and asserted by value there.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { LiveView, type LiveViewHandle } from '../../../live/LiveView.js'
import { useRouteChannel } from '../../../connection/use-route-channel.js'
import { qualityToTargetForRoute } from '../../../live/quality-target.js'
import type { PlayerConnectionState } from '../../../live/live-view-types.js'
import {
  usePlaybackMachine,
  selectActiveEpoch,
  selectScrubDirection,
  type PlaybackControlSink,
} from '@dominevo/ui-library/playback'
import { HeatmapBar } from '../../camera/theater/HeatmapBar.js'
import { TimelinePlaybackBar } from '../../camera/theater/TimelinePlaybackBar.js'
import { TimelineScaleProvider } from '../../camera/theater/TimelineScaleProvider.js'
import { dayFractionToEpoch, epochToDayFraction } from '../../camera/theater/heatmap-scrub.js'
import { VIEWER_PLAYBACK_TELEMETRY } from '../../../recording/playback-telemetry.js'
import { SPACING } from '../../../theme/tokens.js'
import { clampToClipWindow, stepClipLoop, type ClipLoopArm, type ClipWindow } from './track-clip-window.js'

/** A jog press moves the playhead this far, then the window clamps it. */
const JOG_MS = 5_000

export interface TrackClipPlayerProps {
  readonly deviceId: number
  readonly window: ClipWindow
  readonly width: number
  readonly height: number
}

export const TrackClipPlayer = memo(function TrackClipPlayer({
  deviceId, window, width, height,
}: TrackClipPlayerProps) {
  const liveRef = useRef<LiveViewHandle | null>(null)
  const routeChannel = useRouteChannel()
  const target = useMemo(() => qualityToTargetForRoute('auto', routeChannel), [routeChannel])
  const [seedSeekMs, setSeedSeekMs] = useState<number | undefined>(window.startMs)
  const [reloadKey, setReloadKey] = useState(0)
  const [rate, setRate] = useState(1)
  const [paused, setPaused] = useState(false)
  const [loading, setLoading] = useState(true)
  const [playerState, setPlayerState] = useState<PlayerConnectionState>('connecting')

  // A different window (another track) is a fresh session at its start.
  useEffect(() => {
    setSeedSeekMs(window.startMs)
    setLoading(true)
    setReloadKey((k) => k + 1)
  }, [deviceId, window.startMs, window.endMs])

  const restart = useCallback((): void => {
    setSeedSeekMs(window.startMs)
    setLoading(true)
    setPaused(false)
    setRate(1)
    setReloadKey((k) => k + 1)
  }, [window.startMs])

  const sink = useMemo<PlaybackControlSink>(
    () => ({
      scrubStart: (dragId) => { liveRef.current?.scrubStart(dragId) },
      scrubTo: (epochMs, hint) =>
        liveRef.current?.scrubTo(clampToClipWindow(epochMs, window), hint?.mode, hint?.velocityPxPerS),
      scrubCommit: (epochMs, dragId) =>
        liveRef.current?.scrubCommit(clampToClipWindow(epochMs, window), dragId),
      seek: (epochMs) => liveRef.current?.seek(clampToClipWindow(epochMs, window)),
      // The clip has no live edge: "go live" means "from the top".
      goLive: restart,
    }),
    [window, restart],
  )
  const playback = usePlaybackMachine(sink, undefined, VIEWER_PLAYBACK_TELEMETRY)
  const { state } = playback
  const playhead = selectActiveEpoch(state)

  // The loop: one seek per crossing of the end (see `stepClipLoop`).
  const armRef = useRef<ClipLoopArm>('armed')
  useEffect(() => {
    const step = stepClipLoop(armRef.current, playhead, window)
    armRef.current = step.arm
    if (step.seekTo !== null) playback.seek(step.seekTo, 'timeline')
  }, [playhead, window, playback])

  const cursor = epochToDayFraction(playhead ?? window.startMs, window.startMs, window.endMs)
  const toEpoch = useCallback(
    (fraction: number) => dayFractionToEpoch(fraction, window.startMs, window.endMs),
    [window.startMs, window.endMs],
  )

  const onTogglePause = useCallback(() => {
    setPaused((p) => {
      liveRef.current?.setRate(p ? rate : 0)
      return !p
    })
  }, [rate])
  const onSelectRate = useCallback((next: number) => {
    setRate(next)
    setPaused(false)
    liveRef.current?.setRate(next)
  }, [])
  const jogFrom = playhead ?? window.startMs

  return (
    <View style={{ width, height }}>
      <View style={styles.picture}>
        <LiveView
          key={`track-clip-${deviceId}-${reloadKey}`}
          ref={liveRef}
          deviceId={deviceId}
          target={target}
          muted
          initialSeekMs={seedSeekMs}
          onPlaybackState={(embed) => {
            playback.reportEmbedState(embed)
            setLoading(embed === 'loading')
            if (embed !== 'loading') setSeedSeekMs(undefined)
          }}
          onPlayerState={(status) => setPlayerState(status.state)}
          onPosition={playback.reportPosition}
        />
      </View>
      <TimelineScaleProvider availableWidth={width}>
        <View style={styles.chrome}>
          <HeatmapBar
            bins={[]}
            cursorFraction={cursor}
            dayStartMs={window.startMs}
            dayEndMs={window.endMs}
            onSeekFraction={(f) => playback.seek(toEpoch(f), 'heatmap')}
            onScrubStart={() => playback.beginScrub('heatmap')}
            onScrubFraction={(f) => playback.moveScrub(toEpoch(f), 'heatmap')}
            onScrubEnd={(f) => playback.commitScrub(toEpoch(f), 'heatmap')}
          />
          <TimelinePlaybackBar
            mode={state.mode}
            rate={rate}
            paused={paused}
            loading={loading}
            faulted={playerState === 'error'}
            scrubDirection={selectScrubDirection(state)}
            onTogglePause={onTogglePause}
            onJogBack={() => playback.seek(clampToClipWindow(jogFrom - JOG_MS, window), 'timeline')}
            onJogForward={() => playback.seek(clampToClipWindow(jogFrom + JOG_MS, window), 'timeline')}
            onSelectRate={onSelectRate}
            onGoLive={restart}
          />
        </View>
      </TimelineScaleProvider>
    </View>
  )
})

const styles = StyleSheet.create({
  // ui-check-ok: video letterbox — a camera picture sits on black in both themes
  picture: { flex: 1, minHeight: 0, backgroundColor: '#000' },
  chrome: { paddingBottom: SPACING.xs },
})
