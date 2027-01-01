/**
 * window-probe (planning#1777) — which windows are above the app, and which one a touch would go to. iPhone only: a
 * function of `dominevo-media-device`, absent on Android, on the web and on an older binary, where nothing is said.
 * Class names and numbers; it reads no content, and hides or removes nothing.
 */
import { requireOptionalNativeModule } from 'expo-modules-core'

import { log } from './logger.js'

export interface ProbedWindow {
  readonly className: string
  readonly level: number
  readonly isHidden: boolean
  readonly alpha: number
  readonly isUserInteractionEnabled: boolean
  readonly coversScreen: boolean
  readonly isAppWindow: boolean
  /** Class of the view `hitTest` gives at the centre, and near the bottom; null: the window lets the touch through. */
  readonly hitCentre: string | null
  readonly hitBottom: string | null
}

interface WindowProbeModule {
  readonly describeWindows?: () => Promise<readonly ProbedWindow[]>
}

/** The visible windows from the top down, or null where nothing can be asked. */
export async function describeWindows(): Promise<readonly ProbedWindow[] | null> {
  const probe = requireOptionalNativeModule<WindowProbeModule>('DominevoMediaDevice')
  if (probe?.describeWindows === undefined) return null
  try {
    return await probe.describeWindows()
  } catch (error: unknown) {
    log.debug('live:pip', 'window probe failed', { error: error instanceof Error ? error.message : String(error) })
    return null
  }
}

const takesTouches = (window: ProbedWindow): boolean =>
  !window.isHidden && window.alpha > 0.01 && window.isUserInteractionEnabled

/** The windows that are not the app's and would get a touch at one of the two points. `windows` is top down. */
export function foreignTakers(windows: readonly ProbedWindow[]): readonly ProbedWindow[] {
  const takers = (['hitCentre', 'hitBottom'] as const).map((point) =>
    windows.find((window) => takesTouches(window) && window[point] !== null),
  )
  return [...new Set(takers.filter((window): window is ProbedWindow => window !== undefined && !window.isAppWindow))]
}

/** After a new web view nothing is in the floating window: a foreign window over the whole screen is then a leftover. */
export const FOREIGN_WINDOW_CHECK_MS = 1_500

export function warnIfForeignWindow(deviceId: number): void {
  setTimeout(() => {
    void describeWindows().then((windows) => {
      if (windows === null) return
      const left = foreignTakers(windows).filter((window) => window.coversScreen)
      if (left.length === 0) return
      log.warn('live:pip', 'a window that is not the app’s still takes the touches', { tags: { deviceId }, windows })
    })
  }, FOREIGN_WINDOW_CHECK_MS)
}
