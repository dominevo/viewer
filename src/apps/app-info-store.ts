/**
 * app-info-store — which app's "About this app" sheet is open, and where each plugin bundle was
 * loaded from. In memory only: the sheet is opened from the web strip's ⋯ and from Settings → About,
 * and `PluginAppFrame` publishes `PluginLoad.from` here so the sheet can say "cache" or "hub".
 */
import { create } from 'zustand'

import type { LoadedFrom } from './app-versions.js'

export interface AppInfoState {
  /** The app whose sheet is open; `null` = closed. */
  readonly openAppId: string | null
  readonly loadedFrom: Readonly<Record<string, LoadedFrom>>
  readonly openAppInfo: (appId: string) => void
  readonly closeAppInfo: () => void
  readonly publishLoadedFrom: (appId: string, from: LoadedFrom) => void
}

export const useAppInfoStore = create<AppInfoState>((set) => ({
  openAppId: null,
  loadedFrom: {},
  openAppInfo: (appId) => set({ openAppId: appId }),
  closeAppInfo: () => set({ openAppId: null }),
  publishLoadedFrom: (appId, from) => set((s) => (s.loadedFrom[appId] === from ? s : { loadedFrom: { ...s.loadedFrom, [appId]: from } })),
}))

/** `PluginLoad.from` names the transport (`network`); the operator reads where it came from (the hub). */
export function loadedFromOf(from: 'cache' | 'network'): LoadedFrom {
  return from === 'cache' ? 'cache' : 'hub'
}
