/**
 * ExampleWidgetSeeder — gives a hub that never had a widget designed one example design (planning#1353), so the
 * iPhone widget can be tried at once. Renders nothing; the rules are in `example-widget.ts`.
 *
 * Mounted inside the connection provider (it asks the hub for devices). It asks only once the hub has answered
 * "no designs": until then it does not even search. The sync state and the device answer both carry the hub they
 * belong to, so a hub switch never lends one hub's answer to the other.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccountSyncStore } from '../account/account-sync-store.js'
import { useDeviceValueSearch, type DeviceSearchQuery } from '../components/device-value-picker/use-device-search.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import { useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { attemptExampleSeed, hubAnsweredNoDesigns, type ExampleMemo } from './example-widget.js'

/** The most the device search returns in a page: the example is picked from the first one. */
const EXAMPLE_QUERY: DeviceSearchQuery = { limit: 200 }

export function ExampleWidgetSeeder(): null {
  const { t } = useTranslation()
  const hubKey = useServerScopeStore((s) => s.serverId)
  const raw = useWidgetDesignsStore((s) => s.raw)
  const scopedTo = useWidgetDesignsStore((s) => (s.hydrated ? s.serverId : null))
  const syncState = useAccountSyncStore((s) => s.status.state)
  const syncedFor = useAccountSyncStore((s) => s.status.syncedFor)
  const answered = hubAnsweredNoDesigns({ hubKey, scopedTo, raw, syncState, syncedFor }) === null
  const search = useDeviceValueSearch(EXAMPLE_QUERY, answered, hubKey)
  const devices = search.first === undefined || search.isError ? undefined : search.items
  const memo = useRef<ExampleMemo>({ seededFor: null, lastReason: null })

  useEffect(() => {
    attemptExampleSeed({ hubKey, scopedTo, raw, syncState, syncedFor, devices }, memo.current, {
      rawNow: () => useWidgetDesignsStore.getState().raw,
      write: (list) => useWidgetDesignsStore.getState().setDesigns(list),
      nameOf: (name) => t('v2.widgets.example.name', { name }),
      say: (message, data, deviceId) => log.info('app', message, deviceId === undefined ? data : { ...data, tags: { deviceId } }),
    })
  }, [hubKey, scopedTo, raw, syncState, syncedFor, devices, t])

  return null
}
