/**
 * use-picture-zoomed: is the picture zoomed in, as a React value (planning#1734). While it is, the camera page draws
 * nothing over it. Follows the live pinch, not the committed scale: what covers the picture goes as the fingers open.
 */
import { useState } from 'react'
import { runOnJS, useAnimatedReaction, type SharedValue } from 'react-native-reanimated'

/** Above it the picture counts as zoomed. A pinch that comes back to 1x may rest a hair above it. */
export const PICTURE_ZOOMED_FROM = 1.02

export function isPictureZoomed(scale: number): boolean {
  'worklet'
  return scale > PICTURE_ZOOMED_FROM
}

export function usePictureZoomed(scale: SharedValue<number>): boolean {
  const [zoomed, setZoomed] = useState(false)
  useAnimatedReaction(
    () => isPictureZoomed(scale.value),
    (now, before) => {
      if (now !== before) runOnJS(setZoomed)(now)
    },
  )
  return zoomed
}
