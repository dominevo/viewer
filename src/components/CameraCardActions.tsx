import React from 'react'
import { StyleSheet, type GestureResponderEvent } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Heart, Lightbulb, PictureInPicture2 } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { GlassPressable } from './ui/GlassButton.js'
import { GlassSurface } from './ui/GlassSurface.js'
import {
  CARD_ACTION_BAR_HEIGHT,
  CARD_ACTION_GLYPH,
  CARD_ACTION_SLOP,
  CARD_ACTION_WIDTH,
} from './camera-card-metrics.js'

interface CameraCardActionsProps {
  readonly isFavourite: boolean
  readonly onToggleFavourite: () => void
  readonly onOpenOverlay: () => void
  readonly onOpenControls: () => void
}

/**
 * Every action of a camera card in ONE tonal bar (planning#1197) — the favourite heart, the
 * movable window, the controls — the family of the timeline's floating Filters / Clips bar:
 * one glass surface, bare glyphs, even spacing, not a disc per button.
 *
 * Nested inside the card's own navigate-`Pressable`: a tap here must not also open the camera,
 * hence `stopPropagation` on every action.
 */
export function CameraCardActions({
  isFavourite,
  onToggleFavourite,
  onOpenOverlay,
  onOpenControls,
}: CameraCardActionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const swallow = (event: GestureResponderEvent, act: () => void): void => {
    event.stopPropagation()
    act()
  }
  return (
    <GlassSurface shadow={false} contentStyle={styles.row} testID="camera-card-actions">
      <GlassPressable
        label={
          isFavourite
            ? t('v2.cameras.unfavourite', 'Remove from favourites')
            : t('v2.cameras.favourite', 'Add to favourites')
        }
        selected={isFavourite}
        testID="camera-card-favourite"
        hitSlop={CARD_ACTION_SLOP}
        style={styles.segment}
        onPress={(e) => swallow(e, onToggleFavourite)}
      >
        {/* FILLED when starred: a heart that only changes colour is a state two
            operators read differently in bright sun. */}
        <Heart
          size={CARD_ACTION_GLYPH}
          color={isFavourite ? colors.favourite : colors.foreground}
          fill={isFavourite ? colors.favourite : 'transparent'}
        />
      </GlassPressable>
      <GlassPressable
        label={t('v2.cameras.overlayA11y')}
        testID="camera-card-overlay"
        hitSlop={CARD_ACTION_SLOP}
        style={styles.segment}
        onPress={(e) => swallow(e, onOpenOverlay)}
      >
        <PictureInPicture2 size={CARD_ACTION_GLYPH} color={colors.foreground} />
      </GlassPressable>
      <GlassPressable
        label={t('v2.cameras.controlsA11y')}
        testID="camera-card-controls"
        hitSlop={CARD_ACTION_SLOP}
        style={styles.segment}
        onPress={(e) => swallow(e, onOpenControls)}
      >
        <Lightbulb size={CARD_ACTION_GLYPH} color={colors.foreground} />
      </GlassPressable>
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: CARD_ACTION_BAR_HEIGHT,
    paddingHorizontal: SPACING.sm,
  },
  segment: {
    width: CARD_ACTION_WIDTH,
    height: CARD_ACTION_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
