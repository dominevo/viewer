/**
 * RememberingNavigationContainer — the `NavigationContainer` a plugin gets from the host. It behaves
 * as the real one, plus: inside a frame that provides a memory key it records the navigation state
 * (`plugin-nav-memory.ts`) and, when the frame was opened without a deep link, starts from it.
 */
import React, { createContext, forwardRef, useContext, useEffect, useMemo } from 'react'
import { NavigationContainer } from '@react-navigation/native'

import { asInitialState, forgetNavState, recalledNavState, rememberNavState } from './plugin-nav-memory.js'

export interface PluginNavMemoryScope {
  readonly key: string
  /** False when the frame was opened on a specific path (a deep link): that path wins over the memory. */
  readonly restore: boolean
}

export const PluginNavMemoryContext = createContext<PluginNavMemoryScope | null>(null)

type ContainerProps = React.ComponentProps<typeof NavigationContainer>
type ContainerRef = React.ComponentRef<typeof NavigationContainer>

export const RememberingNavigationContainer = forwardRef<ContainerRef, ContainerProps>(function RememberingNavigationContainer(props, ref) {
  const scope = useContext(PluginNavMemoryContext)
  const { initialState, onStateChange } = props
  // Read at mount only, like the plugin's own initial state.
  const start = useMemo(() => (scope?.restore === true ? (recalledNavState(scope.key) ?? initialState) : initialState), [])
  useEffect(() => {
    if (scope === null || scope.restore) return
    // A deep link replaces whatever was remembered, so a round trip returns to it.
    if (initialState === undefined) forgetNavState(scope.key)
    else rememberNavState(scope.key, initialState)
  }, [])
  const record: ContainerProps['onStateChange'] = (state) => {
    if (scope !== null) rememberNavState(scope.key, state === undefined ? undefined : asInitialState(state))
    onStateChange?.(state)
  }
  return <NavigationContainer {...props} ref={ref} initialState={start} onStateChange={record} />
})
