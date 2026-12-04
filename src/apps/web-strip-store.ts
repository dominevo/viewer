/**
 * web-strip-store — what the shell's web strip shows that only the app host knows: which route
 * the framed page was loaded over (`null` while unknown: no badge rather than a wrong one) and
 * whether it can be reloaded. The host publishes it while it is mounted; the frame, which draws
 * the strip, reads it. The title is the catalog's and the reload is `frameController`'s.
 */
import { useEffect } from 'react'
import { create } from 'zustand'

export interface WebStripState {
  readonly local: boolean | null
  readonly reloadable: boolean
}

const IDLE: WebStripState = { local: null, reloadable: false }

export const useWebStripStore = create<WebStripState>(() => IDLE)

/** Publish the strip's state for as long as the calling host is mounted. */
export function usePublishWebStrip({ local, reloadable }: WebStripState): void {
  useEffect(() => {
    useWebStripStore.setState({ local, reloadable })
  }, [local, reloadable])
  useEffect(() => () => useWebStripStore.setState(IDLE), [])
}
