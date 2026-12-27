/** Tells `app-endings.ts` which app is really on screen, and that one stayed there. */
import { useEffect } from 'react'

import { appEndings, GOOD_AFTER_MS } from './app-endings.js'

/** `family`: the app that is drawn with nothing over it, else `null`. */
export function useAppOnScreen(family: string | null): void {
  useEffect(() => {
    if (family === null) return undefined
    const gone = appEndings().shown(family)
    const timer = setTimeout(() => void appEndings().confirmed(family), GOOD_AFTER_MS)
    return () => {
      clearTimeout(timer)
      gone()
    }
  }, [family])
}
