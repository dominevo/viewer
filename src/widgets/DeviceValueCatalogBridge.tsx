/**
 * DeviceValueCatalogBridge — keeps the App Group catalogue of the values each device offers, which the iOS Devices
 * widgets lay out by themselves, equal to the hub's (planning#1418). iOS only; a no-op on a binary without
 * `writeDeviceValueCatalog`. Renders nothing.
 *
 * Reads, once per hub connection and then at most every STALE_MS: every device (`deviceManager.search`, ids only), the
 * caps each is bound to (`getBindingsBatch`), then the values of those caps (`search` by ids with `requires`): the
 * picker's own question, so what the widget offers is what the picker would offer.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Platform } from 'react-native'
import type { DeviceSearchItem, DeviceSearchResult } from '@dominevo/types'
import { useConnection } from '../connection/ConnectionProvider.js'
import { BULK_QUERY_DEADLINE_MS, capQuery } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { useRegisteredSlotHubKey } from '../notifications/registration/use-registered-slot.js'
import { useActiveServerId } from '../store/server-scope.js'
import { writeDeviceValueCatalogToNative } from './device-value-catalog.js'

const STALE_MS = 30 * 60_000
const PAGE = 200

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export function DeviceValueCatalogBridge(): null {
  const hubKey = useActiveServerId()
  const slotHubKey = useRegisteredSlotHubKey(hubKey)
  const { controller, state } = useConnection()
  const enabled = Platform.OS === 'ios' && hubKey !== null && slotHubKey !== undefined && state === 'connected'

  const catalog = useQuery<readonly DeviceSearchItem[]>({
    queryKey: ['v2', 'device-value-catalog', hubKey],
    enabled,
    staleTime: STALE_MS,
    refetchInterval: STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      // Documented boundary: the tRPC proxy is walked by path (see cap-query.ts).
      const client = system.trpcClient as unknown as Record<string, unknown>
      const opts = { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true } as const
      const ids: number[] = []
      let cursor: string | null = null
      do {
        const page: DeviceSearchResult | null = await capQuery(client, 'deviceManager', 'search', { limit: PAGE, cursor }, opts)
        if (page === null) throw new Error('device list unreadable')
        ids.push(...page.items.map((i) => i.id))
        cursor = page.nextCursor
      } while (cursor !== null)
      const items: DeviceSearchItem[] = []
      for (const batch of chunks(ids, PAGE)) {
        const bindings = await capQuery(client, 'deviceManager', 'getBindingsBatch', { deviceIds: batch }, opts)
        if (bindings === null) throw new Error('device bindings unreadable')
        const caps = [...new Set(bindings.flatMap((b) => b.entries.map((e) => e.capName)))]
        if (caps.length === 0) continue
        const found = await capQuery(client, 'deviceManager', 'search', { ids: batch, requires: { caps, mode: 'any' }, limit: PAGE }, opts)
        if (found === null) throw new Error('device values unreadable')
        items.push(...found.items)
      }
      return items
    },
  })

  const items = catalog.data
  useEffect(() => {
    if (!enabled || items === undefined || slotHubKey === undefined) return
    void (async () => {
      const kit = await import('dominevo-push-kit')
      await writeDeviceValueCatalogToNative(items, slotHubKey, kit.writeDeviceValueCatalog)
    })()
  }, [enabled, items, slotHubKey])

  useEffect(() => {
    if (catalog.isError) log.warn('app', 'device value catalog read failed', { error: String(catalog.error) })
  }, [catalog.isError, catalog.error])

  return null
}
