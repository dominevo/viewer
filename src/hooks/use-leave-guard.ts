import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigation } from 'expo-router'
import { usePreventRemove } from 'expo-router/react-navigation'

/** The navigation action a prevented removal carries; kept opaque, it is only handed back to `dispatch`. */
type PreventedAction = Parameters<NonNullable<Parameters<typeof usePreventRemove>[1]>>[0]['data']['action']

/** What runs once the guard is released: replay the held action, or the screen's own way out (save-then-leave). */
type AfterRelease = () => void

/** Leaves on the screen's own terms: releases the guard, then runs `go`. */
export type LeaveThen = (go: AfterRelease) => void

/**
 * Guards leaving a screen while `dirty`: any way out is held and `askLeave` decides. On a yes the guard is released
 * FIRST (a state flip that makes `usePreventRemove` stop preventing) and only then is the held action replayed, from
 * an effect. Replaying it while the guard is still armed would be prevented again, re-ask, replay again — an
 * unbounded loop ("Maximum update depth exceeded") in which Discard never leaves.
 *
 * Returns `leave(go)` for a screen that leaves on its own (after a successful save): it releases the guard, then runs
 * `go` (a `router.back()`), so that exit is not held either. The guard re-arms after the exit has been dispatched, for
 * a screen that stays mounted across it (a pager that replaces its own route).
 */
export function useLeaveGuard(dirty: boolean, askLeave: () => Promise<boolean>): LeaveThen {
  const navigation = useNavigation()
  const [leaving, setLeaving] = useState(false)
  const after = useRef<AfterRelease | null>(null)

  usePreventRemove(dirty && !leaving, ({ data }: { data: { action: PreventedAction } }) => {
    void askLeave().then((leave) => {
      if (!leave) return
      after.current = () => navigation.dispatch(data.action)
      setLeaving(true)
    })
  })

  useEffect(() => {
    if (!leaving) return
    const run = after.current
    after.current = null
    run?.()
    setLeaving(false)
  }, [leaving, navigation])

  return useCallback((go: () => void) => {
    after.current = go
    setLeaving(true)
  }, [])
}
