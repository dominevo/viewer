/**
 * Where the on-demand player may rest on the page of now: the content box, and what the route draws at each edge.
 * One reading for the player and for the box that stands in its place while it loads.
 */
import { usePathname } from 'expo-router'
import { useMemo } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { shellRailFootprint } from '../apps/shell-rail-metrics.js'
import { useShellRailShown } from '../apps/use-shell.js'
import type { OnDemandContainer, OnDemandInsets } from '../lib/ondemand-geometry.js'
import { onDemandInsets } from '../lib/ondemand-insets.js'
import { selectRailExpanded, useShellRailStore } from '../store/shell-rail-store.js'
import { useViewportSize } from './use-viewport-size.js'

export interface OnDemandAreaInput {
  readonly container: OnDemandContainer
  readonly insets: OnDemandInsets
}

export function useOnDemandArea(): OnDemandAreaInput {
  const viewport = useViewportSize()
  // What the route beneath draws at each edge (safe area, home bar, tab
  // capsule, side rail): the corners rest INSIDE it, never over it.
  const safe = useSafeAreaInsets()
  const pathname = usePathname()
  const railShown = useShellRailShown()
  const railExpanded = useShellRailStore(selectRailExpanded)
  // The player lives in the content box, which starts after the rail.
  const container = useMemo(
    () => ({ ...viewport, width: viewport.width - shellRailFootprint({ visible: railShown, insetLeft: safe.left, expanded: railExpanded }) }),
    [viewport, railShown, safe.left, railExpanded],
  )
  const insets = useMemo(() => onDemandInsets({ pathname, safe, railShown }), [pathname, safe, railShown])
  return { container, insets }
}
