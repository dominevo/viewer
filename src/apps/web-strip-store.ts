/**
 * web-strip-store — what the shell's web strip shows that only the app host knows: which route
 * whether the framed page can be reloaded. The host publishes it while it is mounted; the frame, which draws
 * the strip, reads it. The title is the catalog's and the reload is `frameController`'s.
 */
import { useEffect } from 'react'
import { create } from 'zustand'

export interface WebStripState {
  readonly reloadable: boolean
}

const IDLE: WebStripState = { reloadable: false }

export const useWebStripStore = create<WebStripState>(() => IDLE)

/** Publish the strip's state for as long as the calling host is mounted. */
export function usePublishWebStrip({ reloadable }: WebStripState): void {
  useEffect(() => {
    useWebStripStore.setState({ reloadable })
  }, [reloadable])
  useEffect(() => () => useWebStripStore.setState(IDLE), [])
}
