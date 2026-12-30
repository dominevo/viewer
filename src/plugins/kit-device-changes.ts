/**
 * `useKitDeviceChanges` (planning#1696): an app is told that devices of its own changed, so it reads them again at once
 * instead of at its next interval.
 *
 * The events are the ones the viewer already receives; the SDK holds one hub subscription per category, however many
 * hooks listen. Events are telemetry and may be dropped (D8): an app keeps its interval, and is told once that all its
 * devices may have changed when the link was away.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'

import { useConnection } from '../connection/ConnectionProvider.js'
import { readEventField, TELEMETRY_CAPS } from '../data/device-status-event.js'
import { contentOf } from '../data/hero-live.js'
import { INVALIDATION_DEBOUNCE_MS } from '../data/invalidation-debounce.js'
import { log } from '../lib/logger.js'

const STATE_CHANGED = 'device.state-changed'

/** What else changes a device as an app reads it. */
const CATEGORIES: readonly string[] = [STATE_CHANGED, 'device.meta-changed', 'device.enabled', 'device.disabled', 'device.registered', 'device.unregistered']

/**
 * `changed` is called with the ids of `ids` that changed: the events of about 300 ms in one call, in the order each
 * device first changed. After the link was away it is called once with all of them. Neither a new array of the same ids
 * nor a new function subscribes again.
 */
export function useKitDeviceChanges(ids: readonly number[], changed: (ids: readonly number[]) => void): void {
  const { controller, state } = useConnection()
  const idsRef = useRef(ids)
  const changedRef = useRef(changed)
  useLayoutEffect(() => {
    idsRef.current = ids
    changedRef.current = changed
  })

  const live = state === 'connected'
  /** Events were missed since this hook last listened, or since it mounted. */
  const missedRef = useRef(false)

  useEffect(() => {
    if (!live) {
      missedRef.current = true
      return undefined
    }
    const system = controller.getSystem()
    if (!system) return undefined

    let pending: ReadonlySet<number> = new Set()
    let timer: ReturnType<typeof setTimeout> | undefined
    /** The last content heard of each slice of each device, so that a slice read again is not news. */
    let heard: ReadonlyMap<string, string> = new Map()

    const flush = (): void => {
      timer = undefined
      const watched = new Set(idsRef.current)
      const told = [...pending].filter((id) => watched.has(id))
      pending = new Set()
      if (told.length === 0) return
      try {
        changedRef.current(told)
      } catch (error) {
        log.warn('plugin', 'a device change listener of an app threw', { error: error instanceof Error ? error.message : String(error) })
      }
    }
    const note = (changedIds: readonly number[]): void => {
      pending = new Set([...pending, ...changedIds])
      // Not restarted by the next event: a device that never stops is still told about.
      timer ??= setTimeout(flush, INVALIDATION_DEBOUNCE_MS)
    }
    const isNews = (deviceId: number, event: unknown): boolean => {
      const capName = String(readEventField(event, 'capName'))
      if (TELEMETRY_CAPS.has(capName)) return false
      const content = contentOf(readEventField(event, 'slice'))
      if (content === null) return true
      const key = `${String(deviceId)}:${capName}`
      if (heard.get(key) === content) return false
      heard = new Map([...heard, [key, content]])
      return true
    }

    const unsubscribe = CATEGORIES.map((category) =>
      system.subscribeEvent(category, (event: unknown) => {
        const deviceId = readEventField(event, 'deviceId')
        if (typeof deviceId !== 'number' || !idsRef.current.includes(deviceId)) return
        if (category === STATE_CHANGED && !isNews(deviceId, event)) return
        note([deviceId])
      }),
    )
    if (missedRef.current) {
      missedRef.current = false
      note(idsRef.current)
    }

    return () => {
      for (const off of unsubscribe) off()
      if (timer !== undefined) clearTimeout(timer)
      // What waited to be told is owed: the next time it listens it says all may have changed.
      if (pending.size > 0) missedRef.current = true
    }
  }, [controller, live])
}
