import { selectorPresentation, type SelectorPresentation } from '@dominevo/ui-library/headless'

import { useViewportSize } from '../../../hooks/use-viewport-size.js'

/**
 * How a selector opens in this window: the shared rule (a sheet on a compact
 * window, a popover on the trigger otherwise), read through the viewer's one
 * viewport hook. Never decided by the page, the kind of selector or the OS.
 */
export function useSelectorPresentation(): SelectorPresentation {
  const { width, height } = useViewportSize()
  return selectorPresentation({ width, height })
}
