/**
 * running-work — pictures and transfers under way on this device that no other registry knows: a video with no sound
 * (`audio/audio-owners.ts` knows only what is heard) and a file being fetched for a person. Read by what must not
 * compete with them or cut them (`activity/busy-work.ts`); it starts and stops nothing.
 */
import { useEffect } from 'react'

export type RunningWorkKind = 'video' | 'download'

const running = new Map<number, RunningWorkKind>()
let last = 0

/** Marks the work as running until the returned function is called (idempotent). */
export function beginWork(kind: RunningWorkKind): () => void {
  last += 1
  const id = last
  running.set(id, kind)
  return () => void running.delete(id)
}

export function isWorkRunning(kind: RunningWorkKind): boolean {
  return [...running.values()].includes(kind)
}

export async function whileWorking<T>(kind: RunningWorkKind, work: () => Promise<T>): Promise<T> {
  const end = beginWork(kind)
  try {
    return await work()
  } finally {
    end()
  }
}

/** The mounted component is that work, for as long as `on`. */
export function useRunningWork(kind: RunningWorkKind, on = true): void {
  useEffect(() => (on ? beginWork(kind) : undefined), [kind, on])
}
