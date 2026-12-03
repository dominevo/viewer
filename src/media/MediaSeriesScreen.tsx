/**
 * MediaSeriesScreen — a series: its picture and facts, one button that plays or
 * resumes, the seasons, and the episodes of the chosen season with what the
 * caller has watched. The main button resumes the episode in progress; with none
 * it plays the first episode not yet watched.
 */
import React, { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '../components/ui/EmptyState.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { hapticTap } from '../lib/haptics.js'
import { ChevronLeft, Check, MoreHorizontal, Play } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY, withAlpha } from '../theme/tokens.js'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MediaPoster } from './components/MediaPoster.js'
import { episodeCode, formatDuration, progressFraction, remainingMs, selectPlayEntry } from './media-progress.js'
import { playHref } from './media-routes.js'
import { openingSeason, resumingEpisode } from './media-series.js'
import { episodeThumbPath, markSeason, singleOutcome, watchActions } from './media-watched.js'
import { useWatchMenu } from './use-watch-menu.js'
import type { MediaItemSummary } from './media-model.js'
import { useContinue, useEpisodes, useItem, useMediaUrls, useSeasons } from './use-media.js'

export const HERO_HEIGHT = 260
const THUMB = { width: 120, height: 68 } as const

export interface MediaSeriesScreenProps {
  readonly seriesId: string
  /** The season to open on (a Continue card of one of its episodes); else the usual choice. */
  readonly season?: number | null
}

export function MediaSeriesScreen({ seriesId, season: requestedSeason = null }: MediaSeriesScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const urls = useMediaUrls()
  const item = useItem(seriesId)
  const seasons = useSeasons(seriesId)
  const cont = useContinue()
  const resuming = cont.data === undefined ? null : resumingEpisode(cont.data, seriesId)
  const opening = useMemo(
    () => (seasons.data === undefined ? null : openingSeason(seasons.data, requestedSeason, resuming?.item ?? null)),
    [seasons.data, resuming?.item, requestedSeason],
  )
  const [picked, setPicked] = useState<number | null>(null)
  const season = picked ?? opening
  const episodes = useEpisodes(seriesId, season)
  const openingEpisodes = useEpisodes(seriesId, opening)
  const entry = useMemo(
    () =>
      resuming !== null
        ? { item: resuming.item, resume: true }
        : openingEpisodes.data === undefined
          ? null
          : selectPlayEntry(openingEpisodes.data),
    [resuming, openingEpisodes.data],
  )

  const detail = item.data
  const watchMenu = useWatchMenu()
  const seasonRow = (seasons.data ?? []).find((s) => s.seasonNumber === season)
  const seriesWatched = (seasons.data ?? []).reduce((n, s) => n + s.watchedCount, 0)
  const seriesTotal = (seasons.data ?? []).reduce((n, s) => n + s.episodeCount, 0)
  const openSeriesMenu = (): void =>
    watchMenu.open({
      title: detail?.title ?? '',
      actions: watchActions(seriesWatched, seriesTotal),
      run: async (watched) => singleOutcome(await watchMenu.markItem(seriesId, watched)),
    })
  const openSeasonMenu = (): void => {
    if (seasonRow === undefined || episodes.data === undefined) return
    const list = episodes.data
    watchMenu.open({
      title: t('media.series.season', { number: seasonRow.seasonNumber }),
      actions: watchActions(seasonRow.watchedCount, seasonRow.episodeCount),
      run: (watched) => markSeason(list, watched, watchMenu.markItem),
    })
  }
  const openEpisodeMenu = (ep: MediaItemSummary): void =>
    watchMenu.open({
      title: `${episodeCode(ep)} · ${ep.title}`,
      actions: watchActions(ep.progress?.watched === true ? 1 : 0, 1),
      run: async (watched) => singleOutcome(await watchMenu.markItem(ep.id, watched)),
    })
  const play = (target: MediaItemSummary): void => {
    hapticTap()
    router.push(playHref(target.id))
  }

  if (item.isError || (item.isSuccess && detail === null)) {
    return (
      <View style={[styles.page, { backgroundColor: colors.background }]}>
        <BackButton top={insets.top} onPress={() => router.back()} />
        <ErrorState title={t('media.series.loadFailed')} onRetry={() => void item.refetch()} />
      </View>
    )
  }

  const seasonCount = seasons.data?.length ?? 0
  const meta = [detail?.year ?? null, seasonCount > 0 ? t('media.series.seasonCount', { count: seasonCount }) : null]
    .filter((p) => p !== null)
    .join(' · ')
  const hero = urls.resolve(detail?.fanartPath ?? detail?.posterPath ?? null)

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SPACING['3xl'] }}>
        <View style={[styles.hero, { backgroundColor: colors.surface }]}>
          {hero !== null ? (
            <Image
              source={urls.headers === undefined ? { uri: hero } : { uri: hero, headers: urls.headers }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : null}
          <LinearGradient
            colors={[withAlpha(colors.background, 0), colors.background]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.heroText}>
            {detail === undefined ? (
              <SkeletonBox style={styles.titleSkeleton} />
            ) : (
              <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
                {detail?.title}
              </Text>
            )}
            {meta.length > 0 ? <Text style={[styles.meta, { color: colors.foregroundMuted }]}>{meta}</Text> : null}
          </View>
        </View>

        <View style={styles.body}>
          {entry !== null ? (
            <Pressable
              accessibilityRole="button"
              style={[styles.cta, { backgroundColor: colors.primary }]}
              onPress={() => play(entry.item)}
            >
              <Play size={18} color={colors.primaryForeground} />
              <Text style={[styles.ctaText, { color: colors.primaryForeground }]}>
                {entry.resume
                  ? t('media.series.resume', {
                      code: episodeCode(entry.item),
                      time: formatDuration(entry.item.progress === null ? 0 : remainingMs(entry.item.progress, entry.item.durationMs)),
                    })
                  : t('media.series.play', { code: episodeCode(entry.item) })}
              </Text>
            </Pressable>
          ) : null}
          {detail?.overview ? <Text style={[styles.overview, { color: colors.foregroundMuted }]}>{detail.overview}</Text> : null}

          {seasonCount > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {(seasons.data ?? []).map((s) => {
                const on = s.seasonNumber === season
                return (
                  <Pressable
                    key={s.seasonNumber}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, on ? { backgroundColor: colors.primary } : { borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => {
                      hapticTap()
                      setPicked(s.seasonNumber)
                    }}
                  >
                    <Text style={[styles.chipText, { color: on ? colors.primaryForeground : colors.foreground }]}>
                      {t('media.series.season', { number: s.seasonNumber })}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
          ) : null}
        </View>

        <View style={styles.episodes}>
          {seasonRow !== undefined ? (
            <View style={styles.seasonHead}>
              <Text style={[styles.seasonTitle, { color: colors.foregroundMuted }]}>
                {t('media.series.seasonWatched', {
                  number: seasonRow.seasonNumber,
                  watched: seasonRow.watchedCount,
                  total: seasonRow.episodeCount,
                })}
              </Text>
              {episodes.data !== undefined ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('media.watch.seasonMenu', { number: seasonRow.seasonNumber })}
                  hitSlop={SPACING.md}
                  style={styles.menuButton}
                  onPress={openSeasonMenu}
                >
                  <MoreHorizontal size={20} color={colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          {episodes.isError ? (
            <ErrorState title={t('media.series.episodesFailed')} onRetry={() => void episodes.refetch()} fill={false} />
          ) : episodes.data === undefined ? (
            <SkeletonBox style={styles.episodeSkeleton} />
          ) : (
            episodes.data.map((ep) => (
              <EpisodeRow
                key={ep.id}
                episode={ep}
                onPlay={play}
                onMenu={openEpisodeMenu}
                thumb={urls.resolve(episodeThumbPath(ep, detail))}
                headers={urls.headers}
              />
            ))
          )}
        </View>
      </ScrollView>
      <BackButton top={insets.top} onPress={() => router.back()} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('media.watch.seriesMenu')}
        onPress={openSeriesMenu}
        style={[styles.menu, { top: insets.top + SPACING.md, backgroundColor: withAlpha(colors.background, 0.6) }]}
      >
        <MoreHorizontal size={22} color={colors.foreground} />
      </Pressable>
      {watchMenu.sheet}
    </View>
  )
}

interface EpisodeRowProps {
  readonly episode: MediaItemSummary & { readonly overview?: string | null }
  readonly thumb: string | null
  readonly headers: Record<string, string> | undefined
  readonly onPlay: (episode: MediaItemSummary) => void
  readonly onMenu: (episode: MediaItemSummary) => void
}

function EpisodeRow({ episode, thumb, headers, onPlay, onMenu }: EpisodeRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const progress = episode.progress
  const watched = progress?.watched === true
  const fraction = progressFraction(progress, episode.durationMs)
  const parts: string[] = []
  if (episode.durationMs !== null) parts.push(formatDuration(episode.durationMs))
  if (!episode.playable) parts.push(t('media.series.unavailable'))
  else if (watched) parts.push(t('media.series.watched'))
  else if (progress !== null && fraction > 0)
    parts.push(t('media.series.left', { time: formatDuration(remainingMs(progress, episode.durationMs)) }))
  return (
    <View style={[styles.row, { borderBottomColor: colors.borderSubtle }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !episode.playable }}
        disabled={!episode.playable}
        style={[styles.rowMain, { opacity: episode.playable ? 1 : 0.5 }]}
        onPress={() => onPlay(episode)}
        onLongPress={() => onMenu(episode)}
      >
        <MediaPoster uri={thumb} headers={headers} width={THUMB.width} height={THUMB.height} progress={fraction} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={1}>
            {`${episode.episodeNumber ?? ''} · ${episode.title}`}
          </Text>
          <Text style={[styles.rowMeta, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {parts.join(' · ')}
          </Text>
          {episode.overview !== undefined && episode.overview !== null && episode.overview.length > 0 ? (
            <Text style={[styles.rowOverview, { color: colors.foregroundMuted }]} numberOfLines={2}>
              {episode.overview}
            </Text>
          ) : null}
        </View>
        {watched ? <Check size={18} color={colors.success} /> : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('media.watch.episodeMenu')}
        hitSlop={SPACING.sm}
        style={styles.menuButton}
        onPress={() => onMenu(episode)}
      >
        <MoreHorizontal size={20} color={colors.foregroundMuted} />
      </Pressable>
    </View>
  )
}

function BackButton({ top, onPress }: { readonly top: number; readonly onPress: () => void }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('common.back')}
      onPress={onPress}
      style={[styles.back, { top: top + SPACING.md, backgroundColor: withAlpha(colors.background, 0.6) }]}
    >
      <ChevronLeft size={22} color={colors.foreground} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  hero: { height: HERO_HEIGHT, justifyContent: 'flex-end' },
  heroText: { paddingHorizontal: SCREEN_GUTTER, paddingBottom: SPACING.lg, gap: SPACING.md },
  title: { fontSize: 26, fontWeight: TYPOGRAPHY.weight.bold },
  titleSkeleton: { height: 30, width: 220 },
  meta: { fontSize: 13 },
  body: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.lg, gap: SPACING.lg },
  cta: { height: 48, borderRadius: RADIUS.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  ctaText: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  overview: { fontSize: TYPOGRAPHY.size.md, lineHeight: 20 },
  rowOverview: { fontSize: TYPOGRAPHY.size.sm },
  chips: { gap: SPACING.md },
  chip: { height: 36, paddingHorizontal: SPACING.xl, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  episodes: { paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.lg },
  episodeSkeleton: { height: 68 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  rowText: { flex: 1, gap: SPACING.sm },
  rowTitle: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  rowMeta: { fontSize: TYPOGRAPHY.size.sm },
  menu: {
    position: 'absolute',
    right: SPACING.lg,
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  seasonHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seasonTitle: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  back: {
    position: 'absolute',
    left: SPACING.lg,
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
