// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS } from '../../theme/tokens.js'
import type { PlaybackMachineMode } from '@dominevo/ui-library/playback'
import { StreamOverlayControls } from '../../components/camera/StreamOverlayControls.js'
import { OVERLAY_DEFAULTS } from '../../components/camera/overlay/overlay-config.js'
import { TimelineScaleProvider } from '../../components/camera/theater/TimelineScaleProvider.js'
import { TimelinePlaybackBar } from '../../components/camera/theater/TimelinePlaybackBar.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const T = 'src/components/camera/theater/'
const C = 'src/components/camera/'
const BAR_WIDTH = 390
const STAGE_WIDTH = 360

interface BarFixtureProps {
  readonly mode: PlaybackMachineMode
  readonly rate?: number
  readonly paused?: boolean
  readonly loading?: boolean
  readonly faulted?: boolean
}

/** The playback band under the timeline's toolbar, at a phone's width. */
function BarFixture({ mode, rate = 1, paused = false, loading = false, faulted = false }: BarFixtureProps): React.JSX.Element {
  return (
    <View style={{ width: BAR_WIDTH }}>
      <TimelineScaleProvider availableWidth={BAR_WIDTH}>
        <TimelinePlaybackBar
          mode={mode} rate={rate} paused={paused} loading={loading} faulted={faulted}
          onTogglePause={noop} onJogBack={noop} onJogForward={noop} onSelectRate={noop} onGoLive={noop}
          onStepFrame={noop} canWrap
        />
      </TimelineScaleProvider>
    </View>
  )
}

interface OverlayFixtureProps {
  readonly paused?: boolean
  readonly muted?: boolean
  readonly talking?: boolean
  readonly fullscreen?: boolean
  readonly hasTwoWayAudio?: boolean
  readonly visible?: boolean
}

/** The stream's on-video discs over a picture-shaped stage (no picture: the stage is a surface). */
function OverlayFixture({ paused = false, muted = true, talking = false, fullscreen = false, hasTwoWayAudio = true, visible = true }: OverlayFixtureProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.stage, { backgroundColor: colors.surface, width: STAGE_WIDTH, height: (STAGE_WIDTH * 9) / 16 }]}>
      <StreamOverlayControls
        frame={{ fit: 'contain', aspect: 16 / 9 }}
        layer={{ config: OVERLAY_DEFAULTS, onReserve: noop }}
        visible={visible}
        onRequestHide={noop}
        paused={paused}
        onTogglePause={noop}
        showPlayPause
        muted={muted}
        onToggleMute={noop}
        hasTwoWayAudio={hasTwoWayAudio}
        talking={talking}
        onToggleTalk={noop}
        onStartSystemPip={noop}
        fullscreen={fullscreen}
        onToggleFullscreen={noop}
      />
    </View>
  )
}

export const PLAYER_ENTRIES: readonly GalleryEntry[] = [
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'live', state: 'playing', render: () => <BarFixture mode="live" /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'live', state: 'loading', render: () => <BarFixture mode="live" loading /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'playing', render: () => <BarFixture mode="playback" /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'paused', render: () => <BarFixture mode="playback" paused /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded-2x', state: 'playing', render: () => <BarFixture mode="playback" rate={2} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'error', render: () => <BarFixture mode="error" faulted /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'muted', render: () => <OverlayFixture /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'unmuted-talking', render: () => <OverlayFixture muted={false} talking /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'paused-fullscreen', render: () => <OverlayFixture paused fullscreen /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'no-two-way-audio', state: 'default', render: () => <OverlayFixture hasTwoWayAudio={false} /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'hidden', render: () => <OverlayFixture visible={false} /> },
]

const styles = StyleSheet.create({ stage: { borderRadius: RADIUS.lg, overflow: 'hidden' } })
