/**
 * MediaSeriesInfoSheet — everything the hub says about a series, in a
 * full-height sheet: title, year and seasons, how much is watched, and the
 * whole overview. Dragging the sheet down closes it.
 */
import React from 'react'
import { ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SheetHeader } from '../../components/ui/SheetHeader.js'
import { SheetModal } from '../../components/ui/SheetModal.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface MediaSeriesInfo {
  readonly title: string
  /** Year and season count, already joined. */
  readonly meta: string
  readonly overview: string | null
  readonly watched: number
  readonly total: number
}

export interface MediaSeriesInfoSheetProps {
  /** `null` closes the sheet. */
  readonly info: MediaSeriesInfo | null
  readonly onClose: () => void
}

export function MediaSeriesInfoSheet({ info, onClose }: MediaSeriesInfoSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return (
    <SheetModal
      visible={info !== null}
      onClose={onClose}
      testID="media-series-info-sheet"
      sheetStyle={[
        styles.sheet,
        {
          backgroundColor: colors.backgroundElevated,
          height: height - insets.top - SPACING.xl,
          paddingBottom: insets.bottom + SPACING.lg,
        },
      ]}
    >
      <SheetHeader title={t('media.series.info')} onClose={onClose} />
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[styles.title, { color: colors.foreground }]} accessibilityRole="header">
          {info?.title ?? ''}
        </Text>
        {info !== null && info.meta.length > 0 ? <Text style={[styles.meta, { color: colors.foregroundMuted }]}>{info.meta}</Text> : null}
        {info !== null && info.total > 0 ? (
          <Text style={[styles.meta, { color: colors.foregroundMuted }]}>
            {t('media.series.episodesWatched', {
              watched: info.watched,
              total: info.total,
            })}
          </Text>
        ) : null}
        <Text
          style={[
            styles.overview,
            {
              color: info?.overview ? colors.foreground : colors.foregroundMuted,
            },
          ]}
        >
          {info?.overview ? info.overview : t('media.series.noOverview')}
        </Text>
      </ScrollView>
    </SheetModal>
  )
}

const styles = StyleSheet.create({
  sheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    paddingTop: SPACING.md,
    paddingHorizontal: SPACING.xl,
  },
  body: { gap: SPACING.md, paddingTop: SPACING.lg },
  title: { fontSize: 24, fontWeight: TYPOGRAPHY.weight.bold },
  meta: { fontSize: TYPOGRAPHY.size.md },
  overview: { fontSize: TYPOGRAPHY.size.md, lineHeight: 22 },
})
