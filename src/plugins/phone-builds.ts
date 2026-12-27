/** The copies of the hub's apps on THIS phone: `held-builds.ts` over the plugin folder and AsyncStorage. */
import AsyncStorage from '@react-native-async-storage/async-storage'

import { followsBeta } from '../app/update-track-native.js'
import { beforeRuntimeReload } from '../lib/reload-runtime.js'
import { createHeldBuilds, type HeldBuilds } from './held-builds.js'
import { pluginCache } from './plugin-cache.js'

export const APP_BUILDS_STORAGE_KEY = 'dominevo.v2.app-builds'

let shared: HeldBuilds | null = null

export function phoneBuilds(): HeldBuilds {
  if (shared !== null) return shared
  const held = createHeldBuilds({
    cache: pluginCache(),
    followsBeta,
    storage: {
      read: () => AsyncStorage.getItem(APP_BUILDS_STORAGE_KEY),
      write: (text) => AsyncStorage.setItem(APP_BUILDS_STORAGE_KEY, text),
    },
  })
  shared = held
  // A restart on purpose while an app opens is not an opening that failed.
  beforeRuntimeReload(() => held.closeAll())
  return held
}
