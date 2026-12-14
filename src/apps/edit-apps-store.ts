/**
 * edit-apps-store — is the "Edit apps" sheet open (planning#1238)? Ephemeral: opened by a long press on an
 * app in the rail or the strip, and by the Apps row in Settings; closed by Done and Cancel.
 */
import { create } from 'zustand'

interface EditAppsState {
  readonly open: boolean
  openSheet: () => void
  closeSheet: () => void
}

export const useEditAppsStore = create<EditAppsState>((set) => ({
  open: false,
  // Idempotent: a touch long press fires both the contextmenu and the long press, and the sheet opens once.
  openSheet: () => set((s) => (s.open ? s : { open: true })),
  closeSheet: () => set({ open: false }),
}))
