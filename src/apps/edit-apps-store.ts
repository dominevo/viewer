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
  openSheet: () => set({ open: true }),
  closeSheet: () => set({ open: false }),
}))
