/** Runs `kept-frame-model.ts` for the app host: the slot, the 10-minute release and the memory-warning release. */
import { useCallback, useEffect, useState } from 'react'

import { subscribeMemoryWarning } from '../lib/memory-warning.js'
import { useKeepAliveStore } from './kept-frame-store.js'
import { advanceSlot, EMPTY_SLOT, KEPT_FRAME_TTL_MS, releaseSlot, type KeptSlot } from './kept-frame-model.js'

export interface KeptFrame {
  readonly slot: KeptSlot
  /** Drop the hidden frame now. */
  readonly release: () => void
}

/**
 * `activeId`: the app on screen; `freshEntry`: it is being opened on a path of its own; `sessionKey`:
 * a different value (another server) drops the hidden frame.
 */
export function useKeptFrame(activeId: string | null, freshEntry: boolean, sessionKey: string | null): KeptFrame {
  const optedIn = useKeepAliveStore((s) => s.optedIn)
  const [stored, setStored] = useState<KeptSlot>(EMPTY_SLOT)
  // Derived while rendering: the frame must still be in THIS render's tree, or it unmounts before an effect could keep it.
  // A session change is judged in the same render: the old server's frame never reaches the tree again.
  const [session, setSession] = useState<string | null>(sessionKey)
  const sessionChanged = session !== sessionKey
  if (sessionChanged) setSession(sessionKey)
  const base = sessionChanged ? EMPTY_SLOT : stored
  const slot = advanceSlot(base, activeId, optedIn, freshEntry)
  if (slot !== stored) setStored(slot)
  const release = useCallback(() => setStored((s) => releaseSlot(s)), [])
  const kept = slot.kept
  useEffect(() => {
    if (kept === null) return undefined
    const timer = setTimeout(release, KEPT_FRAME_TTL_MS)
    const stopWarning = subscribeMemoryWarning(release)
    return () => {
      clearTimeout(timer)
      stopWarning()
    }
  }, [kept, release])
  return { slot, release }
}
