/** The apps that asked to be kept (`useKitKeepFrame`); written by the plugin, read by the app host. */
import { create } from 'zustand'

interface KeepAliveState {
  readonly optedIn: readonly string[]
  readonly setOptedIn: (appId: string, on: boolean) => void
}

export const useKeepAliveStore = create<KeepAliveState>((set) => ({
  optedIn: [],
  setOptedIn: (appId, on) =>
    set((s) => {
      const has = s.optedIn.includes(appId)
      if (on === has) return s
      return { optedIn: on ? [...s.optedIn, appId] : s.optedIn.filter((id) => id !== appId) }
    }),
}))
