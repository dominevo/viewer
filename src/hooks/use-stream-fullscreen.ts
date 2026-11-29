/**
 * useStreamFullscreen — the fullscreen toggle every picture surface shares.
 *
 * Extracted from `CameraDetailScreen`. On the web it asks the browser's
 * Fullscreen API where there is one (`use-web-fullscreen`), and mirrors the
 * browser's state back so Esc and the back gesture stay in sync; everywhere
 * else it flips an app-level flag the screen turns into its own `fill` layout.
 *
 * `offeredOnPlatform` is the platform's own answer to "should a fullscreen
 * control be drawn at all" — a touch browser that cannot force landscape has
 * none, an iPhone browser has no API. A screen with a layout that is already
 * full (the single camera in `fill`) adds its own condition on top.
 */
import { useCallback, useEffect, useState } from 'react'
import { Platform } from 'react-native'

import {
  useWebFullscreen,
  webFullscreenButtonShown,
  type WebFullscreen,
} from './use-web-fullscreen.js'

export interface StreamFullscreen {
  /** Fullscreen is on (the browser's, or the app's own flag). */
  readonly fullscreen: boolean
  readonly toggle: () => void
  /** Attach to the container the browser should fill (web). */
  readonly ref: WebFullscreen['ref']
  /** The platform offers a fullscreen control at all. */
  readonly offeredOnPlatform: boolean
  /** The browser's own API is the path (web, `lock-landscape` or `plain`). */
  readonly browserApi: boolean
}

export function useStreamFullscreen(): StreamFullscreen {
  const [fullscreen, setFullscreen] = useState(false)
  const { ref, isFullscreen, mode, supported, toggle: toggleWeb } = useWebFullscreen()

  const toggle = useCallback((): void => {
    if (Platform.OS === 'web' && supported) {
      toggleWeb()
      return
    }
    setFullscreen((f) => !f)
  }, [supported, toggleWeb])

  // Mirror the browser's state back (Esc, the back gesture). Only where the API
  // exists: with it absent `fullscreenElement` is always null, and an unguarded
  // mirror would write `false` over the manual flag.
  useEffect(() => {
    if (Platform.OS === 'web' && supported) setFullscreen(isFullscreen)
  }, [isFullscreen, supported])

  return {
    fullscreen,
    toggle,
    ref,
    offeredOnPlatform: Platform.OS !== 'web' || webFullscreenButtonShown(mode),
    browserApi: supported,
  }
}
