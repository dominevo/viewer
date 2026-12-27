/** Where the signed-in person was in each app (`place-memory.ts`), for the hub on screen. */
import { useEffect, useMemo } from 'react'
import { AppState } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { placeMemory, type PlaceSession } from './place-memory.js'

/** `null` while nobody is signed in: nothing is remembered or restored then. */
export function usePlaceSession(): PlaceSession | null {
  // The token the person signed in with: a silent renewal keeps it, another sign-in does not.
  const { server, sessionToken } = useServer()
  const serverId = server?.id ?? null
  return useMemo(() => placeMemory.session(serverId, sessionToken), [serverId, sessionToken])
}

/** Mounted once by the shell: starts the read before any app needs it, and writes what waits when the app leaves the screen. */
export function usePlaceKeeper(): void {
  usePlaceSession()
  useEffect(() => {
    const states = AppState.addEventListener('change', (next) => {
      if (next !== 'active') void placeMemory.flush()
    })
    return () => states.remove()
  }, [])
}
