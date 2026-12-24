/**
 * memory-warning — the system's low-memory signal, one subscription for every platform.
 *
 * A browser has no such signal, and `react-native-web` answers `addEventListener('memoryWarning', …)`
 * with nothing at all: a caller that keeps the subscription and calls `.remove()` throws while it
 * unmounts and takes the whole page down. Subscribe here, never on `AppState` directly.
 */
import { AppState, Platform } from 'react-native'

/** Calls `onWarning` on each low-memory signal; answers the function that stops it. On the web it never fires. */
export function subscribeMemoryWarning(onWarning: () => void): () => void {
  if (Platform.OS === 'web') return () => undefined
  const subscription = AppState.addEventListener('memoryWarning', onWarning)
  return () => subscription.remove()
}
