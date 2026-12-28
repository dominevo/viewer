/**
 * person-acts — whether the person did anything in an app since it was loaded (planning#1685): what the app does by itself
 * does not replace a place that is not read yet. A touch is not the only way: a browser has the keys, and a screen reader
 * presses with a click that no touch came before, in a browser and on Android (on iOS it is a touch).
 */
import { useCallback, useMemo } from 'react'
import { Platform, type ViewProps } from 'react-native'

export interface PersonActs extends Pick<ViewProps, 'onStartShouldSetResponderCapture' | 'onClickCapture'> {
  readonly ref: (node: unknown) => (() => void) | undefined
}

/** The props of the view around the app. `actedRef` is set before the app is told of the act, and nothing is taken from it. */
export function usePersonActs(actedRef: { current: boolean }): PersonActs {
  const note = useCallback((): void => {
    actedRef.current = true
  }, [actedRef])
  // react-native-web hands no captured click to a view, so a browser is listened to on the element itself.
  const ref = useCallback((node: unknown): (() => void) | undefined => {
    if (Platform.OS !== 'web' || !(node instanceof HTMLElement)) return undefined
    const element: HTMLElement = node
    element.addEventListener('keydown', note, true)
    element.addEventListener('click', note, true)
    return () => {
      element.removeEventListener('keydown', note, true)
      element.removeEventListener('click', note, true)
    }
  }, [note])
  return useMemo(() => ({
    ref,
    onClickCapture: note,
    onStartShouldSetResponderCapture: () => {
      note()
      return false
    },
  }), [ref, note])
}
