/**
 * The top safe-area inset is spent ONCE. The shell's home bar spends it; every
 * header below it (`ScreenHeader`, `ScopeBar`) must then not spend it again.
 * A screen asks `useScreenTopInset()` instead of reading `insets.top`.
 */
import { createContext, useContext } from 'react'
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context'

export const TopInsetSpentContext = createContext(false)

export function useScreenTopInset(): number {
  const spent = useContext(TopInsetSpentContext)
  const insets = useSafeAreaInsets()
  return spent ? 0 : insets.top
}

/**
 * The insets of the WINDOW, for what opens over all of it. An app's frame hands its screens a top of 0 when the shell's
 * bar spent it, but a sheet the app opens covers the bar too and must still stay under the clock (planning#1783).
 */
export const WindowInsetsContext = createContext<EdgeInsets | null>(null)

/** What a full-window overlay (a `Modal`) reads instead of `useSafeAreaInsets()`. */
export function useWindowInsets(): EdgeInsets {
  const own = useContext(WindowInsetsContext)
  const insets = useSafeAreaInsets()
  return own ?? insets
}
