// i18n-ok-file: names of the design gallery's blocks (planning#1208); never shown to an operator
/** The gallery's blocks of the player's controls: their names now, what draws them when a block is drawn. */
import type { GalleryEntry } from '../gallery/gallery-types.js'
import { lazyBlock } from '../lib/lazy-block.js'

const PlaybackBarSample = lazyBlock(async () => (await import('./player-samples.js')).PlaybackBarSample)
const StreamOverlaySample = lazyBlock(async () => (await import('./player-samples.js')).StreamOverlaySample)

const T = 'src/components/camera/theater/'
const C = 'src/components/camera/'

const BLOCKS: readonly GalleryEntry[] = [
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'live', state: 'playing', render: () => <PlaybackBarSample mode="live" /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'live', state: 'loading', render: () => <PlaybackBarSample mode="live" loading /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'playing', render: () => <PlaybackBarSample mode="playback" /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'paused', render: () => <PlaybackBarSample mode="playback" paused /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded-2x', state: 'playing', render: () => <PlaybackBarSample mode="playback" rate={2} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'recorded', state: 'error', render: () => <PlaybackBarSample mode="error" faulted /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-390', state: 'paused', render: () => <PlaybackBarSample mode="playback" paused rich width={390} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-375', state: 'paused', render: () => <PlaybackBarSample mode="playback" paused rich width={375} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-375', state: 'playing', render: () => <PlaybackBarSample mode="playback" rich width={375} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-clip-390', state: 'paused', render: () => <PlaybackBarSample mode="playback" paused rich clip width={390} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-clip-375', state: 'paused', render: () => <PlaybackBarSample mode="playback" paused rich clip width={375} /> },
  { file: `${T}TimelinePlaybackBar.tsx`, component: 'PlaybackBar', variant: 'one-row-armed', state: 'selection', render: () => <PlaybackBarSample mode="playback" paused rich armed /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'muted', render: () => <StreamOverlaySample /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'unmuted-talking', render: () => <StreamOverlaySample muted={false} talking /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'paused-fullscreen', render: () => <StreamOverlaySample paused fullscreen /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'no-two-way-audio', state: 'default', render: () => <StreamOverlaySample hasTwoWayAudio={false} /> },
  { file: `${C}StreamOverlayControls.tsx`, component: 'StreamOverlayControls', variant: 'live', state: 'hidden', render: () => <StreamOverlaySample visible={false} /> },
]

/** The samples are in one file: a block that failed gives all of them another try. */
const renew = (): void => {
  PlaybackBarSample.renew()
  StreamOverlaySample.renew()
}

export const PLAYER_ENTRIES: readonly GalleryEntry[] = BLOCKS.map((block) => ({ ...block, renew }))
