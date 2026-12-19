/**
 * unsaved-changes-guard — a screen's editor says "I hold unsaved edits", and whoever is about to replace that screen
 * in place (a wide settings window switching pages by a parameter, which is no route removal) asks first.
 * Memory only; a route removal is guarded by `usePreventRemove` as before.
 */
import { useEffect } from 'react'
import { create } from 'zustand'

interface GuardState {
  /** How many mounted editors hold unsaved edits. */
  readonly dirtyCount: number
  readonly bump: (by: 1 | -1) => void
}

export const useUnsavedChangesGuard = create<GuardState>((set) => ({
  dirtyCount: 0,
  bump: (by) => set((s) => ({ dirtyCount: Math.max(0, s.dirtyCount + by) })),
}))

/** An editor with unsaved edits registers while `dirty` holds, and unregisters when it clears or unmounts. */
export function useRegisterUnsavedChanges(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return undefined
    useUnsavedChangesGuard.getState().bump(1)
    return () => useUnsavedChangesGuard.getState().bump(-1)
  }, [dirty])
}

/** True while some mounted editor holds unsaved edits (read at the moment of switching, not as a render input). */
export function hasUnsavedChanges(): boolean {
  return useUnsavedChangesGuard.getState().dirtyCount > 0
}
