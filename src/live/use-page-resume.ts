/**
 * use-page-resume: where a recording was, for the new web view of a caller that does not put it back itself (no
 * `onPeerReconnect`). The page is loaded at that instant, and paused again once it plays. Kept from the page's own
 * words, since the player's playback state starts over on a return (planning#1777).
 */
import { useCallback, useMemo, useRef, useState } from 'react'
import type { PlaybackMode } from '@dominevo/ui-library/playback'

export interface PageResumePoint {
  readonly atMs: number
  readonly isPaused: boolean
}

export interface PageResume {
  /** What the new page is to open on, until it has said how it plays. */
  readonly point: PageResumePoint | null
  /** The page said how it plays. `true`: pause it now. */
  readonly noteMode: (mode: PlaybackMode) => boolean
  readonly notePosition: (atMs: number) => void
  /** The web view is about to be replaced. */
  readonly keep: () => void
  /** Another camera. */
  readonly forget: () => void
}

const isRecording = (mode: PlaybackMode): boolean => mode === 'playing' || mode === 'paused' || mode === 'loading' || mode === 'gap'

export function usePageResume(isKept: boolean): PageResume {
  const [point, setPoint] = useState<PageResumePoint | null>(null)
  const pointRef = useRef<PageResumePoint | null>(null)
  const modeRef = useRef<PlaybackMode | null>(null)
  const positionRef = useRef<number | null>(null)

  const hold = useCallback((next: PageResumePoint | null): void => {
    pointRef.current = next
    setPoint(next)
  }, [])

  const noteMode = useCallback(
    (mode: PlaybackMode): boolean => {
      modeRef.current = mode
      if (mode === 'live') positionRef.current = null
      const pending = pointRef.current
      if (pending === null || mode === 'loading' || mode === 'gap') return false
      hold(null)
      return pending.isPaused && mode === 'playing'
    },
    [hold],
  )
  const notePosition = useCallback((atMs: number): void => {
    positionRef.current = atMs
  }, [])
  const keep = useCallback((): void => {
    const mode = modeRef.current
    // A page that has said nothing yet leaves what was kept for it.
    if (mode === null) return
    const atMs = positionRef.current
    modeRef.current = null
    hold(isKept && atMs !== null && isRecording(mode) ? { atMs, isPaused: mode === 'paused' } : null)
  }, [isKept, hold])
  const forget = useCallback((): void => {
    modeRef.current = null
    positionRef.current = null
    hold(null)
  }, [hold])

  return useMemo(() => ({ point, noteMode, notePosition, keep, forget }), [point, noteMode, notePosition, keep, forget])
}
