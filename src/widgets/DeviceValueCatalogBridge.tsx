/**
 * DeviceValueCatalogBridge — keeps the App Group catalogue of the values each device offers, which the iOS Devices
 * widgets lay out by themselves, equal to the hub's (planning#1418). iOS only; a no-op on a binary without
 * `writeDeviceValueCatalog`. Renders nothing.
 *
 * Only for the devices the INSTALLED Devices widgets show: native answers which (`devicesWidgetPickedIds`: the extension
 * records each widget's picks, `WidgetCenter` says which kinds are installed). With none installed nothing is fetched. For
 * those ids the hub is asked the picker's own question (the caps each is bound to, then their values), at most every
 * STALE_MS, and the file is handed to native only when the JSON differs from the last one handed over.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import type { DeviceSearchItem } from '@dominevo/types'
import { useConnection } from '../connection/ConnectionProvider.js'
import { BULK_QUERY_DEADLINE_MS, capQuery } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { useRegisteredSlotHubKey } from '../notifications/registration/use-registered-slot.js'
import { useActiveServerId } from '../store/server-scope.js'
import { writeDeviceValueCatalogToNative } from './device-value-catalog.js'

const STALE_MS = 30 * 60_000
/** Widgets are edited outside the app: coming back to it, the picks are read again within this. Cheap: one native call. */
const PICKS_POLL_MS = 15_000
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

  const picks = useQuery<readonly number[]>({
    queryKey: ['v2', 'device-widget-picks', slotHubKey],
    enabled,
    staleTime: 0,
    refetchInterval: PICKS_POLL_MS,
    queryFn: async () => {
      const kit = await import('dominevo-push-kit')
      return kit.devicesWidgetPickedIds(slotHubKey ?? null)
    },
  })
  const pickedIds = picks.data
  const pickedKey = pickedIds === undefined ? '' : pickedIds.join(',')

  const catalog = useQuery<readonly DeviceSearchItem[]>({
    queryKey: ['v2', 'device-value-catalog', hubKey, pickedKey],
    enabled: enabled && pickedIds !== undefined && pickedIds.length > 0,
    staleTime: STALE_MS,
    refetchInterval: STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      // Documented boundary: the tRPC proxy is walked by path (see cap-query.ts).
      const client = system.trpcClient as unknown as Record<string, unknown>
      const opts = { deadlineMs: BULK_QUERY_DEADLINE_MS, rethrow: true } as const
      const items: DeviceSearchItem[] = []
      for (const batch of chunks(pickedIds ?? [], PAGE)) {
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
  const lastWritten = useRef<string | null>(null)
  useEffect(() => {
    if (!enabled || items === undefined || slotHubKey === undefined) return
    void (async () => {
      const kit = await import('dominevo-push-kit')
      const key = `${slotHubKey ?? ''}|${JSON.stringify(items.map((i) => [i.id, i.values.map((v) => [v.cap, v.path, v.label, v.unit, v.quantity])]))}`
      if (lastWritten.current === key) return
      if (await writeDeviceValueCatalogToNative(items, slotHubKey, kit.writeDeviceValueCatalog)) lastWritten.current = key
    })()
  }, [enabled, items, slotHubKey])

  useEffect(() => {
    if (catalog.isError) log.warn('app', 'device value catalog read failed', { error: String(catalog.error) })
  }, [catalog.isError, catalog.error])

  return null
}
