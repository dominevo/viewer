/**
 * build-signature-store — what the signature check said of the app builds seen in this run (planning#909), for a screen
 * that says it. In memory only. By build, as `buildKey(family, build)`: the running one of a family is in
 * `app-builds-store.ts` or `HeldBuilds.inspect`.
 */
import { create } from 'zustand'

import type { BuildSignatureState } from './build-signature.js'

export interface RecordedSignature extends BuildSignatureState {
  readonly appId: string
  readonly version: string | null
}

export interface BuildSignatureStoreState {
  readonly byBuild: Readonly<Record<string, RecordedSignature>>
  readonly record: (key: string, signature: RecordedSignature) => void
  readonly reset: () => void
}

export const useBuildSignatureStore = create<BuildSignatureStoreState>((set) => ({
  byBuild: {},
  record: (key, signature) => set((s) => ({ byBuild: { ...s.byBuild, [key]: signature } })),
  reset: () => set({ byBuild: {} }),
}))
