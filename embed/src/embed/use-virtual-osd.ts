/**
 * useVirtualOsd — the hub's virtual OSD lines for one camera.
 *
 * Reads `osdManager.getVirtualOsd` on mount, again on the change event for this
 * camera, and on a slow timer (an event may be dropped). A read that fails or
 * answers something unreadable changes nothing: the lines on screen stay until
 * the hub says otherwise.
 *
 * The call goes through `liveQueryOf` (router and method by NAME): the method is
 * newer than the published `@dominevo/sdk` typings, so the answer is `unknown`
 * and `parseVirtualLines` is what makes it lines.
 */
import { useEffect, useState } from 'react'
import { useLiveEvent } from '@dominevo/ui-library'
import type { System } from '@dominevo/sdk'
import { liveQueryOf } from './live-query'
import {
  VIRTUAL_OSD_CHANGED_EVENT,
  VIRTUAL_OSD_REFRESH_MS,
  parseVirtualLines,
  type VirtualOsdLine,
} from './virtual-osd'

/** One read. `null` = unknown (no such procedure, a failed call, an answer that
 *  is not lines): the caller keeps what it has. */
export async function readVirtualOsd(
  system: System,
  deviceId: number,
): Promise<readonly VirtualOsdLine[] | null> {
  return parseVirtualLines(await liveQueryOf(system)('osdManager', 'getVirtualOsd', { deviceId }))
}

export function useVirtualOsd(system: System, deviceId: number): readonly VirtualOsdLine[] {
  const [lines, setLines] = useState<readonly VirtualOsdLine[]>([])
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      void readVirtualOsd(system, deviceId).then((next) => {
        if (!cancelled && next !== null) setLines(next)
      })
    }
    setLines([])
    read()
    const timer = setInterval(read, VIRTUAL_OSD_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [system, deviceId])
  useLiveEvent<{ deviceId?: number }>(VIRTUAL_OSD_CHANGED_EVENT, (evt) => {
    if (evt.data?.deviceId !== deviceId) return
    void readVirtualOsd(system, deviceId).then((next) => {
      if (next !== null) setLines(next)
    })
  })
  return lines
}
