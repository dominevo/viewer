/**
 * The status bar of a wall hosted by the Wall TAB (planning#1318).
 *
 * The bar is decided by react-native-screens screen options (planning#805: the
 * iOS 27 SDK no-ops the app-level setters). UIKit asks the top native-stack
 * screen, and for the Wall tab that is the viewer stack's `(tabs)` route: the
 * headless tab navigator below it maps no status-bar option, so a
 * `<Stack.Screen options>` from inside the tab states nothing UIKit reads. The
 * options therefore go on the PARENT navigation — the viewer stack's route
 * holding the tabs — and are given back (shown, theme style) when the wall stops
 * being the visible full-screen surface or unmounts, so the other tabs keep it.
 *
 * A pushed wall (`grid/[id]`, `grid/adhoc`) is its own stack route and states
 * `WALL_STATUS_BAR` with `<Stack.Screen>`; this hook leaves it alone.
 */
import { useEffect } from 'react'
import { useNavigation } from 'expo-router'

import { tabWallStatusBar, type StatusBarScreenOptions } from '../app/status-bar-options.js'

export interface WallTabStatusBarInput {
  /** The wall is rendered by the Wall tab, not pushed as a route. */
  readonly hostedByTab: boolean
  /** The wall is full screen AND the visible surface. */
  readonly hidden: boolean
  readonly mode: 'light' | 'dark'
}

interface OptionsTarget {
  readonly setOptions: (options: StatusBarScreenOptions) => void
}

export function useWallTabStatusBar({ hostedByTab, hidden, mode }: WallTabStatusBarInput): void {
  const navigation = useNavigation()
  useEffect(() => {
    if (!hostedByTab) return undefined
    const host: OptionsTarget | undefined = navigation.getParent()
    if (host === undefined) return undefined
    host.setOptions(tabWallStatusBar({ hidden, mode }))
    return () => host.setOptions(tabWallStatusBar({ hidden: false, mode }))
  }, [navigation, hostedByTab, hidden, mode])
}
