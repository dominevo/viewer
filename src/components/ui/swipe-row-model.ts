/** The rules of `SwipeRow`, pure: where the row rests, where a swipe is offered at all, and the same actions for a screen reader. */
import type { AccessibilityActionInfo } from 'react-native'

import type { DataListMenuItem } from './DataListRowMenu.js'
import { WIDE_TABLE_MIN_WIDTH } from './data-list-table-model.js'

/** The width (pt) of one revealed action. */
export const SWIPE_ACTION_WIDTH = 80
export const MAX_SWIPE_ACTIONS = 2

/** How far ahead (s) a fling carries the row when the finger leaves it. */
const FLING_S = 0.12

/** The row's place while it is dragged: 0 = closed, `-width` = every action in view. */
export function swipeOffset(start: number, translationX: number, width: number): number {
  return Math.min(0, Math.max(-width, start + translationX))
}

/** Where the row settles when it is let go. */
export function restsOpen(offset: number, velocityX: number, width: number): boolean {
  return offset + velocityX * FLING_S < -width / 2
}

/** A finger swipes; a wide web window has a pointer, and the row's menu. */
export function swipeOffered(platform: string, windowWidth: number): boolean {
  return platform !== 'web' || windowWidth < WIDE_TABLE_MIN_WIDTH
}

export function checkSwipeActions(actions: readonly DataListMenuItem[], dev: boolean): readonly DataListMenuItem[] {
  if (actions.length <= MAX_SWIPE_ACTIONS) return actions
  if (dev) throw new Error(`SwipeRow: at most ${String(MAX_SWIPE_ACTIONS)} actions, got ${String(actions.length)}`)
  return actions.slice(0, MAX_SWIPE_ACTIONS)
}

/** The part of the platform's accessibility event that is read. */
export interface SwipeAccessibilityEvent {
  readonly nativeEvent: { readonly actionName: string }
}

export interface SwipeAccessibilityProps {
  readonly accessibilityActions: readonly AccessibilityActionInfo[]
  readonly onAccessibilityAction: (event: SwipeAccessibilityEvent) => void
}

/** The actions a swipe reveals, for the pressable row itself: a screen reader offers them without the gesture. */
export function swipeAccessibility(actions: readonly DataListMenuItem[]): SwipeAccessibilityProps {
  return {
    accessibilityActions: actions.map((a) => ({ name: a.id, label: a.label })),
    onAccessibilityAction: (event) => actions.find((a) => a.id === event.nativeEvent.actionName)?.onPress(),
  }
}
