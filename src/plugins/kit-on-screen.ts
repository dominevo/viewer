/** Whether a picture of the kit is looked at (planning#1696): the page it is on, and its own box inside the window. */
import { useCallback, useContext, useEffect, useState, useSyncExternalStore, type ComponentRef, type RefObject } from 'react'
import { Dimensions, type View } from 'react-native'
import { useIsFocused } from 'expo-router'
import { NavigationContext } from '@react-navigation/native'

/** A scrolling page says nothing to what is inside it, so the box is asked where it is. */
export const ON_SCREEN_CHECK_MS = 500

/** `false` once the person went to another page: of the app's own navigator, or of the viewer over the app. */
export function usePageSeen(): boolean {
  const shellFocused = useIsFocused()
  // The app's own navigator; an app without one has a single page.
  const navigation = useContext(NavigationContext)
  const subscribe = useCallback(
    (changed: () => void): (() => void) => {
      if (navigation === undefined) return () => undefined
      const offFocus = navigation.addListener('focus', changed)
      const offBlur = navigation.addListener('blur', changed)
      return () => {
        offFocus()
        offBlur()
      }
    },
    [navigation],
  )
  const isFocused = useCallback(() => navigation?.isFocused() ?? true, [navigation])
  const appFocused = useSyncExternalStore(subscribe, isFocused, isFocused)
  return shellFocused && appFocused
}

/** `null` while not watched or not yet measured. */
export function useOnScreen(ref: RefObject<ComponentRef<typeof View> | null>, watch: boolean): boolean | null {
  const [onScreen, setOnScreen] = useState<boolean | null>(null)
  useEffect(() => {
    if (!watch) return undefined
    let live = true
    const check = (): void => {
      ref.current?.measureInWindow((x, y, width, height) => {
        if (!live) return
        const window = Dimensions.get('window')
        setOnScreen(width > 0 && height > 0 && x + width > 0 && y + height > 0 && x < window.width && y < window.height)
      })
    }
    check()
    const timer = setInterval(check, ON_SCREEN_CHECK_MS)
    return () => {
      live = false
      clearInterval(timer)
      setOnScreen(null)
    }
  }, [ref, watch])
  return watch ? onScreen : null
}
