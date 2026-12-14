/**
 * use-shell-return — the ONE effect pair of the Settings root that gives the shell sheet back (planning#1223): it claims
 * the return the sheet recorded when this screen mounted, forgets it when focus leaves to another route, and on unmount
 * (the screen was popped, by any gesture) reopens the sheet that sent the user here.
 */
import { useEffect, useId } from 'react'
import { useIsFocused, usePathname } from 'expo-router'

import { useAppStore } from './app-store.js'
import { blurForgetsShellReturn } from './shell-return.js'

export function useShellReturn(): void {
  const owner = useId()
  const focused = useIsFocused()
  const pathname = usePathname()
  useEffect(() => {
    useAppStore.getState().claimShellReturn(owner)
    return () => {
      const kind = useAppStore.getState().popShellReturn(owner)
      if (kind !== null) useAppStore.getState().openShellSheet(kind)
    }
  }, [owner])
  useEffect(() => {
    if (!focused && blurForgetsShellReturn(pathname)) useAppStore.getState().clearShellReturn()
  }, [focused, pathname])
}
