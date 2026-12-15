/**
 * The grip on the divider between the Wall and its timeline panel
 * (planning#1258): drag to resize the panel — its width beside the wall
 * (`wide`), its height under it (`stack`). It only reports sizes; the screen
 * clamps and stores them.
 *
 * Sits INSIDE the wall's slot, on the edge that touches the panel, so it never
 * needs to overflow its parent.
 */
import React, { useMemo, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS } from '../../theme/tokens.js'

const HIT = 24
const GRIP_LONG = 40
const GRIP_SHORT = 4
const KEY_STEP = 48

export interface WallPanelResizeHandleProps {
  /** `wide`: a vertical divider (width resizes). `stack`: a horizontal one (height resizes). */
  readonly axis: 'wide' | 'stack'
  /** The panel's current size on that axis. */
  readonly size: number
  /** `final` is true on release — the moment to persist. */
  readonly onResize: (size: number, final: boolean) => void
}

export function WallPanelResizeHandle({ axis, size, onResize }: WallPanelResizeHandleProps) {
  const { t } = useTranslation()
  const { colors } = useTheme()
  // The gesture object must stay the same through a drag: `size` and the
  // callback move on every update, so they are read through refs.
  const sizeRef = useRef(size)
  sizeRef.current = size
  const resizeRef = useRef(onResize)
  resizeRef.current = onResize
  const start = useRef(size)
  const vertical = axis === 'wide'

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onBegin(() => {
          start.current = sizeRef.current
        })
        .onUpdate((e) => resizeRef.current(start.current - (vertical ? e.translationX : e.translationY), false))
        .onEnd((e) => resizeRef.current(start.current - (vertical ? e.translationX : e.translationY), true)),
    [vertical],
  )

  return (
    <GestureDetector gesture={pan}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('v2.gridView.resizePanel')}
        accessibilityActions={[
          { name: 'increment', label: t('v2.gridView.panelLarger') },
          { name: 'decrement', label: t('v2.gridView.panelSmaller') },
        ]}
        onAccessibilityAction={(e) => onResize(size + (e.nativeEvent.actionName === 'increment' ? KEY_STEP : -KEY_STEP), true)}
        style={vertical ? styles.vertical : styles.horizontal}
      >
        <View
          style={[
            vertical ? styles.gripV : styles.gripH,
            { backgroundColor: colors.foregroundMuted },
          ]}
        />
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  vertical: { position: 'absolute', top: 0, bottom: 0, right: 0, width: HIT, alignItems: 'center', justifyContent: 'center' },
  horizontal: { position: 'absolute', left: 0, right: 0, bottom: 0, height: HIT, alignItems: 'center', justifyContent: 'center' },
  gripV: { width: GRIP_SHORT, height: GRIP_LONG, borderRadius: RADIUS.sm },
  gripH: { width: GRIP_LONG, height: GRIP_SHORT, borderRadius: RADIUS.sm },
})
