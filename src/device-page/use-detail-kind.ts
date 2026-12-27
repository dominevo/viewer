/** The hub's model of the device whose detail is open, and which of the two details it gets (`native-page.ts`). */
import { useState } from 'react'
import type { HeroModel } from '@dominevo/types'
import { useDeviceIdentity } from '../data/device-detail-status.js'
import { useLevelClient } from '../device-levels/level-client.js'
import { useCanActuate } from '../hooks/use-user-scope.js'
import { useHeroModel } from '../hero/use-hero.js'
import { useLocates } from './kind-status.js'
import { detailKind, mayLocate, nativePageCovers, type DetailKind } from './native-page.js'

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
 * A person or a phone keeps the detail it was opened with until it is opened again: a later answer about its position must
 * not swap the page under the finger.
 */
export function useDetailKind(deviceId: number, active: boolean): DeviceDetailChoice {
  const identity = useDeviceIdentity(deviceId, active).data ?? null
  const query = useHeroModel(deviceId, useCanActuate(), active)
  const { connected, connecting } = useLevelClient()
  const model = query.data
  const personal = mayLocate(model?.type ?? identity?.type ?? '')
  const locates = useLocates(deviceId, active && model != null && personal)
  const now = detailKind({ knownType: identity?.type ?? null, model, failed: query.isError, reachable: connected || connecting, locates })

  const [visit, setVisit] = useState<Visit>({ deviceId, active, first: null })
  const opened = visit.deviceId !== deviceId || (active && !visit.active)
  const kept = opened ? null : visit.first
  const first = kept ?? (now === 'pending' ? null : now)
  if (opened || visit.active !== active || visit.first !== first) setVisit({ deviceId, active, first })

  // The page cannot be kept over a model it no longer draws.
  const drawn = model != null && nativePageCovers(model) ? model : null
  const kind = !personal || first === null || (first === 'native' && drawn === null) ? now : first
  if (kind === 'native') return drawn !== null ? { kind, model: drawn } : { kind: 'pending' }
  return { kind }
}
