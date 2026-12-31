/**
 * MediaViewerModal — the full-screen viewer for ONE piece of stored media, and
 * the only place this app plays one.
 *
 * An export is an mp4 with a retention window and a download; one viewer answers "show me this
 * file" for every kind, so the one that fell behind is never the one an operator happened to open
 * (D62).
 *
 *   • `video` → `react-native-video` with native controls.
 *   • `image` → `expo-image`, contain-fitted (a mosaic is wide, a still is 16:9
 *     — cropping either loses the thing the operator opened it for).
 *   • `unavailable` → the CALLER'S OWN SENTENCE. A stage that simply stays black
 *     is indistinguishable from an app that hung, and only the caller knows
 *     whether the file expired, was deleted, or never rendered.
 *
 * Both sources carry whatever headers the caller's data plane needs; this
 * component invents no URL and no auth scheme of its own.
 */
import { useOpenModalName } from '../../lib/open-modals.js'
import { useVideoAudioClaim } from '../../audio/use-video-audio-claim.js'
import React, { memo, useMemo, type ReactElement, type ReactNode } from 'react'
// ui-check-ok: full-screen media viewer; SheetModal is a layout change (pre-existing)
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView, type GestureType } from 'react-native-gesture-handler'
import Video from 'react-native-video'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING } from '../../theme/tokens.js'
import { log } from '../../lib/logger.js'
import { MODAL_ORIENTATIONS } from '../ui/modal-orientations.js'
import { DialogWindow } from '../ui/DialogHost.js'
import { MediaStageImage, type MediaImageCache } from './MediaStageImage.js'
import { mediaStageHeight } from './media-stage-model.js'
import { AppModal } from '../ui/AppModal.js'

/** What the stage should draw. */
export type ViewerMedia =
  | { readonly kind: 'video'; readonly url: string; readonly headers?: Record<string, string> }
  | { readonly kind: 'image'; readonly url: string; readonly headers?: Record<string, string> }
  /** A sound: played through the same player with its controls, on a plain stage (host API 19). */
  | { readonly kind: 'audio'; readonly url: string; readonly headers?: Record<string, string> }
  /** No bytes to show, and the REASON, in the caller's words. */
  | { readonly kind: 'unavailable'; readonly message: string; readonly severity: 'muted' | 'danger' }

/** One label → value line under the stage. */
export interface ViewerMetaRow {
  readonly key: string
  readonly label: string
  readonly value: string
}

export interface MediaViewerModalProps {
  readonly visible: boolean
  readonly title: string
  readonly media: ViewerMedia
  readonly metaRows: readonly ViewerMetaRow[]
  /** Buttons in the top bar, before Close (download, delete, …). */
  readonly actions?: ReactNode
  /** Anything between the stage and the metadata — a progress bar, a warning. */
  readonly beforeMeta?: ReactNode
  /** Small print under the metadata (a retention caveat). */
  readonly footerHint?: string
  /** Tints the stage background; the kind accent of whatever is being shown. */
  readonly accent: string
  /** For the log line when playback fails — a viewer that dies unnamed is the
   *  black stage this component exists to prevent. */
  readonly mediaId: string
  readonly onMediaError: () => void
  readonly closeLabel: string
  readonly onClose: () => void
  /**
   * Host API 31. `memory` keeps an image in memory only, so nothing of it is written on the device: for a file that is
   * not the hub's own media. Default `memory-disk`.
   */
  readonly imageCache?: MediaImageCache
  /** Host API 31: cap the stage so that the details stay in the window (a 16:9 stage fills a desktop). */
  readonly fitStage?: boolean
  /** Host API 31: an image zooms (pinch, double tap, wheel). Nothing for a video or a sound. */
  readonly zoomImage?: boolean
}

export const MediaViewerModal = memo(function MediaViewerModal(props: MediaViewerModalProps) {
  useOpenModalName('media-viewer', props.visible)
  return (
    <AppModal name="media-viewer" visible={props.visible} animationType="slide" transparent supportedOrientations={MODAL_ORIENTATIONS} onRequestClose={props.onClose}>
      {/* A Modal is its own native window: the insets the root provider measured are not the ones this
          window has (0 when it is presented over a sheet), so the close control sat under the status
          bar. The provider inside the Modal measures THIS window, as the library prescribes. */}
      <SafeAreaProvider>
        {/* Dialogs raised while this modal is open are presented from ITS window. */}
        <DialogWindow>
          {props.visible ? <MediaViewerBody {...props} /> : null}
        </DialogWindow>
      </SafeAreaProvider>
    </AppModal>
  )
})

function MediaViewerBody({
  title,
  media,
  metaRows,
  actions,
  beforeMeta,
  footerHint,
  accent,
  mediaId,
  onMediaError,
  closeLabel,
  onClose,
  imageCache = 'memory-disk',
  fitStage = false,
  zoomImage = false,
}: MediaViewerModalProps) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const frame = useWindowDimensions()
  const hostScroll = useMemo(() => Gesture.Native(), [])
  const zooms = zoomImage && media.kind === 'image'
  const stageWidth = frame.width - 2 * SPACING.xl
  const stageHeight = mediaStageHeight({ stageWidth, windowHeight: frame.height, fit: fitStage })
  // The stage plays from mount (`paused={false}`) and holds the audio until it pauses, ends or fails.
  const claim = useVideoAudioClaim({
    enabled: media.kind === 'video' || media.kind === 'audio',
    sourceKey: media.kind === 'unavailable' ? '' : media.url,
  })

  const content = (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={[styles.bar, { borderBottomColor: colors.border }]}>
        <Text style={[styles.barTitle, { color: colors.foreground }]} numberOfLines={1}>
          {title}
        </Text>
        {actions}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          hitSlop={8}
          style={styles.barBtn}
        >
          <X size={20} color={colors.foregroundMuted} />
        </Pressable>
      </View>

      <StageScroll gesture={zooms ? hostScroll : undefined}>
        <ScrollView
          contentContainerStyle={{
            padding: SPACING.xl,
            paddingBottom: insets.bottom + SPACING['3xl'],
            gap: SPACING.xl,
          }}
        >
          <View style={[styles.stage, fitStage ? { height: stageHeight } : styles.stageWide, { backgroundColor: `${accent}14`, borderColor: colors.border }]}>
            {media.kind === 'unavailable' ? (
              <View style={[StyleSheet.absoluteFill, styles.stageCenter]}>
                <Text
                  style={{
                    color: media.severity === 'danger' ? colors.danger : colors.foregroundMuted,
                    fontSize: 14,
                    textAlign: 'center',
                  }}
                >
                  {media.message}
                </Text>
              </View>
            ) : media.kind === 'video' || media.kind === 'audio' ? (
              <Video
                source={media.headers === undefined ? { uri: media.url } : { uri: media.url, headers: media.headers }}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
                controls
                paused={false}
                onEnd={claim.onEnd}
                onPlaybackStateChanged={claim.onPlaybackStateChanged}
                onError={(e: unknown) => {
                  claim.onError()
                  // Named, never silent: a stage that simply stays black is
                  // indistinguishable from an app that hung.
                  log.warn('media-viewer', 'video playback failed', { mediaId, error: String(e) })
                  onMediaError()
                }}
              />
            ) : (
              <MediaStageImage
                url={media.url}
                headers={media.headers}
                cache={imageCache}
                zoom={zooms ? { width: stageWidth, height: stageHeight, hostScroll } : undefined}
                onError={() => {
                  log.warn('media-viewer', 'image failed to load', { mediaId })
                  onMediaError()
                }}
              />
            )}
          </View>

          {beforeMeta}

          <View style={[styles.metaCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {metaRows.map((row, index) => (
              <View
                key={row.key}
                style={[
                  styles.metaRow,
                  index < metaRows.length - 1
                    ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }
                    : null,
                ]}
              >
                <Text style={[styles.metaLabel, { color: colors.foregroundMuted }]} numberOfLines={1}>
                  {row.label}
                </Text>
                <Text style={[styles.metaValue, { color: colors.foreground }]} numberOfLines={2}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>

          {footerHint !== undefined ? (
            <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{footerHint}</Text>
          ) : null}
        </ScrollView>
      </StageScroll>
    </View>
  )
  // A Modal is its own native window: gestures need their root inside it.
  return zooms ? <GestureHandlerRootView style={styles.root}>{content}</GestureHandlerRootView> : content
}

interface StageScrollProps {
  /** Set when the picture zooms: the page scroll then waits for a pinch on it. */
  readonly gesture: GestureType | undefined
  readonly children: ReactElement
}

function StageScroll({ gesture, children }: StageScrollProps): ReactElement {
  return gesture === undefined ? children : <GestureDetector gesture={gesture}>{children}</GestureDetector>
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  barBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  stage: {
    width: '100%',
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  stageWide: { aspectRatio: 16 / 9 },
  stageCenter: { alignItems: 'center', justifyContent: 'center', padding: SPACING.xl },
  metaCard: { borderWidth: 1, borderRadius: RADIUS.lg, paddingHorizontal: SPACING.lg },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.lg,
    paddingVertical: SPACING.lg,
  },
  metaLabel: { fontSize: 13, flexShrink: 0 },
  metaValue: { fontSize: 13, fontWeight: '600', flex: 1, textAlign: 'right' },
  hint: { fontSize: 11, lineHeight: 16 },
})
