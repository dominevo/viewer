/**
 * What the screens read: the active hub's personal-device settings (loaded when the hub is bound) and the phone's
 * location permission as one explained state.
 */
import { useCallback, useEffect, useState } from 'react'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { useActiveServerId } from '../store/server-scope.js'
import { readLocationSnapshot, requestLocationAccess } from './location-permission.js'
import { mapLocationPermission, type LocationPermissionSnapshot, type LocationPermissionState } from './permission-state.js'
import { DEFAULT_SETTINGS, type PersonalDeviceSettings } from './settings.js'
import { loadPersonalDeviceSettings, usePersonalDeviceStore } from './settings-store.js'

export interface PersonalDeviceView {
  readonly serverId: string | null
  readonly settings: PersonalDeviceSettings
  readonly loaded: boolean
}

export function usePersonalDevice(): PersonalDeviceView {
  const serverId = useActiveServerId()
  const settings = usePersonalDeviceStore((s) => s.settings)
  const storeServerId = usePersonalDeviceStore((s) => s.serverId)
  const storeLoaded = usePersonalDeviceStore((s) => s.loaded)
  useEffect(() => {
    if (serverId !== null) void loadPersonalDeviceSettings(serverId)
  }, [serverId])
  const loaded = serverId !== null && storeLoaded && storeServerId === serverId
  return { serverId, settings: loaded ? settings : DEFAULT_SETTINGS, loaded }
}

export interface LocationPermissionView {
  readonly snapshot: LocationPermissionSnapshot | null
  readonly state: LocationPermissionState
  /** The phone has answered at least once: before that `snapshot` is null without meaning "no location here". */
  readonly read: boolean
  /** Asks the OS (call it from a tap that explained why). */
  readonly request: (wantAlways: boolean) => Promise<LocationPermissionState>
  readonly refresh: () => Promise<void>
}

/** Re-read on mount and whenever the app returns from the phone's Settings. */
export function useLocationPermission(): LocationPermissionView {
  const foreground = useAppForeground()
  const [snapshot, setSnapshot] = useState<LocationPermissionSnapshot | null>(null)
  const [read, setRead] = useState(false)
  const refresh = useCallback(async () => {
    setSnapshot(await readLocationSnapshot())
    setRead(true)
  }, [])
  useEffect(() => {
    if (foreground) void refresh()
  }, [foreground, refresh])
  const request = useCallback(async (wantAlways: boolean) => {
    const next = await requestLocationAccess(wantAlways)
    setSnapshot(next)
    setRead(true)
    return mapLocationPermission(next)
  }, [])
  return { snapshot, state: mapLocationPermission(snapshot), read, request, refresh }
}
