/**
 * SwipeRow — a row that a swipe to the left opens on one or two actions (host API 33). The gesture never competes with
 * the list or the system: a vertical move is the scroll's, a move to the right on a closed row and one that starts at the
 * left edge are the back gesture's. One row is open at a time, and a press on it closes it.
 *
 * A swipe is a shortcut, never the only way: spread `swipeAccessibility(actions)` on the row inside for a screen reader,
 * and give the row a menu where there is no swipe (`swipeOffered`). `DataListRow` does both by itself.
 *
 * Whether it is open is the component's own state: `key` the row by its item, or a list that reuses its rows shows another
 * item with its actions open.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'

import { hapticTap } from '../../lib/haptics.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { MOTION, MOTION_EASE, timingTo, useReducedMotion } from '../../theme/motion.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import type { DataListMenuItem } from './DataListRowMenu.js'
import { SWIPE_ACTION_WIDTH, checkSwipeActions, restsOpen, swipeOffered, swipeOffset } from './swipe-row-model.js'

/** Give it the item's id as `key`: an open row must not become another item's. */
export interface SwipeRowProps {
  /** One or two; a third is refused in development and dropped in production. */
  readonly actions: readonly DataListMenuItem[]
  /** Default true; `false` while the list is choosing. */
  readonly enabled?: boolean
  readonly children: React.ReactNode
  readonly testID?: string
}

/** Sideways travel (pt) before the swipe takes the touch, and the travel that gives it up. */
const TAKE_X = 12
const GIVE_UP = 10
/** The strip (pt) along the left edge that stays the system's. */
const BACK_EDGE = 24

const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__

/** The one open row of the app: opening another closes it. */
interface OpenRow {
  /** Identity only: the row's own offset. */
  readonly owner: object
  readonly close: () => void
}
const openRow: { current: OpenRow | null } = { current: null }

function releaseOpenRow(owner: object): void {
  if (openRow.current?.owner === owner) openRow.current = null
}

export function SwipeRow({ actions, enabled = true, children, testID }: SwipeRowProps): React.JSX.Element {
  const { t } = useTranslation()
  const { width: windowWidth } = useWindowDimensions()
  const reduced = useReducedMotion()
  const shown = checkSwipeActions(actions, isDev())
  const width = shown.length * SWIPE_ACTION_WIDTH
  const active = enabled && width > 0 && swipeOffered(Platform.OS, windowWidth)
  const offset = useSharedValue(0)
  const start = useSharedValue(0)
  const [open, setOpen] = useState(false)
  // The actions are in the tree only while some of them can be seen: a closed row has nothing hidden to focus.
  const [revealed, setRevealed] = useState(false)

  // Once shut the actions leave the tree, in the animation's callback: a still row starts none.
  const slideShut = useCallback((): void => {
    releaseOpenRow(offset)
    offset.set(
      withTiming(0, { duration: reduced ? 0 : MOTION.sheet.ms, easing: MOTION_EASE }, (finished) => {
        if (finished === true) runOnJS(setRevealed)(false)
      }),
    )
  }, [offset, reduced])

  const close = useCallback((): void => {
    setOpen(false)
    slideShut()
  }, [slideShut])

  const settleOpen = useCallback((): void => {
    if (openRow.current !== null && openRow.current.owner !== offset) openRow.current.close()
    openRow.current = { owner: offset, close }
    setOpen(true)
    hapticTap()
    offset.set(timingTo(-width, MOTION.sheet.ms, reduced))
  }, [close, offset, reduced, width])

  if (!active && open) setOpen(false)
  useEffect(() => {
    if (!active && revealed) slideShut()
  }, [active, revealed, slideShut])
  useEffect(() => () => releaseOpenRow(offset), [offset])

  const pan = useMemo(() => {
    const gesture = Gesture.Pan().enabled(active).runOnJS(true).failOffsetY([-GIVE_UP, GIVE_UP]).hitSlop({ left: -BACK_EDGE })
    const directed = open ? gesture.activeOffsetX([-TAKE_X, TAKE_X]) : gesture.activeOffsetX(-TAKE_X).failOffsetX(GIVE_UP)
    return directed
      .onStart(() => {
        start.set(offset.get())
        setRevealed(true)
      })
      .onUpdate((e) => {
        offset.set(swipeOffset(start.get(), e.translationX, width))
      })
      .onEnd((e) => {
        if (restsOpen(swipeOffset(start.get(), e.translationX, width), e.velocityX, width)) settleOpen()
        else close()
      })
      .onFinalize((_e, success) => {
        // Taken away half way (the system's own gesture, a call): the row does not stay between two places.
        if (!success && offset.get() !== 0 && offset.get() !== -width) close()
      })
  }, [active, close, offset, open, settleOpen, start, width])

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }))
  const child = (id: string): { readonly testID?: string } => (testID === undefined ? {} : { testID: `${testID}-${id}` })

  return (
    <View style={styles.clip}>
      <GestureDetector gesture={pan} touchAction="pan-y">
        <Animated.View style={style}>
          {children}
          {open ? <Pressable {...child('close')} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('v2.common.close')} onPress={close} /> : null}
          {revealed ? (
            <View style={[styles.actions, { width }]}>
              {shown.map((action) => (
                <SwipeAction
                  key={action.id}
                  action={action}
                  {...child(action.id)}
                  onPress={() => {
                    close()
                    action.onPress()
                  }}
                />
              ))}
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

function SwipeAction({ action, onPress, testID }: { readonly action: DataListMenuItem; readonly onPress: () => void; readonly testID?: string }): React.JSX.Element {
  const { colors } = useTheme()
  const Glyph = action.icon === undefined ? null : kitIconFor(action.icon)
  const ink = action.destructive === true ? colors.dangerOn : colors.foreground
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={action.label}
      onPress={onPress}
      style={[styles.action, { backgroundColor: action.destructive === true ? colors.dangerFill : colors.surfaceHover }]}
    >
      {Glyph === null ? null : <Glyph size={ICON.lg} color={ink} />}
      <Text numberOfLines={2} style={[styles.label, { color: ink }]}>
        {action.label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  // Beside the row, not under it: a row without a fill of its own never shows them through.
  actions: { position: 'absolute', top: 0, bottom: 0, left: '100%', flexDirection: 'row' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, paddingHorizontal: SPACING.sm },
  label: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium, textAlign: 'center' },
})
