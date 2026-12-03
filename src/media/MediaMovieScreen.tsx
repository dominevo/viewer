/**
 * MediaMovieScreen — a movie: its picture and facts, one button that plays or
 * resumes, the overview and how far it was watched. The sibling of the series
 * page, with the same hero, button and watched menu.
 */
import React, { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '../components/ui/EmptyState.js'
import { SkeletonBox } from '../components/ui/SkeletonBox.js'
import { hapticTap } from '../lib/haptics.js'
import { ChevronLeft, MoreHorizontal, Play } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SCREEN_GUTTER, SPACING, TYPOGRAPHY, withAlpha } from '../theme/tokens.js'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { formatClock, formatDuration, movieEntry, progressFraction } from './media-progress.js'
import { playHref } from './media-routes.js'
import { singleOutcome, watchActions } from './media-watched.js'
import { MediaCastRow } from './components/MediaCastRow.js'
import { MediaSeriesInfoSheet } from './components/MediaSeriesInfoSheet.js'
import { MediaWatchlistButton } from './components/MediaWatchlistButton.js'
import { detailFacts } from './media-watchlist.js'
import { useWatchMenu } from './use-watch-menu.js'
import { useItem, useItemDetails, useMediaUrls, useProgress, useSetWatchlisted } from './use-media.js'

const HERO_HEIGHT = 260

export interface MediaMovieScreenProps {
  readonly movieId: string
}

export function MediaMovieScreen({ movieId }: MediaMovieScreenProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const urls = useMediaUrls()
  const item = useItem(movieId)
  const saved = useProgress(movieId)
  const watchMenu = useWatchMenu()
  const details = useItemDetails(movieId)
  const setWatchlisted = useSetWatchlisted()
  const [infoOpen, setInfoOpen] = useState(false)

  const detail = item.data
  const progress = saved.data ?? null
  const durationMs = detail?.durationMs ?? null
  const entry = movieEntry(progress, durationMs)
  const watched = progress?.watched === true
  const fraction = progressFraction(progress, durationMs)
  const play = (): void => {
    hapticTap()
    router.push(playHref(movieId))
  }
  const openMenu = (): void =>
    watchMenu.open({
      title: detail?.title ?? '',
      actions: watchActions(watched ? 1 : 0, 1),
      run: async (next) => singleOutcome(await watchMenu.markItem(movieId, next)),
      watchlist:
        detail === undefined || detail === null ? null : { itemId: movieId, kind: 'movie', on: detail.watchlisted === true },
    })

  if (item.isError || (item.isSuccess && detail === null)) {
    return (
      <View style={[styles.page, { backgroundColor: colors.background }]}>
        <BackButton top={insets.top} onPress={() => router.back()} />
        <ErrorState title={t('media.movie.loadFailed')} onRetry={() => void item.refetch()} />
      </View>
    )
  }

  const meta = [
    detail?.year ?? null,
    durationMs !== null ? formatDuration(durationMs) : null,
    watched ? t('media.movie.watched') : null,
  ]
    .filter((p) => p !== null)
    .join(' · ')
  const hero = urls.resolve(detail?.fanartPath ?? detail?.posterPath ?? null)

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SPACING['3xl'] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('media.movie.info')}
          disabled={detail === undefined || detail === null}
          onPress={() => setInfoOpen(true)}
          style={[styles.hero, { backgroundColor: colors.surface }]}
        >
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
        </Pressable>

        <View style={styles.body}>
          <View style={styles.ctaRow}>
            {detail !== undefined && detail !== null ? (
              detail.playable && saved.isPending ? null : detail.playable ? (
                <Pressable accessibilityRole="button" style={[styles.cta, styles.ctaMain, { backgroundColor: colors.primary }]} onPress={play}>
                  <Play size={18} color={colors.primaryForeground} />
                  <Text style={[styles.ctaText, { color: colors.primaryForeground }]}>
                    {entry.resume ? t('media.movie.resume', { time: formatClock(entry.positionMs) }) : t('media.movie.play')}
                  </Text>
                </Pressable>
              ) : (
                <Text style={[styles.meta, { color: colors.foregroundMuted }]}>{t('media.movie.unavailable')}</Text>
              )
            ) : null}
            {detail === undefined || (detail !== null && saved.isPending) ? <SkeletonBox style={styles.cta} /> : null}
            {detail !== undefined && detail !== null ? (
              <MediaWatchlistButton on={detail.watchlisted === true} onToggle={(next) => void setWatchlisted(movieId, next)} />
            ) : null}
          </View>
          {fraction > 0 && !watched ? (
            <View style={[styles.track, { backgroundColor: colors.border }]}>
              <View style={[styles.fill, { backgroundColor: colors.primary, width: `${Math.round(fraction * 100)}%` }]} />
            </View>
          ) : null}
          {detail?.overview ? <Text style={[styles.overview, { color: colors.foregroundMuted }]}>{detail.overview}</Text> : null}
          <MediaCastRow details={details.data} resolve={urls.resolve} headers={urls.headers} />
        </View>
      </ScrollView>
      <BackButton top={insets.top} onPress={() => router.back()} />
      {detail !== undefined && detail !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('media.movie.menu')}
          onPress={openMenu}
          style={[styles.menu, { top: insets.top + SPACING.md, backgroundColor: withAlpha(colors.background, 0.6) }]}
        >
          <MoreHorizontal size={22} color={colors.foreground} />
        </Pressable>
      ) : null}
      <MediaSeriesInfoSheet
        heading={t('media.movie.info')}
        info={
          infoOpen && detail !== undefined && detail !== null
            ? { title: detail.title, meta, overview: detail.overview ?? null, watched: 0, total: 0, facts: detailFacts(details.data) }
            : null
        }
        onClose={() => setInfoOpen(false)}
      />
      {watchMenu.sheet}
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
  ctaRow: { flexDirection: 'row', gap: SPACING.md },
  ctaMain: { flex: 1 },
  ctaText: { fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
  track: { height: 4, borderRadius: RADIUS.pill, overflow: 'hidden' },
  fill: { height: 4 },
  overview: { fontSize: TYPOGRAPHY.size.md, lineHeight: 20 },
  menu: {
    position: 'absolute',
    right: SPACING.lg,
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
