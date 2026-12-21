// i18n-ok-file: sample fixture text of the design gallery (planning#1208); never shown to an operator
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { Share2, Trash2 } from '../../lib/icons.js'
import { SPACING } from '../../theme/tokens.js'
import { ActionButton } from '../../components/ui/ActionButton.js'
import { FileTile } from '../../components/ui/FileTile.js'
import { MediaGallery, type GalleryItem, type GalleryLoad } from '../../components/media/MediaGallery.js'
import type { GalleryEntry } from '../gallery-types.js'

const noop = (): void => undefined
const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect x="2" y="1" width="12" height="7" fill-opacity="0.35"/></svg>')}`
const MEDIA_URL = 'https://example.invalid/sample'
const WIDTH = 480

const STILL: GalleryItem = { id: 'still', kind: 'still', label: 'Front door', time: '10:02', size: '240 KB', source: 'Porch', url: PICTURE, thumbUrl: PICTURE }
const LIVE: GalleryItem = { id: 'live', kind: 'live', source: 'Porch' }
const GIF: GalleryItem = { id: 'gif', kind: 'gif', time: '10:02', size: '1.1 MB', source: 'Porch', url: PICTURE, durationLabel: '0:03' }
const CLIP: GalleryItem = { id: 'clip', kind: 'clip', time: '10:02', size: '4.8 MB', source: 'Porch', url: MEDIA_URL, durationLabel: '0:12' }
const AUDIO: GalleryItem = { id: 'audio', kind: 'audio', time: '10:02', size: '180 KB', source: 'Porch', url: MEDIA_URL, durationLabel: '0:08' }
const CROP: GalleryItem = { id: 'crop', kind: 'crop', cropOf: 'person', time: '10:02', size: '40 KB', url: PICTURE, thumbUrl: PICTURE }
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

const G = 'src/components/media/MediaGallery.tsx'
const UI = 'src/components/ui/'

export const MEDIA_ENTRIES: readonly GalleryEntry[] = [
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'default', state: 'default', render: () => <View style={styles.button}><ActionButton label="Share" icon={Share2} onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'danger', state: 'default', render: () => <View style={styles.button}><ActionButton label="Delete" icon={Trash2} danger onPress={noop} /></View> },
  { file: `${UI}ActionButton.tsx`, component: 'ActionButton', variant: 'default', state: 'disabled', render: () => <View style={styles.button}><ActionButton label="Share" icon={Share2} disabled onPress={noop} /></View> },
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
  tile: { alignSelf: 'flex-start', padding: SPACING.md },
})
