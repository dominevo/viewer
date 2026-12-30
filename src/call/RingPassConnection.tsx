/**
 * Lends the app's connection to the passes of the doorbell calls (`ring-pass.ts`, planning#1756). It lives where the
 * connection does and renders nothing.
 */
import { useEffect, useLayoutEffect, useRef } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { attachRingPassConnection } from './ring-pass.js'

export function RingPassConnection(): null {
  const { controller, state } = useConnection()
  const { token, personEpoch } = useServer()
  const now = useRef({ state, token, personEpoch, controller })
  useLayoutEffect(() => {
    now.current = { state, token, personEpoch, controller }
  })
  useEffect(
    () =>
      attachRingPassConnection({
        address: () => {
          const { state: link, token: session, controller: live } = now.current
          return link === 'connected' && session !== null ? (live.getSystem()?.serverUrl ?? null) : null
        },
        person: () => now.current.personEpoch,
      }),
    [],
  )
  return null
}
