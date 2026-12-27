/**
 * RememberingNavigationContainer — the `NavigationContainer` a plugin gets from the host. It behaves
 * as the real one, plus: inside a frame that provides a memory scope it records the navigation state
 * (`apps/place-memory.ts`) and, when the frame was opened without a deep link, starts from it.
 * A stored state the navigator cannot render is dropped and the plugin starts from its own state.
 * The router itself already ignores routes whose name the navigator does not declare.
 */
import React, { createContext, forwardRef, useContext, useEffect, useRef, useState } from 'react'
import { NavigationContainer, NavigationRouteContext } from '@react-navigation/native'

import { log } from '../lib/logger.js'
import type { NavMemory } from '../apps/place-memory.js'
import { toStoredState } from './plugin-nav-memory.js'
import { RestoreGuard, useProvedOpening } from './restore-guard.js'

export interface PluginNavMemoryScope {
  readonly memory: NavMemory
  /** False when the frame was opened on a specific path (a deep link): that path wins over the memory. */
  readonly restore: boolean
}

/** `null`: nothing to key the memory on yet (no hub), so nothing is recorded or restored. */
export const PluginNavMemoryContext = createContext<PluginNavMemoryScope | null>(null)

/**
 * Call from a screen that must not come back by itself (one that starts playing on mount): the route
 * it renders in is left out when the app is reopened, and the operator lands on the screen below it.
 */
export function useNonRestorableRoute(): void {
  const scope = useContext(PluginNavMemoryContext)
  const route = useContext(NavigationRouteContext)
  const memory = scope?.memory
  const routeKey = route?.key
  const routeName = route?.name
  useEffect(() => {
    if (memory !== undefined && routeKey !== undefined && routeName !== undefined) memory.markNonRestorable(routeKey, routeName)
  }, [memory, routeKey, routeName])
}

type ContainerProps = React.ComponentProps<typeof NavigationContainer>
type ContainerRef = React.ComponentRef<typeof NavigationContainer>

export const RememberingNavigationContainer = forwardRef<ContainerRef, ContainerProps>(function RememberingNavigationContainer(props, ref) {
  const scope = useContext(PluginNavMemoryContext)
  const { initialState, onStateChange } = props
  // Read at mount only, like the plugin's own initial state.
  const mount = useRef({ scope, initialState })
  const [failed, setFailed] = useState(false)
  const [recalled] = useState(() => (scope?.restore === true ? scope.memory.recall() : undefined))
  const restored = recalled !== undefined && !failed
  const start: ContainerProps['initialState'] = restored ? recalled : initialState

  useEffect(() => {
    const { scope: first, initialState: plugin } = mount.current
    if (first === null || first.restore) return
    // A deep link replaces whatever was remembered, so a round trip returns to it.
    first.memory.remember(plugin === undefined ? undefined : toStoredState(plugin))
  }, [])

  const [openedOn] = useState(() => scope?.memory)
  useProvedOpening(openedOn, restored)

  const record: ContainerProps['onStateChange'] = (state) => {
    if (scope !== null && state !== undefined) scope.memory.remember(toStoredState(state))
    onStateChange?.(state)
  }
  const dropMemory = (error: Error): void => {
    // A silent reset would read as "the app forgot where I was"; say why the memory was dropped.
    log.warn('plugin', 'remembered navigation state failed to render; dropped, starting fresh', {
      error: error.message,
    })
    scope?.memory.forget()
    setFailed(true)
  }

  return (
    <RestoreGuard restored={restored} onRestoreFailed={dropMemory}>
      <NavigationContainer {...props} ref={ref} initialState={start} onStateChange={record} />
    </RestoreGuard>
  )
})
