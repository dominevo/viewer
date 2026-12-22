/** useKitNetwork — the kind of link this device is on (host API 21). `null` until the platform has answered. */
import { useMemo } from 'react'

import { useHostNetwork } from '../data/use-host-network.js'
import type { KitNetwork } from './kit-network-model.js'

export type { KitNetwork } from './kit-network-model.js'

export function useKitNetwork(): KitNetwork | null {
  const status = useHostNetwork()
  const kind = status?.kind
  return useMemo(() => (kind === undefined ? null : { kind }), [kind])
}
