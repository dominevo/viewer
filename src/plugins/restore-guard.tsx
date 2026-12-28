/**
 * restore-guard — an app reopened on a remembered place (planning#1685) must not be held by it: a place that fails to
 * render is dropped and the app starts fresh, and one that takes the whole app down is counted for the next opening.
 */
import React, { useEffect, type ReactNode } from 'react'
import { AppState } from 'react-native'

import type { PlaceOpening } from '../apps/place-memory.js'

/** How long a restored app must stay up to count as working on the place it was restored to. */
export const RESTORED_HEALTHY_AFTER_MS = 5_000

interface GuardProps {
  readonly restored: boolean
  readonly onRestoreFailed: (error: Error) => void
  readonly children: ReactNode
}

/** A render failure on a RESTORED place drops the memory and asks for a fresh start; any other one is the plugin's. */
export class RestoreGuard extends React.Component<GuardProps, { error: Error | null }> {
  override state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  override componentDidCatch(error: Error): void {
    if (!this.props.restored) return
    this.props.onRestoreFailed(error)
    this.setState({ error: null })
  }

  override render(): ReactNode {
    const { error } = this.state
    if (error === null) return this.props.children
    if (!this.props.restored) throw error
    return null
  }
}

/**
 * Calls `held` once the opening has stood for long enough, or the person left it (the app was alive then). Returns the stop.
 * In the background it is called at once: no change will say so, and the system may end the app before the time is up.
 */
export function watchOpening(held: () => void): () => void {
  if (AppState.currentState === 'background') {
    held()
    return () => undefined
  }
  const timer = setTimeout(held, RESTORED_HEALTHY_AFTER_MS)
  const states = AppState.addEventListener('change', (next) => {
    if (next !== 'active') held()
  })
  return () => {
    clearTimeout(timer)
    states.remove()
  }
}

/**
 * An opening that takes the whole app down is seen by the next one: it is counted until this one has held. A place that
 * was not restored is not counted, and holding settles the count. An unmount is the person going to another app: one
 * that crashed is told apart by the boundary above it, which drops the place (`apps/place-trial.ts`).
 */
export function useProvedOpening(memory: PlaceOpening | undefined, restored: boolean): void {
  useEffect(() => {
    if (memory === undefined) return undefined
    if (restored) memory.opening()
    const stop = watchOpening(memory.opened)
    return () => {
      stop()
      if (restored) memory.opened()
    }
  }, [memory, restored])
}
