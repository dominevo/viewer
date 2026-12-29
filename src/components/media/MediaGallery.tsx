/**
 * MediaGallery — the files of one thing (a notification) in one place: a 16:9 pane, a strip of tiles to
 * pick from, one detail line and an action row (planning#1289). The pure rules (order, default selection,
 * which action is offered) live in `media-gallery-model.ts`.
 *
 * A live view never starts by itself: the pane offers it and `onStartLive` runs only on a tap (the kit
 * exports no live player, so the caller decides what starting means). Full screen is the kit's
 * `MediaViewer`, paged through the recorded files.
 */
import { useVideoAudioClaim, type VideoClaimEvents } from '../../audio/use-video-audio-claim.js'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import Video, { type VideoRef } from 'react-native-video'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileX,
  Maximize2,
  Pause,
  Play,
  Share2,
  Trash2,
  type LucideIcon,
} from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TABULAR, TYPOGRAPHY, mediaScrim } from '../../theme/tokens.js'
import { ActionButton } from '../ui/ActionButton.js'
import { useConfirm, useNotice } from '../ui/confirm.js'
import { EmptyState, ErrorState } from '../ui/EmptyState.js'
import { FILE_KIND_ICON, FILE_TILE_HEIGHT, FILE_TILE_WIDTH, FileTile } from '../ui/FileTile.js'
import { MediaBadge } from '../ui/MediaBadge.js'
import { ProgressStrip } from '../ui/ProgressStrip.js'
import { SkeletonBox } from '../ui/SkeletonBox.js'
import { canStepCarousel, stepCarouselIndex } from '../ui/carousel-paging.js'
import { MediaViewerModal, type ViewerMedia } from './MediaViewerModal.js'
import {
  formatClock,
  fullscreenItems,
  fullscreenMediaKind,
  galleryActions,
  galleryDetail,
  kindNameKey,
  orderGalleryItems,
  pictureUrl,
  playbackFraction,
  posterOf,
  resolveSelectionId,
  selectionAfterDelete,
  type GalleryActionId,
  type GalleryItem,
  type GalleryLoad,
} from './media-gallery-model.js'

export type { GalleryItem, GalleryKind, GalleryLoad, GalleryCropOf, GalleryMissing } from './media-gallery-model.js'

export interface MediaGalleryProps {
  readonly items: readonly GalleryItem[]
  readonly load: GalleryLoad
  /** The signed-in person may delete files. Without it Delete is not drawn. */
  readonly canDelete: boolean
  /** A rejection is logged and raises a "could not share" notice. */
  readonly onShare: (item: GalleryItem) => void | Promise<void>
  readonly onSave: (item: GalleryItem) => void | Promise<void>
  /** Remove the file from the hub. A rejection is logged, raises a "could not delete" notice and keeps the file in place. */
  readonly onDelete: (item: GalleryItem) => void | Promise<void>
  readonly onRetry: () => void
  /** The live view was tapped. */
  readonly onStartLive: (item: GalleryItem) => void
  readonly testID?: string
}

const ACTION_ICON: Readonly<Record<GalleryActionId, LucideIcon>> = {
  share: Share2,
  save: Download,
  fullscreen: Maximize2,
  delete: Trash2,
}
const ACTION_LABEL_KEY: Readonly<Record<GalleryActionId, string>> = {
  share: 'v2.kit.gallery.share',
  save: 'v2.kit.gallery.save',
  fullscreen: 'v2.kit.gallery.fullscreen',
  delete: 'v2.kit.gallery.delete',
}

const SKELETON_TILES = [0, 1, 2, 3] as const
const ROUND_BUTTON = CONTROL.lg
const BAR_LEVELS = [0.35, 0.6, 0.85, 0.5, 0.95, 0.7, 0.4, 0.8, 0.55, 0.3, 0.65, 0.9, 0.45, 0.75, 0.5, 0.35] as const
const SCRUB_HEIGHT = 4

export function MediaGallery(props: MediaGalleryProps): React.JSX.Element {
  const { items, load, canDelete, onShare, onSave, onDelete, onRetry, onStartLive, testID } = props
  const { t } = useTranslation()
  const confirm = useConfirm()
  const notice = useNotice()
  const ordered = useMemo(() => orderGalleryItems(items), [items])
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [fullscreenAt, setFullscreenAt] = useState<number | null>(null)
  const selectedId = resolveSelectionId(ordered, pickedId)
  const selected = ordered.find((item) => item.id === selectedId) ?? null
  const poster = posterOf(ordered)

  const select = useCallback((id: string): void => setPickedId(id), [])
  const kindName = useCallback((item: GalleryItem): string => t(kindNameKey(item)), [t])

  const remove = useCallback(
    async (item: GalleryItem): Promise<void> => {
      const name = kindName(item)
      const ok = await confirm({
        title: t('v2.kit.gallery.deleteTitle', { kind: name }),
        message: t('v2.kit.gallery.deleteBody'),
        confirmLabel: t('v2.kit.gallery.delete'),
        destructive: true,
      })
      if (!ok) return
      const next = selectionAfterDelete(ordered, item.id)
      try {
        await onDelete(item)
      } catch (error) {
        log.warn('media-gallery', 'delete failed', { itemId: item.id, error: String(error) })
        notice({ title: t('v2.kit.gallery.deleteFailed', { kind: name }) })
        return
      }
      setPickedId(next)
      notice({ title: t('v2.kit.gallery.deleted', { kind: name }) })
    },
    [confirm, kindName, notice, onDelete, ordered, t],
  )

  const save = useCallback(
    async (item: GalleryItem): Promise<void> => {
      try {
        await onSave(item)
      } catch (error) {
        log.warn('media-gallery', 'save failed', { itemId: item.id, error: String(error) })
        notice({ title: t('v2.kit.gallery.saveFailed', { kind: kindName(item) }) })
        return
      }
      notice({ title: t('v2.kit.gallery.saved', { kind: kindName(item) }) })
    },
    [kindName, notice, onSave, t],
  )

  const share = useCallback(
    async (item: GalleryItem): Promise<void> => {
      try {
        await onShare(item)
      } catch (error) {
        log.warn('media-gallery', 'share failed', { itemId: item.id, error: String(error) })
        notice({ title: t('v2.kit.gallery.shareFailed', { kind: kindName(item) }) })
      }
    },
    [kindName, notice, onShare, t],
  )

  const perform = (id: GalleryActionId): void => {
    if (selected === null) return
    if (id === 'share') void share(selected)
    else if (id === 'save') void save(selected)
    else if (id === 'delete') void remove(selected)
    else {
      const at = fullscreenItems(ordered).findIndex((item) => item.id === selected.id)
      if (at >= 0) setFullscreenAt(at)
    }
  }

  if (load === 'unknown') {
    return (
      <ErrorState
        title={t('v2.kit.gallery.readFailedTitle')}
        body={t('v2.kit.gallery.readFailedBody')}
        onRetry={onRetry}
        fill={false}
        {...(testID !== undefined ? { testID } : {})}
      />
    )
  }
  if (load === 'ready' && ordered.length === 0) {
    return <EmptyState title={t('v2.kit.gallery.empty')} fill={false} {...(testID !== undefined ? { testID } : {})} />
  }

  const actions = galleryActions(selected, { load, canDelete })
  const index = selected === null ? 0 : ordered.findIndex((item) => item.id === selected.id)
  const paged = fullscreenItems(ordered)

  return (
    <View style={styles.root} testID={testID}>
      {load === 'loading' ? (
        <LoadingBody />
      ) : selected === null ? null : (
        <>
          <GalleryPane
            key={selected.id}
            item={selected}
            posterUrl={poster === undefined ? undefined : pictureUrl(poster)}
            posterHeaders={poster?.headers}
            index={index}
            total={ordered.length}
            kindName={kindName(selected)}
            onStep={(direction) => select(ordered[stepCarouselIndex(index, direction, ordered.length)]?.id ?? selected.id)}
            onStartLive={() => onStartLive(selected)}
          />
          {ordered.length > 1 ? <GalleryStrip ordered={ordered} selectedId={selected.id} index={index} onSelect={select} kindName={kindName} /> : null}
          <DetailLine item={selected} kindName={kindName(selected)} />
        </>
      )}
      <View style={styles.actions}>
        {actions.map((action) => (
          <ActionButton
            key={action.id}
            label={t(ACTION_LABEL_KEY[action.id])}
            icon={ACTION_ICON[action.id]}
            disabled={action.disabled}
            danger={action.danger}
            onPress={() => perform(action.id)}
            testID={`media-gallery-action-${action.id}`}
          />
        ))}
      </View>
      {fullscreenAt !== null && paged.length > 0 ? (
        <GalleryFullscreen items={paged} startAt={fullscreenAt} kindName={kindName} onClose={() => setFullscreenAt(null)} />
      ) : null}
    </View>
  )
}

function LoadingBody(): React.JSX.Element {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  return (
    <View style={styles.block} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={styles.pane}>
        <SkeletonBox />
      </View>
      <View style={[styles.stripRow, styles.stripClip]}>
        {SKELETON_TILES.map((i) => (
          <View key={i} style={styles.skeletonTile}>
            <SkeletonBox />
          </View>
        ))}
      </View>
      <View style={styles.skeletonDetail}>
        <SkeletonBox />
      </View>
      {width > 0 ? <ProgressStrip progress={{ kind: 'unknown' }} width={width} color={colors.primary} trackColor={colors.border} height={SCRUB_HEIGHT} /> : null}
    </View>
  )
}

interface GalleryPaneProps {
  readonly item: GalleryItem
  readonly posterUrl: string | undefined
  readonly posterHeaders: Record<string, string> | undefined
  readonly index: number
  readonly total: number
  readonly kindName: string
  readonly onStep: (direction: -1 | 1) => void
  readonly onStartLive: () => void
}

function GalleryPane({ item, posterUrl, posterHeaders, index, total, kindName, onStep, onStartLive }: GalleryPaneProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const KindIcon = FILE_KIND_ICON[item.kind]
  const gone = item.missing !== undefined
  const dark = !gone && item.kind !== 'audio'
  const background = dark ? colors.mediaBlack : colors.surface
  const picture = item.kind === 'still' || item.kind === 'crop' ? pictureUrl(item) : item.kind === 'gif' ? (item.url ?? posterUrl) : posterUrl
  const headers = item.kind === 'still' || item.kind === 'crop' || item.kind === 'gif' ? item.headers : posterHeaders
  return (
    <View style={[styles.pane, { backgroundColor: background }]} testID="media-gallery-pane">
      {gone ? (
        <View style={styles.center}>
          <FileX size={CONTROL.sm} color={colors.foregroundMuted} />
          <Text style={[styles.paneTitle, { color: colors.foreground }]}>{t('v2.kit.gallery.missingTitle')}</Text>
          <Text style={[styles.paneBody, { color: colors.foregroundMuted }]}>
            {item.missing?.date !== undefined
              ? t('v2.kit.gallery.missingBody', { kind: kindName, date: item.missing.date })
              : t('v2.kit.gallery.missingBodyNoDate', { kind: kindName })}
          </Text>
        </View>
      ) : item.kind === 'audio' ? (
        <AudioPlayer item={item} />
      ) : (
        <>
          {picture !== undefined ? (
            <Image
              source={headers === undefined ? { uri: picture } : { uri: picture, headers }}
              style={StyleSheet.absoluteFill}
              contentFit={item.kind === 'crop' ? 'contain' : 'cover'}
              cachePolicy="memory-disk"
              // A GIF plays by itself, looping (expo-image's animated-image default, stated so it cannot regress); it has no sound.
              autoplay={item.kind === 'gif'}
            />
          ) : null}
          {item.kind === 'clip' ? <ClipPlayer item={item} /> : null}
          {item.kind === 'live' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('v2.kit.gallery.liveHint')}
              onPress={onStartLive}
              style={[StyleSheet.absoluteFill, styles.center]}
              testID="media-gallery-start-live"
            >
              <View style={[styles.round, { backgroundColor: mediaScrim(colors) }]}>
                <Play size={CONTROL.sm} color={colors.foreground} />
              </View>
              <MediaBadge label={t('v2.kit.gallery.liveHint')} />
            </Pressable>
          ) : null}
        </>
      )}
      <MediaBadge label={kindName} icon={KindIcon} tone={item.kind === 'live' ? 'live' : 'default'} style={styles.badgeLeft} />
      {total > 1 ? <MediaBadge label={t('v2.kit.gallery.counter', { n: index + 1, total })} style={styles.badgeRight} /> : null}
      {canStepCarousel(index, -1, total) ? <Arrow side="left" label={t('v2.kit.gallery.previous')} onPress={() => onStep(-1)} /> : null}
      {canStepCarousel(index, 1, total) ? <Arrow side="right" label={t('v2.kit.gallery.next')} onPress={() => onStep(1)} /> : null}
    </View>
  )
}

function Arrow({ side, label, onPress }: { readonly side: 'left' | 'right'; readonly label: string; readonly onPress: () => void }): React.JSX.Element {
  const { colors } = useTheme()
  const Glyph = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={SPACING.md}
      style={[styles.arrow, side === 'left' ? styles.arrowLeft : styles.arrowRight, { backgroundColor: mediaScrim(colors) }]}
    >
      <Glyph size={ICON_ARROW} color={colors.foreground} />
    </Pressable>
  )
}
const ICON_ARROW = 18

interface PlaybackState {
  readonly paused: boolean
  readonly elapsed: number
  readonly duration: number
}

function usePlayback(): {
  readonly state: PlaybackState
  readonly ref: React.RefObject<VideoRef | null>
  readonly toggle: () => void
  readonly onLoad: (duration: number) => void
  readonly onProgress: (elapsed: number) => void
  readonly onEnd: () => void
  readonly seekTo: (fraction: number) => void
} {
  const ref = useRef<VideoRef | null>(null)
  const [state, setState] = useState<PlaybackState>({ paused: true, elapsed: 0, duration: 0 })
  return {
    state,
    ref,
    toggle: () => setState((s) => ({ ...s, paused: !s.paused })),
    onLoad: (duration) => setState((s) => ({ ...s, duration })),
    onProgress: (elapsed) => setState((s) => ({ ...s, elapsed })),
    onEnd: () => setState((s) => ({ ...s, paused: true, elapsed: 0 })),
    seekTo: (fraction) => {
      setState((s) => ({ ...s, elapsed: fraction * s.duration }))
      ref.current?.seek(fraction * state.duration)
    },
  }
}

function PlayControls({ playback, onSurface }: { readonly playback: ReturnType<typeof usePlayback>; readonly onSurface: boolean }): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [width, setWidth] = useState(0)
  const { state } = playback
  const Glyph = state.paused ? Play : Pause
  const fraction = playbackFraction(state.elapsed, state.duration)
  const track = onSurface ? colors.border : colors.borderSubtle
  return (
    <>
      <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={state.paused ? t('v2.kit.gallery.play') : t('v2.kit.gallery.pause')}
          onPress={playback.toggle}
          style={[styles.round, { backgroundColor: mediaScrim(colors) }]}
          testID="media-gallery-play"
        >
          <Glyph size={CONTROL.sm} color={colors.foreground} />
        </Pressable>
      </View>
      <View style={[styles.scrub, { backgroundColor: mediaScrim(colors) }]}>
        <Text style={[styles.time, TABULAR, { color: colors.foreground }]}>{formatClock(state.elapsed)}</Text>
        <Pressable
          style={styles.scrubHit}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          onPress={(e) => (width > 0 ? playback.seekTo(Math.min(1, Math.max(0, e.nativeEvent.locationX / width))) : undefined)}
        >
          <View style={[styles.scrubTrack, { backgroundColor: track }]}>
            <View style={[styles.scrubFill, { backgroundColor: colors.primary, width: width * fraction }]} />
          </View>
        </Pressable>
        <Text style={[styles.time, TABULAR, { color: colors.foreground }]}>{formatClock(state.duration)}</Text>
      </View>
    </>
  )
}

/** Audible while the item plays (not paused by the screen) and the player has not paused, ended or failed. */
function usePlaybackClaim(item: GalleryItem, playing: boolean): VideoClaimEvents {
  return useVideoAudioClaim({ enabled: playing && item.url !== undefined, sourceKey: item.url ?? '' })
}

function ClipPlayer({ item }: { readonly item: GalleryItem }): React.JSX.Element | null {
  const playback = usePlayback()
  const claim = usePlaybackClaim(item, !playback.state.paused)
  if (item.url === undefined) return null
  return (
    <>
      {playback.state.paused && playback.state.elapsed === 0 ? null : (
        <Video
          ref={playback.ref}
          source={item.headers === undefined ? { uri: item.url } : { uri: item.url, headers: item.headers }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          paused={playback.state.paused}
          onLoad={(e) => playback.onLoad(e.duration)}
          onProgress={(e) => playback.onProgress(e.currentTime)}
          onEnd={() => {
            claim.onEnd()
            playback.onEnd()
          }}
          onPlaybackStateChanged={claim.onPlaybackStateChanged}
          onError={(e: unknown) => {
            claim.onError()
            log.warn('media-gallery', 'clip playback failed', { itemId: item.id, error: String(e) })
          }}
        />
      )}
      <PlayControls playback={playback} onSurface={false} />
    </>
  )
}

function AudioPlayer({ item }: { readonly item: GalleryItem }): React.JSX.Element {
  const { colors } = useTheme()
  const playback = usePlayback()
  const claim = usePlaybackClaim(item, !playback.state.paused)
  const fraction = playbackFraction(playback.state.elapsed, playback.state.duration)
  return (
    <>
      <View style={[StyleSheet.absoluteFill, styles.bars]}>
        {BAR_LEVELS.map((level, i) => (
          <View
            key={i}
            style={[
              styles.bar,
              { height: `${Math.round(level * 60)}%`, backgroundColor: i / BAR_LEVELS.length < fraction ? colors.primary : colors.border },
            ]}
          />
        ))}
      </View>
      {item.url !== undefined ? (
        <Video
          ref={playback.ref}
          source={item.headers === undefined ? { uri: item.url } : { uri: item.url, headers: item.headers }}
          style={styles.hiddenPlayer}
          paused={playback.state.paused}
          onLoad={(e) => playback.onLoad(e.duration)}
          onProgress={(e) => playback.onProgress(e.currentTime)}
          onEnd={() => {
            claim.onEnd()
            playback.onEnd()
          }}
          onPlaybackStateChanged={claim.onPlaybackStateChanged}
          onError={(e: unknown) => {
            claim.onError()
            log.warn('media-gallery', 'audio playback failed', { itemId: item.id, error: String(e) })
          }}
        />
      ) : null}
      <PlayControls playback={playback} onSurface />
    </>
  )
}

interface GalleryStripProps {
  readonly ordered: readonly GalleryItem[]
  readonly selectedId: string
  readonly index: number
  readonly onSelect: (id: string) => void
  readonly kindName: (item: GalleryItem) => string
}

function GalleryStrip({ ordered, selectedId, index, onSelect, kindName }: GalleryStripProps): React.JSX.Element {
  const scroller = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    scroller.current?.scrollTo({ x: Math.max(0, index * (FILE_TILE_WIDTH + SPACING.md) - FILE_TILE_WIDTH), animated: true })
  }, [index])
  return (
    <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stripRow} testID="media-gallery-strip">
      {ordered.map((item) => (
        <FileTile
          key={item.id}
          kind={item.kind}
          label={item.label ?? kindName(item)}
          selected={item.id === selectedId}
          missing={item.missing !== undefined}
          {...(pictureUrl(item) !== undefined ? { uri: pictureUrl(item) } : {})}
          {...(item.headers !== undefined ? { headers: item.headers } : {})}
          {...(item.durationLabel !== undefined ? { duration: item.durationLabel } : {})}
          onPress={() => onSelect(item.id)}
        />
      ))}
    </ScrollView>
  )
}

function DetailLine({ item, kindName }: { readonly item: GalleryItem; readonly kindName: string }): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const detail = galleryDetail(item, { kindName, missing: t('v2.kit.gallery.missing'), notRecorded: t('v2.kit.gallery.notRecorded') })
  return (
    <Text style={[styles.detail, { color: colors.foregroundMuted }]} numberOfLines={2} testID="media-gallery-detail">
      <Text style={[styles.detailTitle, { color: colors.foreground }]}>{detail.title}</Text>
      {detail.parts.map((part) => ` · ${part}`).join('')}
    </Text>
  )
}

interface GalleryFullscreenProps {
  readonly items: readonly GalleryItem[]
  readonly startAt: number
  readonly kindName: (item: GalleryItem) => string
  readonly onClose: () => void
}

function GalleryFullscreen({ items, startAt, kindName, onClose }: GalleryFullscreenProps): React.JSX.Element | null {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const [at, setAt] = useState(startAt)
  const item = items[at]
  if (item === undefined) return null
  const media = viewerMedia(item, t('v2.kit.gallery.missingTitle'))
  const count = items.length
  const step = (direction: -1 | 1): void => setAt(stepCarouselIndex(at, direction, count))
  return (
    <MediaViewerModal
      visible
      title={count > 1 ? `${item.label ?? kindName(item)} · ${t('v2.kit.gallery.counter', { n: at + 1, total: count })}` : (item.label ?? kindName(item))}
      media={media}
      metaRows={galleryMetaRows(item, kindName(item), t)}
      accent={colors.primary}
      mediaId={item.id}
      onMediaError={() => log.warn('media-gallery', 'full screen media failed', { itemId: item.id })}
      closeLabel={t('v2.common.close')}
      onClose={onClose}
      actions={
        count > 1 ? (
          <View style={styles.pagerActions}>
            {canStepCarousel(at, -1, count) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('v2.kit.gallery.previous')} onPress={() => step(-1)} hitSlop={SPACING.md}>
                <ChevronLeft size={CONTROL.sm - SPACING.md} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
            {canStepCarousel(at, 1, count) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('v2.kit.gallery.next')} onPress={() => step(1)} hitSlop={SPACING.md}>
                <ChevronRight size={CONTROL.sm - SPACING.md} color={colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>
        ) : undefined
      }
    />
  )
}

function viewerMedia(item: GalleryItem, unavailable: string): ViewerMedia {
  const kind = fullscreenMediaKind(item)
  if (kind === 'unavailable' || item.url === undefined) return { kind: 'unavailable', message: unavailable, severity: 'muted' }
  return item.headers === undefined ? { kind, url: item.url } : { kind, url: item.url, headers: item.headers }
}

function galleryMetaRows(item: GalleryItem, kindName: string, t: (key: string) => string): readonly { key: string; label: string; value: string }[] {
  const detail = galleryDetail(item, { kindName, missing: t('v2.kit.gallery.missing'), notRecorded: t('v2.kit.gallery.notRecorded') })
  return [{ key: 'file', label: t('v2.kit.gallery.files'), value: [detail.title, ...detail.parts].join(' · ') }]
}

const styles = StyleSheet.create({
  root: { gap: SPACING.lg },
  block: { gap: SPACING.lg },
  pane: { width: '100%', aspectRatio: 16 / 9, borderRadius: RADIUS.lg, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  round: { width: ROUND_BUTTON, height: ROUND_BUTTON, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  badgeLeft: { position: 'absolute', top: SPACING.md, left: SPACING.md },
  badgeRight: { position: 'absolute', top: SPACING.md, right: SPACING.md },
  arrow: { position: 'absolute', top: '50%', marginTop: -(ROUND_BUTTON / 4), width: ROUND_BUTTON / 2 + SPACING.md, height: ROUND_BUTTON / 2 + SPACING.md, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  arrowLeft: { left: SPACING.md },
  arrowRight: { right: SPACING.md },
  paneTitle: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  paneBody: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'center', paddingHorizontal: SPACING.xl },
  scrub: { position: 'absolute', left: SPACING.md, right: SPACING.md, bottom: SPACING.md, flexDirection: 'row', alignItems: 'center', gap: SPACING.md, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md },
  scrubHit: { flex: 1, height: CONTROL.sm, justifyContent: 'center' },
  scrubTrack: { height: SCRUB_HEIGHT, borderRadius: RADIUS.pill, overflow: 'hidden' },
  scrubFill: { height: SCRUB_HEIGHT },
  time: { fontSize: TYPOGRAPHY.size.xs },
  bars: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.xl },
  bar: { flex: 1, borderRadius: RADIUS.pill },
  hiddenPlayer: { width: 1, height: 1, opacity: 0 },
  stripRow: { flexDirection: 'row', gap: SPACING.md },
  skeletonTile: { width: FILE_TILE_WIDTH, height: FILE_TILE_HEIGHT, borderRadius: RADIUS.md, overflow: 'hidden' },
  stripClip: { overflow: 'hidden' },
  skeletonDetail: { height: TYPOGRAPHY.size.sm * 2, width: '60%', borderRadius: RADIUS.sm, overflow: 'hidden' },
  detail: { fontSize: TYPOGRAPHY.size.sm },
  detailTitle: { fontWeight: TYPOGRAPHY.weight.bold },
  actions: { flexDirection: 'row', gap: SPACING.sm },
  pagerActions: { flexDirection: 'row', gap: SPACING.lg },
})
