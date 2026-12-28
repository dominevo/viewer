/**
 * RememberingNavigationContainer — the `NavigationContainer` a plugin gets from the host. It behaves
 * as the real one, plus: inside a frame that provides a memory scope it records the navigation state
 * (`apps/place-memory.ts`) and, when the frame was opened without a deep link, starts from it.
 * A stored state the navigator cannot render is dropped and the plugin starts from its own state.
 * The router itself already ignores routes whose name the navigator does not declare.
 * A restored screen that turns out to be one that plays is closed before it does (`useNonRestorableRoute`).
 */
import React, { createContext, forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NavigationContainer, NavigationRouteContext } from '@react-navigation/native'

import { log } from '../lib/logger.js'
import type { NavMemory } from '../apps/place-memory.js'
import { gateContainerBack } from './gated-back.js'
import { useFrameVisible } from './kit-frame.js'
import { routesOf, toStoredState } from './plugin-nav-memory.js'
import { RestoreGuard, useProvedOpening } from './restore-guard.js'

export interface PluginNavMemoryScope {
  readonly memory: NavMemory
  /** False when the frame was opened on a specific path (a deep link): that path wins over the memory. */
  readonly restore: boolean
  /** True once the person has touched the app in this load. */
  readonly acted: { readonly current: boolean }
}

/** `null`: nothing to key the memory on yet (no hub), so nothing is recorded or restored. */
export const PluginNavMemoryContext = createContext<PluginNavMemoryScope | null>(null)

/** What a restored container answers to the screens in it. */
interface Restored {
  /** The screen of this route came back by itself, and the person has not touched the app since. */
  readonly byItself: (routeKey: string, routeName: string) => boolean
  /** Start again on what is left of the memory. */
  readonly reopen: () => void
}

const RestoredContext = createContext<Restored | null>(null)

/**
 * The route the caller renders in must not come back by itself: it is left out when the app is reopened. When it HAS
 * come back (the app was ended before the screen could say so: a player mounts its video only once the hub answered)
 * the app starts again on the screen below it, and the answer is true: nothing may play meanwhile.
 */
export function useClosedWhenRestored(): boolean {
  const scope = useContext(PluginNavMemoryContext)
  const restored = useContext(RestoredContext)
  const route = useContext(NavigationRouteContext)
  const memory = scope?.memory
  const routeKey = route?.key
  const routeName = route?.name
  // Judged when the screen says it: what plays later in it was asked for.
  const [closed] = useState(() => routeKey !== undefined && routeName !== undefined && restored?.byItself(routeKey, routeName) === true)
  useEffect(() => {
    if (memory === undefined || routeKey === undefined || routeName === undefined) return
    memory.markNonRestorable(routeKey, routeName)
    if (closed) restored?.reopen()
    // Once per screen: `restored` is another object after the reopening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memory, routeKey, routeName, closed])
  return closed
}

/** Call from a screen that must not come back by itself (one that starts playing on mount). */
export function useNonRestorableRoute(): void {
  useClosedWhenRestored()
}

type ContainerProps = React.ComponentProps<typeof NavigationContainer>
type ContainerRef = React.ComponentRef<typeof NavigationContainer>

export const RememberingNavigationContainer = forwardRef<ContainerRef, ContainerProps>(function RememberingNavigationContainer(props, ref) {
  const scope = useContext(PluginNavMemoryContext)
  const { initialState, onStateChange } = props
  const visible = useFrameVisible()
  const shown = useRef(visible)
  useLayoutEffect(() => {
    shown.current = visible
  }, [visible])
  const attach = useCallback(
    (container: ContainerRef | null): void => {
      if (container !== null) gateContainerBack(container, () => shown.current)
      if (typeof ref === 'function') ref(container)
      else if (ref !== null) ref.current = container
    },
    [ref],
  )
  // Read at mount only, like the plugin's own initial state.
  const mount = useRef({ scope, initialState })
  // `run` is the key of the container: a new one starts on a new state.
  const [start, setStart] = useState(() => ({ run: 0, recalled: scope?.restore === true ? scope.memory.recall() : undefined }))
  const restored = start.recalled !== undefined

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
    setStart((prev) => ({ run: prev.run + 1, recalled: undefined }))
  }
  const inside = useMemo<Restored>(() => {
    const routes = start.recalled === undefined ? [] : routesOf(start.recalled)
    return {
      // A route a link opened was stored without a key, and the router made one up: its name is what is left to tell it by.
      byItself: (routeKey, routeName) => scope?.acted.current === false && routes.some(({ key, name }) => (key === undefined ? name === routeName : key === routeKey)),
      reopen: () => {
        log.info('plugin', 'a remembered screen plays by itself; opening on the one below it')
        setStart((prev) => ({ run: prev.run + 1, recalled: scope?.memory.recall() }))
      },
    }
  }, [scope, start.recalled])

  return (
    <RestoreGuard restored={restored} onRestoreFailed={dropMemory}>
      <RestoredContext.Provider value={inside}>
        <NavigationContainer {...props} key={start.run} ref={attach} initialState={start.recalled ?? initialState} onStateChange={record} />
      </RestoredContext.Provider>
    </RestoreGuard>
  )
})
