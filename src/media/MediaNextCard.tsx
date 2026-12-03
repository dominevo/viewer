/**
 * MediaNextCard — the card of the next episode in the credits: its still, the
 * "S1E4 · title" line and, in the last seconds, the countdown. The video keeps
 * playing behind it; a tap plays the next episode now, the X dismisses it.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { X } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TABULAR, TYPOGRAPHY, withAlpha } from '../theme/tokens.js'
import { MediaPoster } from './components/MediaPoster.js'

const THUMB = { width: 112, height: 63 } as const
const HIT = 44

export interface MediaNextCardProps {
  /** "S1E4 · title". */
  readonly label: string
  readonly thumb: string | null
  readonly headers: Record<string, string> | undefined
  /** Seconds to the automatic start; null shows no countdown (autoplay off or not yet). */
  readonly seconds: number | null
  readonly bottom: number
  readonly right: number
  readonly onPlay: () => void
  readonly onDismiss: () => void
}

export function MediaNextCard({ label, thumb, headers, seconds, bottom, right, onPlay, onDismiss }: MediaNextCardProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  return (
    <View
      style={[
        styles.card,
        {
          bottom,
          right,
          backgroundColor: withAlpha(colors.mediaBlack, 0.8),
          borderColor: withAlpha(colors.onPicture, 0.2),
        },
      ]}
      testID="media-next-card"
    >
      <Pressable accessibilityRole="button" accessibilityLabel={t('media.player.playNextNow')} style={styles.main} onPress={onPlay}>
        <MediaPoster uri={thumb} headers={headers} width={THUMB.width} height={THUMB.height} />
        <View style={styles.text}>
          <Text style={[styles.heading, { color: colors.onPicture }]} numberOfLines={1}>
            {seconds === null ? t('media.player.next') : t('media.player.nextIn', { seconds })}
          </Text>
          <Text style={[styles.label, TABULAR, { color: colors.onPicture }]} numberOfLines={2}>
            {label}
          </Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('media.player.dismissNext')} onPress={onDismiss} style={styles.dismiss}>
        <X size={18} color={colors.onPicture} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    maxWidth: 320,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: RADIUS.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: SPACING.md,
  },
  main: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.lg,
  },
  text: { flexShrink: 1, gap: SPACING.xs },
  heading: {
    fontSize: TYPOGRAPHY.size.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    textTransform: 'uppercase',
  },
  label: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  dismiss: {
    width: HIT,
    height: HIT,
    marginTop: -SPACING.md,
    marginRight: -SPACING.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
