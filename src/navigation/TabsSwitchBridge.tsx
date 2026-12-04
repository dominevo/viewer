// Mounted inside <Tabs>: hands the tab navigator's switch to the shell frame, which draws the
// bottom bar from outside the navigator. It is the `TabTrigger` press, minus the element.
import { useCallback, useLayoutEffect } from 'react'
import { useTabTrigger } from 'expo-router/ui'

import { useTabSwitchStore } from '../shell/tab-switch-store.js'
import { routeItems } from './nav-items.js'

const FIRST_TAB = routeItems[0]?.name ?? 'cameras'

export function TabsSwitchBridge(): null {
  const { switchTab, getTrigger } = useTabTrigger({ name: FIRST_TAB })
  const register = useTabSwitchStore((s) => s.register)
  const unregister = useTabSwitchStore((s) => s.unregister)
  // Same rule as TabTrigger's press: switch only when the tab is not already focused.
  const press = useCallback(
    (name: string): void => {
      if (getTrigger(name)?.isFocused === true) return
      switchTab(name, {})
    },
    [getTrigger, switchTab],
  )
  useLayoutEffect(() => {
    register(press)
    return () => unregister(press)
  }, [press, register, unregister])
  return null
}
