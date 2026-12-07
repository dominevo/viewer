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
import { useCallback, useEffect, useRef, useState } from 'react'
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
  return parseVirtualLines(await liveQueryOf(system)('osdManager', 'getVirtualOsd', { deviceId }), deviceId)
}

/**
 * The camera's lines. `null` = the hub has not answered yet (D315: not known
 * is not "no lines"); an answered empty list is `[]`. Every read, from the
 * mount, the timer or the event, carries a sequence number and only the newest
 * may write, so a slow answer for a camera we left (or an older overlapping
 * read) never overwrites the current one.
 */
export function useVirtualOsd(system: System, deviceId: number): readonly VirtualOsdLine[] | null {
  const [lines, setLines] = useState<readonly VirtualOsdLine[] | null>(null)
  const latest = useRef(0)
  const read = useCallback((): void => {
    const mine = ++latest.current
    void readVirtualOsd(system, deviceId).then((next) => {
      if (latest.current === mine && next !== null) setLines(next)
    })
  }, [system, deviceId])
  useEffect(() => {
    setLines(null)
    read()
    const timer = setInterval(read, VIRTUAL_OSD_REFRESH_MS)
    return () => {
      latest.current += 1
      clearInterval(timer)
    }
  }, [read])
  useLiveEvent<{ deviceId?: number }>(VIRTUAL_OSD_CHANGED_EVENT, (evt) => {
    if (evt.data?.deviceId !== deviceId) return
    read()
  })
  return lines
}
