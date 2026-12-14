/**
 * useRouteChannel — the route the app is ACTUALLY on, as React state.
 *
 * The controller owns the race and the pin; nothing else knows when either
 * settles. Settings already polls for its row; this hook is the same poll for
 * every surface that must CHANGE behaviour with the channel (recorded
 * playback forced to `low` off the LAN, the shell's route dot). A listener API
 * on SystemController for one read-only fact would be more surface than the
 * fact is worth.
 *
 * The poll is shared: one timer per controller however many surfaces read the
 * channel (the tile, the sheet, the rail, a player), started with the first
 * subscriber and stopped with the last (planning#1223).
 */
import { useCallback, useSyncExternalStore } from 'react'
import { useConnection } from './ConnectionProvider.js'
import type { SystemController } from './system-controller.js'
import type { RouteChannel } from './route-channel.js'

/** Same cadence as Settings — route changes a handful of times per session. */
const ROUTE_POLL_MS = 2000

interface ChannelPoll {
  channel: RouteChannel
  readonly listeners: Set<() => void>
  timer: ReturnType<typeof setInterval> | null
}

type RouteSource = Pick<SystemController, 'getRoute'>

const polls = new WeakMap<RouteSource, ChannelPoll>()

function pollOf(controller: RouteSource): ChannelPoll {
  const existing = polls.get(controller)
  if (existing !== undefined) return existing
  const created: ChannelPoll = { channel: controller.getRoute().channel, listeners: new Set(), timer: null }
  polls.set(controller, created)
  return created
}

function subscribeTo(controller: RouteSource, listener: () => void): () => void {
  const poll = pollOf(controller)
  poll.listeners.add(listener)
  if (poll.timer === null) {
    poll.channel = controller.getRoute().channel
    poll.timer = setInterval(() => {
      const next = controller.getRoute().channel
      if (next === poll.channel) return
      poll.channel = next
      for (const notify of poll.listeners) notify()
    }, ROUTE_POLL_MS)
  }
  return () => {
    poll.listeners.delete(listener)
    if (poll.listeners.size === 0 && poll.timer !== null) {
      clearInterval(poll.timer)
      poll.timer = null
    }
  }
}

/** The channel of the live route (`lan` / `public` / `loopback` / `unknown`). */
export function useRouteChannel(): RouteChannel {
  const { controller } = useConnection()
  const subscribe = useCallback((listener: () => void) => subscribeTo(controller, listener), [controller])
  // A state change re-renders every consumer anyway; the snapshot reads the live value so it is never a poll behind.
  const snapshot = useCallback(() => controller.getRoute().channel, [controller])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
