/**
 * The picture box's own laid-out size in the rotation trail (planning#1787).
 *
 * The other stages (`window changed`, `wrapper layout applied`, the embed's
 * stages) all read right while the OUTER box kept the other orientation's
 * height, so it has a line of its own. One per window, after the layout has
 * settled: a pinch grows the box frame by frame and must not log each one.
 */
import { useCallback, useEffect, useRef } from 'react'
import type { LayoutChangeEvent } from 'react-native'

import { log } from '../../lib/logger.js'

/** Quiet time after the last layout event before the size is taken as settled. */
export const BOX_LAYOUT_SETTLE_MS = 500

export function useBoxLayoutLog(
  deviceId: number,
  winWidth: number,
  winHeight: number,
): (e: LayoutChangeEvent) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const logged = useRef<{ readonly window: string; readonly size: string } | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  return useCallback(
    (e: LayoutChangeEvent): void => {
      const w = Math.round(e.nativeEvent.layout.width)
      const h = Math.round(e.nativeEvent.layout.height)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        const window = `${winWidth}x${winHeight}`
        const size = `${w}x${h}`
        const last = logged.current
        if (last !== null && last.window === window) return
        logged.current = { window, size }
        if (last?.size === size) return
        log.info('live:rotation', 'box layout applied', { tags: { deviceId }, w, h })
      }, BOX_LAYOUT_SETTLE_MS)
    },
    [deviceId, winWidth, winHeight],
  )
}
