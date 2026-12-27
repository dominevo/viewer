/**
 * app-load-measures — what opening each hub app cost on this phone (planning#909, stage 0): one log line per load,
 * shipped to the hub, and the last values per app for Settings → Diagnostics. In memory only.
 */
import { create } from 'zustand'

import { log } from '../lib/logger.js'
import type { PluginLoadCost } from './plugin-loader.js'

/** In `ALWAYS_SHIP_SCOPES` (`lib/logger.ts`): one line per app load. */
export const APP_LOAD_SCOPE = 'apps:load'

export interface AppLoadMeasure extends PluginLoadCost {
  readonly build: string
  readonly version: string | null
  readonly from: 'cache' | 'network'
  /** From the start of the load to the app's first render on screen, reading and evaluation included. */
  readonly firstRenderMs: number
}

export interface AppLoadMeasuresState {
  readonly last: Readonly<Record<string, AppLoadMeasure>>
  readonly record: (appId: string, measure: AppLoadMeasure) => void
}

export const useAppLoadMeasures = create<AppLoadMeasuresState>((set) => ({
  last: {},
  record: (appId, measure) => {
    const rounded: AppLoadMeasure = { ...measure, readMs: Math.round(measure.readMs), evalMs: Math.round(measure.evalMs), firstRenderMs: Math.round(measure.firstRenderMs) }
    log.info(APP_LOAD_SCOPE, 'app loaded', { app: appId, ...rounded })
    set((s) => ({ last: { ...s.last, [appId]: rounded } }))
  },
}))
