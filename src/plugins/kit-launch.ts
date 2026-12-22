/**
 * kit-launch — the place an app was opened at (host API 10, planning#1252): `useKitLaunchParams()` answers the
 * query of the viewer URL that opened it (`/apps/<appId>?section=history`, see `apps/app-launch-link.ts`).
 *
 * Stable for one launch: a re-render, or the frame being hidden and shown, keeps the same object. Every new launch
 * (each `open`, host API 25 on every bundle) hands over a NEW object, even when the params equal the last ones. Outside a plugin frame (a gallery, a test) it answers no params.
 */
import { createContext, useContext } from 'react'

import { NO_LAUNCH_PARAMS, type LaunchParams } from '../apps/app-launch-link.js'

export const KitLaunchContext = createContext<LaunchParams>(NO_LAUNCH_PARAMS)

export function useKitLaunchParams(): Readonly<Record<string, string>> {
  return useContext(KitLaunchContext)
}
