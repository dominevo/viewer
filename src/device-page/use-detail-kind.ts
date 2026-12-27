/** The hub's model of the device whose detail is open, and which of the two details it gets (`native-page.ts`). */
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

export function useDetailKind(deviceId: number, active: boolean): DeviceDetailChoice {
  const identity = useDeviceIdentity(deviceId, active).data ?? null
  const query = useHeroModel(deviceId, useCanActuate(), active)
  const { connected, connecting } = useLevelClient()
  const model = query.data
  const locates = useLocates(deviceId, active && model != null && mayLocate(model.type))
  const kind = detailKind({ knownType: identity?.type ?? null, model, failed: query.isError, reachable: connected || connecting, locates })
  if (kind === 'native') return model != null && nativePageCovers(model) ? { kind, model } : { kind: 'pending' }
  return { kind }
}
