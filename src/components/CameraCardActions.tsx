import React from 'react'
import type { GestureResponderEvent } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Heart, Lightbulb, PictureInPicture2 } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { GlassActionBar, type GlassActionBarItem } from './ui/GlassActionBar.js'
import { CARD_ACTION_GLYPH } from './camera-card-metrics.js'

interface CameraCardActionsProps {
  readonly isFavourite: boolean
  readonly onToggleFavourite: () => void
  readonly onOpenOverlay: () => void
  readonly onOpenControls: () => void
}

/**
 * Every action of a camera card in ONE tonal bar (planning#1197) — the favourite heart, the
 * movable window, the controls. The bar itself is `GlassActionBar`, shared with the camera
 * detail's top bar (planning#1219).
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
  const items: readonly GlassActionBarItem[] = [
    {
      id: 'favourite',
      icon: Heart,
      label: isFavourite
        ? t('v2.cameras.unfavourite', 'Remove from favourites')
        : t('v2.cameras.favourite', 'Add to favourites'),
      active: isFavourite,
      testID: 'camera-card-favourite',
      onPress: (e) => swallow(e, onToggleFavourite),
      // FILLED when starred: a heart that only changes colour is a state two
      // operators read differently in bright sun.
      glyph: (
        <Heart
          size={CARD_ACTION_GLYPH}
          color={isFavourite ? colors.favourite : colors.foreground}
          fill={isFavourite ? colors.favourite : 'transparent'}
        />
      ),
    },
    {
      id: 'overlay',
      icon: PictureInPicture2,
      label: t('v2.cameras.overlayA11y'),
      testID: 'camera-card-overlay',
      onPress: (e) => swallow(e, onOpenOverlay),
    },
    {
      id: 'controls',
      icon: Lightbulb,
      label: t('v2.cameras.controlsA11y'),
      testID: 'camera-card-controls',
      onPress: (e) => swallow(e, onOpenControls),
    },
  ]
  // `bar`: the darker wash a pill wears over video, so glyphs keep contrast over a bright frame.
  return <GlassActionBar items={items} variant="bar" testID="camera-card-actions" />
}
