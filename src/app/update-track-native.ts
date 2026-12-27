/** The build read behind `update-track.ts` and the hook the screens share. */
import { Platform } from 'react-native'
import Constants from 'expo-constants'

import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { resolveUpdateTrack, type UpdateTrack } from './update-track.js'

/** The build's own track, set by `extra.updatesTrack` at build time. */
export function readBuildTrack(): unknown {
  return Constants.expoConfig?.extra?.['updatesTrack']
}

/** Whether this install follows the beta builds, once the settings are read. */
export async function followsBeta(): Promise<boolean> {
  await useDeviceSettingsStore.getState().hydrate()
  const override = useDeviceSettingsStore.getState().settings.updatesTrackOverride
  return resolveUpdateTrack({ platform: Platform.OS, buildTrack: readBuildTrack(), override }) === 'beta'
}

/** The track this install follows now, and the one it would follow without the user's choice. */
export function useUpdateTrack(): { readonly track: UpdateTrack | null; readonly automatic: UpdateTrack | null } {
  const override = useDeviceSettingsStore((s) => s.settings.updatesTrackOverride)
  const base = { platform: Platform.OS, buildTrack: readBuildTrack() }
  return {
    track: resolveUpdateTrack({ ...base, override }),
    automatic: resolveUpdateTrack({ ...base, override: null }),
  }
}
