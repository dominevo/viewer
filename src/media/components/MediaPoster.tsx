/**
 * MediaPoster — one picture of the media surface: a poster or a still, with an
 * optional watched-progress bar along its foot and an optional corner badge.
 * The data plane is authenticated, so the credential rides on the image source.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface MediaPosterProps {
  readonly uri: string | null
  readonly headers: Record<string, string> | undefined
  readonly width: number
  readonly height: number
  /** 0..1; omitted draws no bar. */
  readonly progress?: number
  /** A short label in the top-left corner ("New"). */
  readonly badge?: string
  /** A short label in the bottom-right corner ("16m left"). */
  readonly caption?: string
}

export const MediaPoster = React.memo(function MediaPoster({
  uri,
  headers,
  width,
  height,
  progress,
  badge,
  caption,
}: MediaPosterProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={[styles.box, { width, height, backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      {uri !== null ? (
        <Image
          source={headers === undefined ? { uri } : { uri, headers }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={120}
          recyclingKey={uri}
        />
      ) : null}
      {badge !== undefined ? (
        <View style={[styles.badge, { backgroundColor: colors.primary }]}>
          <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>{badge}</Text>
        </View>
      ) : null}
      {caption !== undefined ? (
        <View style={[styles.caption, { backgroundColor: colors.mediaBlack }]}>
          <Text style={[styles.captionText, { color: colors.onPicture }]}>{caption}</Text>
        </View>
      ) : null}
      {progress !== undefined && progress > 0 ? (
        <View style={[styles.track, { backgroundColor: colors.border }]}>
          <View style={{ height: 4, width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary }} />
        </View>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  box: { borderRadius: RADIUS.xl, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  badge: { position: 'absolute', top: SPACING.md, left: SPACING.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.sm },
  badgeText: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.bold },
  caption: { position: 'absolute', right: SPACING.md, bottom: SPACING.lg, paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.sm, opacity: 0.85 },
  captionText: { fontSize: TYPOGRAPHY.size.sm },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 },
})
