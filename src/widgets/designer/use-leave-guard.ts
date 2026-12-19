import { useEffect, useRef, useState } from 'react'
import { useNavigation } from 'expo-router'
import { usePreventRemove } from 'expo-router/react-navigation'

/** The navigation action a prevented removal carries; kept opaque, it is only handed back to `dispatch`. */
type PreventedAction = Parameters<NonNullable<Parameters<typeof usePreventRemove>[1]>>[0]['data']['action']

/**
 * Guards leaving a screen while `dirty`: any way out is held and `askLeave` decides. On a yes the guard is released
 * FIRST (a state flip that makes `usePreventRemove` stop preventing) and only then is the held action replayed.
 * Replaying it while the guard is still armed would be prevented again, re-ask, replay again — an unbounded loop
 * ("Maximum update depth exceeded") in which Discard never leaves.
 */
export function useLeaveGuard(dirty: boolean, askLeave: () => Promise<boolean>): void {
  const navigation = useNavigation()
  const [leaving, setLeaving] = useState(false)
  const held = useRef<PreventedAction | null>(null)

  usePreventRemove(dirty && !leaving, ({ data }) => {
    void askLeave().then((leave) => {
      if (!leave) return
      held.current = data.action
      setLeaving(true)
    })
  })

  useEffect(() => {
    if (!leaving || held.current === null) return
    const action = held.current
    held.current = null
    navigation.dispatch(action)
  }, [leaving, navigation])
}
