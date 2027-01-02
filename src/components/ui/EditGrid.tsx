/**
 * EditGrid — tiles a person arranges: a tile is carried after a held press and stretched from the corner of the chosen one.
 * The grid holds the gesture and nothing else: it says how far the finger went, in points, and the caller decides where
 * that lands and hands back new boxes (and a `ghost`, the place a release would give). While it edits no tile acts: a tap
 * chooses one and what is drawn inside takes no touch. The page under it still scrolls, since a carry starts only from a
 * held press, and stands still during one. A screen reader and a keyboard move and stretch by whole steps.
 * In a browser the tile lets a vertical swipe through to the page (`pan-y`) and refuses the finger's moves only while it
 * is carried; a gesture the system takes away drops nothing, and a grid that goes away mid-gesture frees the page.
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent, type ViewProps, type ViewStyle } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'

import { hapticDetent, hapticTap } from '../../lib/haptics.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, withAlpha } from '../../theme/tokens.js'
import { beginControlDrag, endControlDrag } from './control-drag-lock.js'
import { EDIT_GRID_ACTIONS, stepOfAction, stepOfKey, type EditGridStep } from './edit-grid-model.js'

export type { EditGridStep } from './edit-grid-model.js'

/** A box of the grid, in points from its top left corner. */
export interface EditGridBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface EditGridItem extends EditGridBox {
  readonly id: string
  /** What the tile is, for a screen reader. */
  readonly label: string
  /** False: it has one size, and no corner to stretch. */
  readonly resizable?: boolean
}

/** How far the finger went since it took the tile, in points. */
export interface EditGridOffset {
  readonly dx: number
  readonly dy: number
}

export interface EditGridProps {
  readonly height: number
  readonly items: readonly EditGridItem[]
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
  /** Each move of a carry or a stretch, and `null` when it is over, released or not. For the caller's `ghost`. */
  readonly onHover?: (id: string, kind: EditGridStep['kind'], offset: EditGridOffset | null) => void
  /** The tile was let go `offset` from where it stood. */
  readonly onDrop: (id: string, offset: EditGridOffset) => void
  /** The corner was let go `offset` from where it stood. */
  readonly onResize: (id: string, offset: EditGridOffset) => void
  /** One whole step, asked without a drag: a screen reader's action, or an arrow key (with Shift it stretches). */
  readonly onStep: (id: string, step: EditGridStep) => void
  /** Where a release would put what is held. */
  readonly ghost?: EditGridBox | null
  readonly renderItem: (id: string) => React.ReactNode
  readonly testID?: string
}

/** ms a press is held before it carries: shorter would take the scroll of the page. */
export const EDIT_GRID_HOLD_MS = 300
const HANDLE = 22
const HANDLE_HIT = 44
const SETTLE_MS = 140

export function EditGrid({ height, items, selectedId, onSelect, onHover, onDrop, onResize, onStep, ghost, renderItem, testID }: EditGridProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View testID={testID} style={{ height }}>
      {ghost === null || ghost === undefined ? null : (
        <View
          testID={testID === undefined ? undefined : `${testID}-ghost`}
          pointerEvents="none"
          style={[styles.ghost, ghost, { borderColor: colors.primary, backgroundColor: withAlpha(colors.primary, 0.12) }]}
        />
      )}
      {items.map((item) => (
        <EditGridTile
          key={item.id}
          item={item}
          selected={item.id === selectedId}
          onSelect={onSelect}
          onHover={onHover}
          onDrop={onDrop}
          onResize={onResize}
          onStep={onStep}
          testID={testID}
        >
          {renderItem(item.id)}
        </EditGridTile>
      ))}
    </View>
  )
}

interface EditGridTileProps extends Pick<EditGridProps, 'onSelect' | 'onHover' | 'onDrop' | 'onResize' | 'onStep' | 'testID'> {
  readonly item: EditGridItem
  readonly selected: boolean
  readonly children: React.ReactNode
}

type KeyEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0]

function EditGridTile({ item, selected, onSelect, onHover, onDrop, onResize, onStep, testID, children }: EditGridTileProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { id, label, resizable = true } = item
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const lifted = useSharedValue(0)
  // The gesture objects stay the same through a drag: what they call is read through a ref.
  const latest = useRef({ id, onHover, onDrop, onResize })
  useEffect(() => {
    latest.current = { id, onHover, onDrop, onResize }
  })
  const held = useRef(false)
  // A tile that goes away while it is held (its dashboard was left, or redrawn without it) still frees the page.
  useEffect(
    () => () => {
      if (!held.current) return
      held.current = false
      endControlDrag()
    },
    [],
  )
  // A browser scrolls the page under a finger it was allowed to follow, and takes the gesture away as it does: while a
  // tile is carried its moves are refused, and a held press opens no menu.
  const cover = useCallback((node: unknown): (() => void) | undefined => {
    if (Platform.OS !== 'web' || !(node instanceof HTMLElement)) return undefined
    const element: HTMLElement = node
    const onTouchMove = (event: Event): void => {
      if (held.current && event.cancelable) event.preventDefault()
    }
    const onContextMenu = (event: Event): void => event.preventDefault()
    element.addEventListener('touchmove', onTouchMove, { passive: false })
    element.addEventListener('contextmenu', onContextMenu)
    return () => {
      element.removeEventListener('touchmove', onTouchMove)
      element.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  const gestures = useMemo(() => {
    const begin = (): void => {
      held.current = true
      beginControlDrag()
    }
    const end = (kind: EditGridStep['kind']): void => {
      if (!held.current) return
      held.current = false
      endControlDrag()
      latest.current.onHover?.(latest.current.id, kind, null)
    }
    const carry = Gesture.Pan()
      .runOnJS(true)
      .activateAfterLongPress(EDIT_GRID_HOLD_MS)
      .onStart(() => {
        begin()
        hapticTap()
        lifted.value = withTiming(1, { duration: SETTLE_MS })
      })
      .onUpdate((event) => {
        tx.value = event.translationX
        ty.value = event.translationY
        latest.current.onHover?.(latest.current.id, 'move', { dx: event.translationX, dy: event.translationY })
      })
      .onEnd((event, success) => {
        // Taken away (a call, the system's own gesture): nothing was let go.
        if (!success) return
        hapticDetent()
        latest.current.onDrop(latest.current.id, { dx: event.translationX, dy: event.translationY })
      })
      .onFinalize(() => {
        // The caller has given the new box by now, or none: the tile is drawn where it stands.
        tx.value = 0
        ty.value = 0
        lifted.value = withTiming(0, { duration: SETTLE_MS })
        end('move')
      })
    const stretch = Gesture.Pan()
      .runOnJS(true)
      .onStart(begin)
      .onUpdate((event) => latest.current.onHover?.(latest.current.id, 'resize', { dx: event.translationX, dy: event.translationY }))
      .onEnd((event, success) => {
        if (!success) return
        hapticDetent()
        latest.current.onResize(latest.current.id, { dx: event.translationX, dy: event.translationY })
      })
      .onFinalize(() => end('resize'))
    return { carry, stretch }
  }, [tx, ty, lifted])

  const floating = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: 1 + 0.03 * lifted.value }],
    zIndex: lifted.value > 0 ? 2 : 0,
    opacity: 1 - 0.1 * lifted.value,
  }))

  const actions = EDIT_GRID_ACTIONS.filter((one) => resizable || one.kind === 'move').map(({ name, key }) => ({ name, label: t(key) }))
  const onAccessibilityAction = (event: AccessibilityActionEvent): void => {
    const { actionName } = event.nativeEvent
    if (actionName === 'activate') return onSelect(id)
    const step = stepOfAction(actionName)
    if (step !== null && (resizable || step.kind === 'move')) onStep(id, step)
  }
  const onKeyDown = (event: KeyEvent): void => {
    const step = stepOfKey(event.nativeEvent.key, event.nativeEvent.shiftKey === true)
    if (step === null || (!resizable && step.kind === 'resize')) return
    event.preventDefault()
    onStep(id, step)
  }
  const box: ViewStyle = { left: item.left, top: item.top, width: item.width, height: item.height }
  const tileID = testID === undefined ? undefined : `${testID}-${id}`
  return (
    <Animated.View style={[styles.tile, box, floating]}>
      {/* `pan-y`: in a browser a swipe on a tile still scrolls the page; the library's default would refuse it. */}
      <GestureDetector gesture={gestures.carry} touchAction="pan-y">
        <View style={StyleSheet.absoluteFill}>
          {/* What is drawn takes no touch and is not read: while it is arranged a tile commands nothing. */}
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
            {children}
          </View>
          <Pressable
            ref={cover}
            testID={tileID}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={t('v2.kit.editGrid.hint')}
            accessibilityState={{ selected }}
            accessibilityActions={[{ name: 'activate' }, ...actions]}
            onAccessibilityAction={onAccessibilityAction}
            onPress={() => onSelect(id)}
            onKeyDown={onKeyDown}
            style={[styles.cover, selected ? { borderColor: colors.primary, borderWidth: 2 } : null, webTouch]}
          />
        </View>
      </GestureDetector>
      {selected && resizable ? (
        <GestureDetector gesture={gestures.stretch}>
          {/* A Pressable that does nothing: in a browser a click on the corner without moving would reach the canvas,
              which takes the selection off. */}
          <Pressable
            testID={tileID === undefined ? undefined : `${tileID}-corner`}
            onPress={keepSelection}
            accessible={false}
            focusable={false}
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={styles.cornerHit}
          >
            <View style={[styles.corner, { backgroundColor: colors.primary, borderColor: colors.background }]} />
          </Pressable>
        </GestureDetector>
      ) : null}
    </Animated.View>
  )
}

const keepSelection = (): void => {}

type WebTouch = ViewStyle & { readonly userSelect?: 'none' }
/** In a browser a held press selects no words. */
const webTouch: WebTouch = Platform.OS === 'web' ? { userSelect: 'none' } : {}

const styles = StyleSheet.create({
  tile: { position: 'absolute' },
  cover: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: RADIUS.tile },
  ghost: { position: 'absolute', borderWidth: 2, borderStyle: 'dashed', borderRadius: RADIUS.tile },
  cornerHit: { position: 'absolute', right: -HANDLE_HIT / 2 + 4, bottom: -HANDLE_HIT / 2 + 4, width: HANDLE_HIT, height: HANDLE_HIT, alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  corner: { width: HANDLE, height: HANDLE, borderRadius: HANDLE / 2, borderWidth: 3 },
})
