/** What makes a control one adjustable element: its value in words, a step up and down, by a screen reader or by the arrows. */
import { Platform, type AccessibilityActionEvent, type ViewProps } from 'react-native'

import { snapValue, type SliderRange } from './slider-model.js'

type KeyDownEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0]

export interface AdjustableOptions extends SliderRange {
  readonly label: string
  readonly valueText: string
  readonly value: number | null
  /** The value on the screen, that of a drag too. */
  readonly shown: number | null
  /** Neither a step nor a tap does anything, and it is said. */
  readonly disabled: boolean
  readonly onStep: (value: number) => void
  /** What a tap does. */
  readonly onActivate?: () => void
}

const STEPS = [{ name: 'increment' }, { name: 'decrement' }]
const ACTIVATE = 'activate'

export function adjustableProps({ label, valueText, value, shown, disabled, onStep, onActivate: onTap, ...range }: AdjustableOptions): ViewProps {
  const onActivate = disabled ? undefined : onTap
  const nudge = (direction: -1 | 1): void => {
    // One step from an unknown value is not a value.
    if (disabled || value === null) return
    const next = snapValue(value + direction * range.step, range)
    if (next !== value) onStep(next)
  }
  const onKeyDown = (event: KeyDownEvent): void => {
    const { key } = event.nativeEvent
    const direction = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : key === 'ArrowLeft' || key === 'ArrowDown' ? -1 : null
    if (direction !== null) {
      event.preventDefault()
      nudge(direction)
    } else if (onActivate !== undefined && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      onActivate()
    }
  }
  return {
    onKeyDown,
    accessible: true,
    tabIndex: disabled ? -1 : 0,
    accessibilityRole: 'adjustable',
    accessibilityLabel: label,
    'aria-valuemin': range.min,
    'aria-valuemax': range.max,
    'aria-valuenow': shown ?? undefined,
    'aria-valuetext': valueText,
    'aria-disabled': disabled,
    // iOS has the double tap apart, and would list an action named so among those of the rotor.
    accessibilityActions: onActivate !== undefined && Platform.OS === 'android' ? [...STEPS, { name: ACTIVATE }] : STEPS,
    onAccessibilityTap: onActivate,
    onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => {
      if (nativeEvent.actionName === ACTIVATE) onActivate?.()
      else nudge(nativeEvent.actionName === 'increment' ? 1 : -1)
    },
  }
}
