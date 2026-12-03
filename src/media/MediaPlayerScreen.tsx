/**
 * MediaPlayerScreen — direct play of one episode or movie. It plays the file as
 * the hub serves it (HTTP Range), resumes from the caller's saved position, skips
 * 10 s either way, offers audio / subtitle tracks and speed, enters picture in
 * picture, writes progress while playing (and on pause and exit) and marks the
 * item watched at the end, then offers the next episode.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import Video, { type OnAudioTracksData, type OnLoadData, type OnProgressData, type OnTextTracksData, type VideoRef } from 'react-native-video'
import * as ScreenOrientation from 'expo-screen-orientation'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ErrorState } from '../components/ui/EmptyState.js'
import { shouldRestorePortraitLock, useScreenMinSide } from '../hooks/use-responsive.js'
import { hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { Captions, ChevronLeft, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, SkipForward } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, withAlpha } from '../theme/tokens.js'
import { episodeCode, formatClock, isFinished, resumePositionMs, SEEK_STEP_MS, seekTarget } from './media-progress.js'
import { bindBackgroundFlush } from './media-background-flush.js'
import { createProgressReporter } from './media-progress-reporter.js'
import { useMediaPrefsStore } from './media-prefs-store.js'
import { applyPreferences, audioSelection, DEFAULT_SPEED, pipAvailable, pipOnLeave, type PlayerTrack, textSelection } from './media-tracks.js'
import { MediaTrackSheet } from './MediaTrackSheet.js'
import { playHref } from './media-routes.js'
import { snapshotPageOrigin } from '../data/snapshot-image-auth.js'
import { videoPlaybackSupported } from './media-urls.js'
import { useItem, useMediaProgressWriter, useMediaUrls, useNextEpisode, useProgress, useRefreshMedia } from './use-media.js'

/** Seconds the next episode waits before it starts by itself. */
export const NEXT_COUNTDOWN_SECONDS = 10
/** The controls fade after this long while playing. */
export const CONTROLS_HIDE_MS = 3_500
const HIT = 44

export interface MediaPlayerScreenProps {
  readonly itemId: string
}

export function MediaPlayerScreen({ itemId }: MediaPlayerScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const urls = useMediaUrls()
  const item = useItem(itemId)
  const saved = useProgress(itemId)
  const parent = useItem(item.data?.seriesId ?? null)
  const next = useNextEpisode(item.data ?? null)
  const autoplayNext = useMediaPrefsStore((s) => s.autoplayNext)
  const hydratePrefs = useMediaPrefsStore((s) => s.hydrate)
  const preferredAudio = useMediaPrefsStore((s) => s.audioLanguage)
  const preferredSubtitle = useMediaPrefsStore((s) => s.subtitleLanguage)
  const prefsHydrated = useMediaPrefsStore((s) => s.hydrated)
  const writer = useMediaProgressWriter()
  const refresh = useRefreshMedia()

  const videoRef = useRef<VideoRef | null>(null)
  const [paused, setPaused] = useState(false)
  const [positionMs, setPositionMs] = useState(0)
  const [durationMs, setDurationMs] = useState(0)
  const [controls, setControls] = useState(true)
  const [ended, setEnded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [audioTracks, setAudioTracks] = useState<readonly PlayerTrack[]>([])
  const [textTracks, setTextTracks] = useState<readonly PlayerTrack[]>([])
  const [audio, setAudio] = useState<number | null>(null)
  const [text, setText] = useState<number | null>(null)
  const [speed, setSpeed] = useState(DEFAULT_SPEED)
  const [sheetOpen, setSheetOpen] = useState(false)
  // A pick in the sheet wins over the preferred languages for the rest of this playback.
  const pickedTracks = useRef(false)
  const loadedFor = useRef<string | null>(null)
  const trackWidth = useRef(0)
  const latest = useRef({ positionMs: 0, durationMs: 0 })

  useEffect(() => {
    void hydratePrefs()
  }, [hydratePrefs])

  // Free rotation while playing; leaving restores the portrait lock on a phone only
  // (`lockAsync` is app-wide — the same rule as the camera wall).
  const screenMinSide = useScreenMinSide()
  useEffect(() => {
    if (Platform.OS === 'web') return
    void ScreenOrientation.unlockAsync()
    return () => {
      if (shouldRestorePortraitLock({ screenMinSide, isWeb: false })) {
        void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
        return
      }
      void ScreenOrientation.unlockAsync()
    }
  }, [screenMinSide])

  const reporter = useMemo(
    () =>
      createProgressReporter({
        itemId,
        now: Date.now,
        write: (sample) => {
          void writer.write(sample)
        },
      }),
    [itemId, writer],
  )

  // Exit always writes where the person got to.
  useEffect(
    () => () => {
      reporter.flush(latest.current.positionMs, latest.current.durationMs)
      refresh()
    },
    [reporter, refresh],
  )

  // Leaving the foreground never runs the cleanup above: write the position now.
  useEffect(
    () =>
      bindBackgroundFlush({
        appState: AppState,
        document: Platform.OS === 'web' && typeof document !== 'undefined' ? document : null,
        flush: () => reporter.flush(latest.current.positionMs, latest.current.durationMs),
      }),
    [reporter],
  )

  // The controls fade while playing; any touch brings them back.
  useEffect(() => {
    if (!controls || paused || ended) return
    const timer = setTimeout(() => setControls(false), CONTROLS_HIDE_MS)
    return () => clearTimeout(timer)
  }, [controls, paused, ended, positionMs])

  const detail = item.data ?? null
  const supported = videoPlaybackSupported({ platform: Platform.OS, serverUrl: urls.serverUrl, pageOrigin: snapshotPageOrigin() })
  const url = urls.resolve(detail?.playPath ?? null)
  const nextEpisode = next.data ?? null
  const finishedNear = isFinished(positionMs, durationMs)

  const goNext = useCallback((): void => {
    if (nextEpisode === null) return
    reporter.flush(latest.current.positionMs, latest.current.durationMs)
    router.replace(playHref(nextEpisode.id))
  }, [nextEpisode, reporter, router])

  // Countdown to the next episode once this one ended (when the preference is on).
  const [countdown, setCountdown] = useState(NEXT_COUNTDOWN_SECONDS)
  useEffect(() => {
    if (!ended || nextEpisode === null || !autoplayNext) return
    if (countdown <= 0) {
      goNext()
      return
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [ended, nextEpisode, autoplayNext, countdown, goNext])

  const seekTo = useCallback((ms: number): void => {
    videoRef.current?.seek(ms / 1000)
    latest.current = { ...latest.current, positionMs: ms }
    setPositionMs(ms)
  }, [])

  const onLoad = useCallback(
    (data: OnLoadData): void => {
      const duration = Math.round(data.duration * 1000)
      setDurationMs(duration)
      latest.current = { ...latest.current, durationMs: duration }
      setAudioTracks(data.audioTracks.map(toPlayerTrack))
      setTextTracks(data.textTracks.map(toPlayerTrack))
      if (loadedFor.current === itemId) return
      loadedFor.current = itemId
      const start = resumePositionMs(saved.data ?? null, duration)
      if (start > 0) seekTo(start)
    },
    [itemId, saved.data, seekTo],
  )

  // Android reports the tracks after the load; the same preference rule applies to them.
  const onAudioTracks = useCallback((data: OnAudioTracksData): void => setAudioTracks(data.audioTracks.map(toPlayerTrack)), [])
  const onTextTracks = useCallback((data: OnTextTracksData): void => setTextTracks(data.textTracks.map(toPlayerTrack)), [])

  // The preferred languages choose the tracks once the preferences are read and the file's tracks are known; a pick in the sheet wins.
  useEffect(() => {
    const choice = applyPreferences({
      picked: pickedTracks.current,
      hydrated: prefsHydrated,
      current: { audio, text },
      audioTracks,
      textTracks,
      preferredAudio,
      preferredSubtitle,
    })
    setAudio(choice.audio)
    setText(choice.text)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the inputs; the current choice is what it replaces
  }, [prefsHydrated, audioTracks, textTracks, preferredAudio, preferredSubtitle])

  const onProgress = useCallback(
    (data: OnProgressData): void => {
      const pos = Math.round(data.currentTime * 1000)
      latest.current = { ...latest.current, positionMs: pos }
      setPositionMs(pos)
      reporter.tick(pos, latest.current.durationMs)
    },
    [reporter],
  )

  const onEnd = useCallback((): void => {
    setEnded(true)
    setControls(true)
    reporter.flush(latest.current.durationMs, latest.current.durationMs)
    void writer.markWatched(itemId, true)
  }, [itemId, reporter, writer])

  const togglePause = (): void => {
    hapticTap()
    if (ended) {
      setEnded(false)
      setCountdown(NEXT_COUNTDOWN_SECONDS)
      seekTo(0)
      setPaused(false)
      return
    }
    if (!paused) reporter.flush(latest.current.positionMs, latest.current.durationMs)
    setPaused(!paused)
  }

  const pickAudio = (index: number): void => {
    pickedTracks.current = true
    setAudio(index)
  }

  const pickText = (index: number | null): void => {
    pickedTracks.current = true
    setText(index)
  }

  const enterPip = (): void => {
    hapticTap()
    void videoRef.current?.enterPictureInPicture()
  }

  const close = (): void => {
    hapticTap()
    router.back()
  }

  if (item.isError || (item.isSuccess && (detail === null || detail.playPath === null)) || failed || !supported) {
    return (
      <View style={[styles.page, { backgroundColor: colors.mediaBlack }]}>
        <ErrorState
          title={t(supported ? 'media.player.failed' : 'media.player.unsupported')}
          onRetry={() => {
            setFailed(false)
            void item.refetch()
          }}
        />
        <CloseButton top={insets.top} onPress={close} />
      </View>
    )
  }

  const fraction = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0
  const height = detail?.file?.streams.find((s) => s.kind === 'video')?.height ?? null
  const subtitle = detail === null ? '' : detail.kind === 'episode' ? `${episodeCode(detail)} · ${detail.title}` : (detail.year?.toString() ?? '')
  // The picture waits for the saved position so the file never starts at 0 first.
  const ready = url !== null && urls.settled && !saved.isPending
  // The source is frozen once playback starts: the origin election landing late must not restart the picture.
  const [playUrl, setPlayUrl] = useState<string | null>(null)
  useEffect(() => {
    if (playUrl === null && ready) setPlayUrl(url)
  }, [playUrl, ready, url])

  return (
    <View style={[styles.page, { backgroundColor: colors.mediaBlack }]}>
      {ready && playUrl !== null ? (
        <Video
          ref={videoRef}
          source={urls.headers === undefined ? { uri: playUrl } : { uri: playUrl, headers: urls.headers }}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
          controls={false}
          paused={paused || ended}
          rate={speed}
          selectedAudioTrack={audioSelection(audio)}
          selectedTextTrack={textSelection(text)}
          onAudioTracks={onAudioTracks}
          onTextTracks={onTextTracks}
          allowsExternalPlayback
          enterPictureInPictureOnLeave={pipOnLeave(Platform.OS, paused, ended)}
          progressUpdateInterval={500}
          onLoad={onLoad}
          onProgress={onProgress}
          onEnd={onEnd}
          onError={(e: unknown) => {
            log.warn('media', 'playback failed', { itemId, error: String(e) })
            setFailed(true)
            // A failed elected origin falls back to the connected hub at once.
            urls.reportOriginFailure()
            setPlayUrl(null)
          }}
        />
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('media.player.toggleControls')}
        style={StyleSheet.absoluteFill}
        onPress={() => setControls((c) => !c)}
      />

      {controls ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.mediaBlack, 0.45) }]} pointerEvents="box-none">
          <View style={[styles.top, { paddingTop: insets.top + SPACING.md, paddingHorizontal: Math.max(insets.left, SPACING.xl) }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('media.player.close')} onPress={close} style={styles.hit}>
              <ChevronLeft size={22} color={colors.onPicture} />
            </Pressable>
            <View style={styles.titles}>
              <Text style={[styles.title, { color: colors.onPicture }]} numberOfLines={1}>
                {detail?.kind === 'episode' ? (parent.data?.title ?? detail.title) : (detail?.title ?? '')}
              </Text>
              {subtitle.length > 0 ? (
                <Text style={[styles.subtitle, { color: colors.onPicture }]} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <View style={[styles.badge, { borderColor: colors.onPicture }]}>
              <Text style={[styles.badgeText, { color: colors.onPicture }]}>
                {height !== null ? t('media.player.directHeight', { height }) : t('media.player.direct')}
              </Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t('media.player.tracks')} onPress={() => setSheetOpen(true)} style={styles.hit}>
              <Captions size={22} color={colors.onPicture} />
            </Pressable>
            {!pipAvailable(Platform.OS) ? null : (
              <Pressable accessibilityRole="button" accessibilityLabel={t('media.player.pip')} onPress={enterPip} style={styles.hit}>
                <PictureInPicture2 size={22} color={colors.onPicture} />
              </Pressable>
            )}
          </View>

          <View style={styles.centre} pointerEvents="box-none">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('media.player.back10')}
              style={styles.skip}
              onPress={() => {
                hapticTap()
                seekTo(seekTarget(latest.current.positionMs, -SEEK_STEP_MS, durationMs))
              }}
            >
              <RotateCcw size={28} color={colors.onPicture} />
              <Text style={[styles.skipText, { color: colors.onPicture }]}>10</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={paused || ended ? t('media.player.play') : t('media.player.pause')}
              style={[styles.playPause, { backgroundColor: withAlpha(colors.onPicture, 0.18) }]}
              onPress={togglePause}
            >
              {paused || ended ? <Play size={30} color={colors.onPicture} /> : <Pause size={30} color={colors.onPicture} />}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('media.player.forward10')}
              style={styles.skip}
              onPress={() => {
                hapticTap()
                seekTo(seekTarget(latest.current.positionMs, SEEK_STEP_MS, durationMs))
              }}
            >
              <RotateCw size={28} color={colors.onPicture} />
              <Text style={[styles.skipText, { color: colors.onPicture }]}>10</Text>
            </Pressable>
          </View>

          <View style={[styles.bottom, { paddingBottom: insets.bottom + SPACING.xl, paddingHorizontal: Math.max(insets.left, SPACING.xl) }]}>
            <Text style={[styles.clock, TABULAR, { color: colors.onPicture }]}>{formatClock(positionMs)}</Text>
            <Pressable
              accessibilityRole="adjustable"
              accessibilityLabel={t('media.player.seek')}
              style={styles.trackHit}
              onPress={(e) => {
                if (durationMs <= 0) return
                if (trackWidth.current > 0) seekTo(Math.round((e.nativeEvent.locationX / trackWidth.current) * durationMs))
              }}
              onLayout={(e) => {
                trackWidth.current = e.nativeEvent.layout.width
              }}
            >
              <View style={[styles.track, { backgroundColor: withAlpha(colors.onPicture, 0.25) }]}>
                <View style={{ height: 4, width: `${Math.round(fraction * 100)}%`, backgroundColor: colors.primary, borderRadius: RADIUS.sm }} />
              </View>
            </Pressable>
            <Text style={[styles.clockRight, TABULAR, { color: colors.onPicture }]}>{`-${formatClock(Math.max(0, durationMs - positionMs))}`}</Text>
          </View>
        </View>
      ) : null}

      {nextEpisode !== null && (finishedNear || ended) ? (
        <Pressable
          accessibilityRole="button"
          style={[styles.nextChip, { backgroundColor: withAlpha(colors.mediaBlack, 0.75), left: Math.max(insets.left, SPACING.xl), bottom: insets.bottom + 72 }]}
          onPress={goNext}
        >
          <SkipForward size={16} color={colors.onPicture} />
          <Text style={[styles.nextText, { color: colors.onPicture }]}>
            {ended && autoplayNext
              ? t('media.player.nextIn', { seconds: Math.max(0, countdown) })
              : t('media.player.next')}
          </Text>
        </Pressable>
      ) : null}

      {sheetOpen ? (
        <MediaTrackSheet
          audioTracks={audioTracks}
          textTracks={textTracks}
          audio={audio}
          text={text}
          speed={speed}
          onAudio={pickAudio}
          onText={pickText}
          onSpeed={setSpeed}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </View>
  )
}

function toPlayerTrack(track: { index: number; title?: string; language?: string; selected?: boolean }): PlayerTrack {
  return { index: track.index, title: track.title, language: track.language, selected: track.selected }
}

function CloseButton({ top, onPress }: { readonly top: number; readonly onPress: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('media.player.close')}
      onPress={onPress}
      style={[styles.close, { top: top + SPACING.md }]}
    >
      <ChevronLeft size={22} color={colors.onPicture} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  hit: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
  close: { position: 'absolute', left: SPACING.lg, width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  titles: { flex: 1 },
  title: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.medium },
  subtitle: { fontSize: TYPOGRAPHY.size.sm, opacity: 0.8 },
  badge: { borderWidth: 1, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, opacity: 0.85 },
  badgeText: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.bold },
  centre: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING['3xl'] },
  skip: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 13, fontWeight: TYPOGRAPHY.weight.bold, position: 'absolute' },
  playPause: { width: 72, height: 72, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  clock: { width: 52, fontSize: TYPOGRAPHY.size.sm },
  clockRight: { width: 60, fontSize: TYPOGRAPHY.size.sm, textAlign: 'right' },
  trackHit: { flex: 1, height: HIT, justifyContent: 'center' },
  track: { height: 4, borderRadius: RADIUS.sm, overflow: 'hidden' },
  nextChip: { position: 'absolute', height: HIT, paddingHorizontal: SPACING.xl, borderRadius: RADIUS.pill, flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  nextText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
