/**
 * The bottom bar's slide: down off the screen when a screen without the bar is pushed, back
 * up when it is popped. The bar stays mounted for the way out so the exit is seen, and stays
 * a sibling of the navigator — it never re-parents a route.
 */
import { useEffect, useRef, useState } from 'react'
import { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { MOTION, MOTION_EASE, useReducedMotion } from '../theme/motion.js'

export interface BarSlidePlan {
  /** Where the bar is heading. */
  readonly to: 'shown' | 'hidden'
  /** False when motion is reduced: the bar lands without travelling. */
  readonly animated: boolean
}

export function planBarSlide(visible: boolean, reduced: boolean): BarSlidePlan {
  return { to: visible ? 'shown' : 'hidden', animated: !reduced }
}

export interface BarSlide {
  /** Still drawn: visible, or sliding out. */
  readonly rendered: boolean
  readonly style: ReturnType<typeof useAnimatedStyle>
}

/** `offset` is how far down the bar must travel to be fully off the screen. */
export function useBarSlide(visible: boolean, offset: number): BarSlide {
  const reduced = useReducedMotion()
  const [rendered, setRendered] = useState(visible)
  // The slide-out's completion lands later, on the JS thread: by then the bar may be wanted again.
  const wanted = useRef(visible)
  const y = useSharedValue<number>(visible ? 0 : offset)
  const unmountIfHidden = (): void => {
    if (!wanted.current) setRendered(false)
  }
  useEffect(() => {
    wanted.current = visible
    const plan = planBarSlide(visible, reduced)
    const target = plan.to === 'shown' ? 0 : offset
    if (plan.to === 'shown') setRendered(true)
    if (!plan.animated) {
      y.set(target)
      if (plan.to === 'hidden') setRendered(false)
      return
    }
    y.set(
      withTiming(target, { duration: MOTION.sheet.ms, easing: MOTION_EASE }, (finished) => {
        if (finished === true && plan.to === 'hidden') runOnJS(unmountIfHidden)()
      }),
    )
  }, [visible, reduced, offset, y])
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }))
  return { rendered, style }
}
