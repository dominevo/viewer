/**
 * use-timeline-cursor-motion — where the current-position line rests and the
 * eased move between its two positions.
 *
 * Owned by the timeline core: the line sits a tenth down the body at the live
 * edge and halfway down everywhere else, and the move between the two is a
 * visual transform, never a layout change. The host says whether the timeline
 * is on the live edge and how tall the measured body is.
 */
import { useEffect, useMemo, useRef } from 'react'
import { cancelAnimation, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'

import { useReducedMotion } from '../../../../theme/motion.js'
import { indicatorOffsetPx, resolveIndicatorPct } from '../timeline-indicator.js'
import {
  CURSOR_SHIFT_MS,
  cursorShiftEase,
  cursorShiftStartPx,
  shouldAnimateCursorShift,
} from '../timeline-cursor-shift.js'

export interface TimelineCursorMotionInput {
  readonly isLive: boolean
  readonly viewportHeight: number
}

export interface TimelineCursorMotion {
  /** Px from the top of the body where the current epoch rests (and the top spacer's height). */
  readonly indicatorPx: number
  /** Visual-only offset easing to zero after the line moves. */
  readonly cursorShiftPx: SharedValue<number>
}

export function useTimelineCursorMotion({
  isLive,
  viewportHeight,
}: TimelineCursorMotionInput): TimelineCursorMotion {
  // ─── Current-position indicator line (two states, held while seeking) ───
  // Px from the top of the body where the current epoch rests — and ALSO the
  // height of the top spacer prepended to the scroll content, so the current
  // epoch lands on this line while the scrub geometry stays IDENTICAL.
  //
  // The percentage is a tenth at the live edge (the band above it is the
  // future and nothing is drawn there) and a half everywhere else (the band
  // above it is what plays next, and it is where a cluster card HANGS — a
  // snapped card is entirely above the line at a tenth).
  //
  // It follows that fact IMMEDIATELY, mid-drag included. There used to be a
  // latch holding the previous value through `seeking` so the spacer could not
  // move under a dragging finger; the operator asked for the move during the
  // scrub, and the reason the latch existed does not survive measurement — the
  // epoch under the line is a function of the scroll offset alone, so nothing
  // the readout says changes. See `timeline-indicator.ts`.
  const indicatorPct = resolveIndicatorPct({ atLiveEdge: isLive })
  const indicatorPx = useMemo(
    () => indicatorOffsetPx(viewportHeight, indicatorPct),
    [viewportHeight, indicatorPct],
  )

  // ─── …and the MOTION between the two positions ──────────────────────
  // > "non riusciamo a renderlo progressivo? E' abbastanza brutto cosi"
  //
  // The layout above jumps to its final position in ONE commit — every `top`,
  // the mount band, the content height. This value is the purely VISUAL offset
  // that carries the eye from the old position to the new one: it starts at
  // the difference between them and eases to zero, and it is applied as a
  // TRANSFORM (the scroller's content wrapper and the two indicator rows), so
  // no frame changes, `contentSize` is untouched, no scroll event is emitted
  // and nothing can clamp. See `timeline-cursor-shift.ts` for the duration,
  // the curve, and why an interruption retargets rather than snapping.
  //
  // It cannot fight a gesture: `indicatorPct` is HELD through `seeking`, so it
  // can only change at the commit — never with a finger down, never during
  // momentum.
  const cursorShiftPx = useSharedValue<number>(0)
  const reducedMotion = useReducedMotion()
  const cursorShiftFromRef = useRef({ pct: indicatorPct, offsetPx: indicatorPx })
  // When the transition in flight ends (epoch ms; 0 = none). It is the
  // difference between the two paths below, and it is kept on the JS side: the
  // value itself lives on the UI thread and reading it costs a synchronous
  // round trip that the ordinary case must not pay.
  const cursorShiftEndsAtRef = useRef(0)
  useEffect(() => {
    const previous = cursorShiftFromRef.current
    cursorShiftFromRef.current = { pct: indicatorPct, offsetPx: indicatorPx }
    // Driven by the PERCENTAGE, not by the offset: the offset also moves when
    // the body is first measured and on every rotation, and neither is a
    // cursor move. The offsets are what the shift is measured in.
    if (previous.pct === indicatorPct) return
    if (
      !shouldAnimateCursorShift({
        fromOffsetPx: previous.offsetPx,
        toOffsetPx: indicatorPx,
        viewportHeightPx: viewportHeight,
      })
    ) {
      cursorShiftEndsAtRef.current = 0
      cancelAnimation(cursorShiftPx)
      cursorShiftPx.set(0)
      return
    }

    const launch = (currentShiftPx: number): void => {
      cursorShiftPx.set(
        cursorShiftStartPx({
          currentShiftPx,
          fromOffsetPx: previous.offsetPx,
          toOffsetPx: indicatorPx,
        }),
      )
      cursorShiftEndsAtRef.current = Date.now() + CURSOR_SHIFT_MS
      cursorShiftPx.set(withTiming(0, { duration: CURSOR_SHIFT_MS, easing: cursorShiftEase }))
    }

    if (reducedMotion) {
      // The layout jump stands; nothing eases it.
      cursorShiftEndsAtRef.current = 0
      cancelAnimation(cursorShiftPx)
      cursorShiftPx.set(0)
      return
    }

    if (Date.now() >= cursorShiftEndsAtRef.current) {
      // The ordinary case — a scrub commit, a tap, a go-live from rest. The
      // value is settled at 0 and we know it WITHOUT asking, so the start
      // value is written in the same frame the layout jumps. Reading the shared
      // value here would cost a synchronous round trip to the UI thread.
      launch(0)
    } else {
      // The interruption. The value ACTUALLY in force is the only correct base
      // to retarget from — see `cursorShiftStartPx`; a `set(delta)` instead
      // would teleport the content by however much had already been covered.
      // Writing the new start value below cancels the running move.
      launch(cursorShiftPx.get())
    }
  }, [indicatorPct, indicatorPx, viewportHeight, cursorShiftPx, reducedMotion])
  // Unmount only, and deliberately NOT a cleanup on the effect above: that one
  // re-runs on every rotation and on the first measurement, and stopping a
  // transition there would freeze the shift at a non-zero value with no run
  // left to carry it home — the content would sit permanently off its layout.
  useEffect(
    () => () => {
      cancelAnimation(cursorShiftPx)
    },
    [cursorShiftPx],
  )

  return { indicatorPx, cursorShiftPx }
}
