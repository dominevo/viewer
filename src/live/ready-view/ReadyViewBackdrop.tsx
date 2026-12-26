/**
 * ReadyViewBackdrop — the camera page's background, with a hole where the picture is (planning#1368).
 *
 * Drawn in place of the background colour while the ready live view shows through. The hole wears the picture box's own
 * style, so it grows and narrows with it.
 */
import React from 'react'
import { StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'

import type { AnimatedViewStyle, ReadyViewPlacement } from './ready-view-placement.js'

export interface ReadyViewBackdropProps {
  readonly boxStyle: AnimatedViewStyle
  readonly at: ReadyViewPlacement['at']
  readonly boxFillsWindow: boolean
  readonly color: string
}

export function ReadyViewBackdrop({ boxStyle, at, boxFillsWindow, color }: ReadyViewBackdropProps): React.JSX.Element {
  const paint = { backgroundColor: color }
  if (boxFillsWindow) {
    // The box takes the window less the side drawer: what is left of it is painted.
    return (
      <View pointerEvents="none" testID="ready-view-backdrop" style={StyleSheet.absoluteFill}>
        <Animated.View style={[boxStyle, styles.hole]}>
          <View style={[styles.beside, paint]} />
        </Animated.View>
      </View>
    )
  }
  // Not measured yet: the player's cover is still opaque over the whole box.
  if (at === null) return <View pointerEvents="none" testID="ready-view-backdrop" style={[StyleSheet.absoluteFill, paint]} />
  return (
    <View pointerEvents="none" testID="ready-view-backdrop" style={StyleSheet.absoluteFill}>
      <View style={[{ height: at.top }, paint]} />
      <View style={styles.row}>
        <View style={[{ width: at.left }, paint]} />
        <Animated.View style={[boxStyle, styles.hole, styles.shrinks]} />
        <View style={[styles.rest, paint]} />
      </View>
      <View style={[styles.rest, paint]} />
    </View>
  )
}

const styles = StyleSheet.create({
  hole: { backgroundColor: 'transparent', overflow: 'visible' },
  /** A box as wide as the page leaves nothing to the strip beside it. */
  shrinks: { flexShrink: 1 },
  row: { flexDirection: 'row' },
  rest: { flex: 1 },
  beside: { position: 'absolute', left: '100%', top: 0, bottom: 0, width: '100%' },
})
