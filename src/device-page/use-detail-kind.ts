/** The hub's model of the device whose detail is open, and which of the two details it gets (`native-page.ts`). */
import { useState } from 'react'
import type { HeroModel } from '@dominevo/types'
import { useDeviceIdentity } from '../data/device-detail-status.js'
import { useLevelClient } from '../device-levels/level-client.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { useHeroModel } from '../hero/use-hero.js'
import { useBindsAny } from './kind-status.js'
import { detailKind, nativePageCovers, webOnlyCaps, type DetailKind } from './native-page.js'

export type DeviceDetailChoice =
  | { readonly kind: 'native'; readonly model: HeroModel }
  | { readonly kind: Exclude<DetailKind, 'native'> }

interface Visit {
  readonly deviceId: number
  readonly active: boolean
  /** Which detail was drawn first; `null` = not decided yet. */
  readonly first: Exclude<DetailKind, 'pending'> | null
}

/**
 * A device that may have something only the web card draws (a person, a phone, a vehicle, a generic device) keeps the detail
 * it was opened with until it is opened again: a later answer about its capabilities must not swap the page under the finger.
 */
export function useDetailKind(deviceId: number, active: boolean): DeviceDetailChoice {
  const identity = useDeviceIdentity(deviceId, active).data ?? null
  const query = useHeroModel(deviceId, useCanActuate(), active)
  const { connected, connecting } = useLevelClient()
  const model = query.data
  const caps = webOnlyCaps(model?.type ?? identity?.type ?? '')
  const webOnly = useBindsAny(deviceId, caps, active && model != null)
  const now = detailKind({ knownType: identity?.type ?? null, model, failed: query.isError, reachable: connected || connecting, webOnly })

  const [visit, setVisit] = useState<Visit>({ deviceId, active, first: null })
  const opened = visit.deviceId !== deviceId || (active && !visit.active)
  const kept = opened ? null : visit.first
  const first = kept ?? (now === 'pending' ? null : now)
  if (opened || visit.active !== active || visit.first !== first) setVisit({ deviceId, active, first })

  // The page cannot be kept over a model it no longer draws.
  const drawn = model != null && nativePageCovers(model) ? model : null
  const kind = caps.length === 0 || first === null || (first === 'native' && drawn === null) ? now : first
  if (kind === 'native') return drawn !== null ? { kind, model: drawn } : { kind: 'pending' }
  return { kind }
}
