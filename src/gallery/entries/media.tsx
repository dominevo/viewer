// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Share2, Trash2 } from '../../lib/icons.js'
import { SPACING } from '../../theme/tokens.js'
import { ActionButton } from '../../components/ui/ActionButton.js'
import { FileTile } from '../../components/ui/FileTile.js'
import { Image } from 'expo-image'
import { CameraPictureView } from '../../components/ui/CameraPictureView.js'
import { MediaGallery, type GalleryItem, type GalleryLoad } from '../../components/media/MediaGallery.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
/**
 * Neutral generated pictures: a full-bleed gradient with a soft horizon and a few circles, so a stage and a
 * tile can be judged edge to edge in both themes. No camera imagery. The hues sit in the SVG string, which is
 * fixture data and not a style.
 */
function picture(top: string, bottom: string, seed: number): string {
  const dots = [0, 1, 2].map((i) => `<circle cx="${3 + ((seed + i * 5) % 11)}" cy="${2 + ((seed * 3 + i * 2) % 5)}" r="${0.8 + i * 0.4}" fill="lightgray" fill-opacity="0.25"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="16" height="9" fill="url(#g)"/><rect y="6" width="16" height="3" fill="darkslategray" fill-opacity="0.3"/>${dots}</svg>` // ui-check-ok: fixture picture
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}
const PICTURE = picture('steelblue', 'slategray', 1)
const PICTURE_WARM = picture('darkkhaki', 'dimgray', 4)
const PICTURE_COOL = picture('cadetblue', 'darkslategray', 7)
const MEDIA_URL = 'https://example.invalid/sample'
const WIDTH = 480

const STILL: GalleryItem = { id: 'still', kind: 'still', label: 'Front door', time: '10:02', size: '240 KB', source: 'Porch', url: PICTURE, thumbUrl: PICTURE }
const LIVE: GalleryItem = { id: 'live', kind: 'live', source: 'Porch' }
const GIF: GalleryItem = { id: 'gif', kind: 'gif', time: '10:02', size: '1.1 MB', source: 'Porch', url: PICTURE_WARM, durationLabel: '0:03' }
const CLIP: GalleryItem = { id: 'clip', kind: 'clip', time: '10:02', size: '4.8 MB', source: 'Porch', url: MEDIA_URL, thumbUrl: PICTURE_COOL, durationLabel: '0:12' }
const AUDIO: GalleryItem = { id: 'audio', kind: 'audio', time: '10:02', size: '180 KB', source: 'Porch', url: MEDIA_URL, durationLabel: '0:08' }
const CROP: GalleryItem = { id: 'crop', kind: 'crop', cropOf: 'person', time: '10:02', size: '40 KB', url: PICTURE_WARM, thumbUrl: PICTURE_WARM }
const GONE: GalleryItem = { id: 'gone', kind: 'clip', time: '10:02', missing: { reason: 'retention', date: '12 Dec 2026' } }
const FULL: readonly GalleryItem[] = [LIVE, STILL, GIF, CLIP, AUDIO, CROP]
const ELEVEN: readonly GalleryItem[] = [
  LIVE,
  STILL,
  GIF,
  CLIP,
  ...[1, 2, 3].map((n): GalleryItem => ({ id: `clip-${n}`, kind: 'clip', time: `10:0${n}`, url: MEDIA_URL, durationLabel: '0:10' })),
  AUDIO,
  ...[1, 2, 3].map((n): GalleryItem => ({ id: `crop-${n}`, kind: 'crop', time: `10:1${n}`, url: PICTURE, thumbUrl: PICTURE })),
]

function Stage({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <View style={styles.stage}>{children}</View>
}

function gallery(items: readonly GalleryItem[], load: GalleryLoad = 'ready', canDelete = true): React.ReactNode {
  return (
    <Stage>
      <MediaGallery items={items} load={load} canDelete={canDelete} onShare={noop} onSave={noop} onDelete={noop} onRetry={noop} onStartLive={noop} />
    </Stage>
  )
}

/** The hub paints the state of a camera into its still. */
const painted = (word: string): string => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="dimgray"/><text x="8" y="5" font-size="1.2" text-anchor="middle" fill="white">${word}</text></svg>` // ui-check-ok: fixture picture
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}
const still = (uri: string): React.ComponentProps<typeof CameraPictureView>['still'] => ({ uri, onLoad: noop, onError: noop, isLoading: false, failed: false, refreshing: false, neverCaptured: false, capturedAt: null, ageMs: null, stale: false, sleeping: false, hubUnresponsive: false })
const LIVE_PICTURE = <Image source={{ uri: picture('seagreen', 'darkslategray', 9) }} style={StyleSheet.absoluteFill} contentFit="cover" />
const TILE_BOX = { width: 240, height: 135 }

function cameraPicture(source: React.ComponentProps<typeof CameraPictureView>['still'], live?: React.ReactNode, isLiveDrawn = false): React.ReactNode {
  return (
    <View style={styles.camera}>
      <CameraPictureView deviceId={1} still={source} fit="cover" box={TILE_BOX} live={live} isLiveDrawn={isLiveDrawn} />
    </View>
  )
}

const C = 'src/components/ui/CameraPictureView.tsx'
const G = 'src/components/media/MediaGallery.tsx'
const UI = 'src/components/ui/'

export const MEDIA_ENTRIES: readonly GalleryEntry[] = [
  { file: C, component: 'CameraPictureView', variant: 'tile', state: 'still', render: () => cameraPicture(still(PICTURE)) },
  { file: C, component: 'CameraPictureView', variant: 'tile', state: 'starting', render: () => cameraPicture(still(PICTURE), LIVE_PICTURE) },
  { file: C, component: 'CameraPictureView', variant: 'tile', state: 'live', render: () => cameraPicture(still(PICTURE), LIVE_PICTURE, true) },
  { file: C, component: 'CameraPictureView', variant: 'tile', state: 'asleep', render: () => cameraPicture(still(painted('Asleep'))) },
  { file: C, component: 'CameraPictureView', variant: 'tile', state: 'offline', render: () => cameraPicture(still(painted('Offline'))) },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'default', state: 'default', render: () => <View style={styles.button}><ActionButton label="Share" icon={Share2} onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'danger', state: 'default', render: () => <View style={styles.button}><ActionButton label="Delete" icon={Trash2} danger onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'default', state: 'disabled', render: () => <View style={styles.button}><ActionButton label="Share" icon={Share2} disabled onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'default', state: 'busy', render: () => <View style={styles.button}><ActionButton label="Share" icon={Share2} busy onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'inline', state: 'default', render: () => <View style={styles.inline}><ActionButton label="Delete 3 from the history" icon={Trash2} danger inline onPress={noop} /></View> },
  { file: `${UI}FileTile.tsx`, component: 'FileTile', variant: 'still', state: 'selected', render: () => <View style={styles.tile}><FileTile kind="still" uri={PICTURE} selected label="Snapshot" /></View> },
  { file: `${UI}FileTile.tsx`, component: 'FileTile', variant: 'clip', state: 'default', render: () => <View style={styles.tile}><FileTile kind="clip" uri={PICTURE} duration="0:12" label="Clip" /></View> },
  { file: `${UI}FileTile.tsx`, component: 'FileTile', variant: 'audio', state: 'default', render: () => <View style={styles.tile}><FileTile kind="audio" duration="0:08" label="Audio" /></View> },
  { file: `${UI}FileTile.tsx`, component: 'FileTile', variant: 'file', state: 'missing', render: () => <View style={styles.tile}><FileTile kind="clip" missing label="Clip" /></View> },
  { file: G, component: 'MediaGallery', variant: 'full-set', state: 'default', render: () => gallery(FULL) },
  { file: G, component: 'MediaGallery', variant: 'single-item', state: 'default', render: () => gallery([STILL]) },
  { file: G, component: 'MediaGallery', variant: 'missing-file', state: 'default', render: () => gallery([GONE, STILL]) },
  { file: G, component: 'MediaGallery', variant: 'files', state: 'loading', render: () => gallery([], 'loading') },
  { file: G, component: 'MediaGallery', variant: 'files', state: 'read-failed', render: () => gallery([], 'unknown') },
  { file: G, component: 'MediaGallery', variant: 'clip', state: 'default', render: () => gallery([CLIP, STILL]) },
  { file: G, component: 'MediaGallery', variant: 'audio', state: 'default', render: () => gallery([AUDIO, STILL]) },
  { file: G, component: 'MediaGallery', variant: 'eleven-items', state: 'default', render: () => gallery(ELEVEN) },
  { file: G, component: 'MediaGallery', variant: 'files', state: 'no-files', render: () => gallery([]) },
  { file: G, component: 'MediaGallery', variant: 'full-set', state: 'may-not-delete', render: () => gallery(FULL, 'ready', false) },
]

const styles = StyleSheet.create({
  stage: { width: WIDTH, maxWidth: '100%', padding: SPACING.md },
  button: { width: 96 },
  inline: { width: 320, maxWidth: '100%', flexDirection: 'row' },
  tile: { alignSelf: 'flex-start', padding: SPACING.md },
  camera: { width: 240, height: 135 },
})
