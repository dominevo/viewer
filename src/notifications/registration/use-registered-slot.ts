/**
 * The slot a hub's widget stamps must follow the slot its credential was REGISTERED in (planning#1364). On a first
 * open the registration meta is not written yet; the registration that lands afterwards may live in the legacy slot, so
 * the answer is read again whenever a sync reports its state. `undefined` until the first read.
 */
import { useEffect, useState } from 'react'
import { registeredSlotHubKey, useRegistrationStatus } from './runtime.js'

interface ResolvedSlot {
  readonly hubKey: string
  readonly slotHubKey: string | null
}

export function useRegisteredSlotHubKey(hubKey: string | null): string | null | undefined {
  const syncState = useRegistrationStatus((s) => s.state)
  const [resolved, setResolved] = useState<ResolvedSlot | null>(null)

  useEffect(() => {
    if (hubKey === null) return
    let cancelled = false
    registeredSlotHubKey(hubKey)
      .then((slotHubKey) => {
        if (!cancelled) setResolved((prev) => (prev?.hubKey === hubKey && prev.slotHubKey === slotHubKey ? prev : { hubKey, slotHubKey }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [hubKey, syncState])

  return resolved !== null && resolved.hubKey === hubKey ? resolved.slotHubKey : undefined
}
