/**
 * ExampleWidgetSeeder — gives a hub that never had a widget designed one example design (planning#1353), so the
 * iPhone widget can be tried at once. Renders nothing; the rules are in `example-widget.ts`.
 *
 * Mounted inside the connection provider (it asks the hub for devices). It asks only once the hub has answered
 * "no designs": until then it does not even search.
 */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccountSyncStore } from '../account/account-sync-store.js'
import { useDeviceValueSearch, type DeviceSearchQuery } from '../components/device-value-picker/use-device-search.js'
import { log } from '../lib/logger.js'
import { useServerScopeStore } from '../store/server-scope.js'
import { useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { planSave } from './designer/widget-save.js'
import { decideExample, exampleDraft, hubAnsweredNoDesigns, type ExampleSkipReason } from './example-widget.js'

/** The most the device search returns in a page: the example is picked from the first one. */
const EXAMPLE_QUERY: DeviceSearchQuery = { limit: 200 }

export function ExampleWidgetSeeder(): null {
  const { t } = useTranslation()
  const hubKey = useServerScopeStore((s) => s.serverId)
  const raw = useWidgetDesignsStore((s) => s.raw)
  const scopedTo = useWidgetDesignsStore((s) => (s.hydrated ? s.serverId : null))
  const syncState = useAccountSyncStore((s) => s.status.state)
  const answered = hubAnsweredNoDesigns({ hubKey, scopedTo, raw, syncState }) === null
  const search = useDeviceValueSearch(EXAMPLE_QUERY, answered)
  const devices = search.first === undefined || search.isError ? undefined : search.items
  const seededFor = useRef<string | null>(null)
  const lastReason = useRef<ExampleSkipReason | null>(null)

  useEffect(() => {
    if (hubKey === null || seededFor.current === hubKey) return
    const decision = decideExample({ hubKey, scopedTo, raw, syncState, devices })
    if (decision.kind === 'skip') {
      // One line per change of reason, never one per render.
      if (lastReason.current !== decision.reason) log.info('app', 'example widget not seeded', { reason: decision.reason })
      lastReason.current = decision.reason
      return
    }
    // The store is read again: the list may have been written between the render and now.
    const store = useWidgetDesignsStore.getState()
    const plan = planSave(store.raw, store.raw === undefined, exampleDraft(decision.device, t('v2.widgets.example.name', { name: decision.device.name })))
    if (store.raw !== undefined || plan.kind !== 'ok') {
      log.info('app', 'example widget not seeded', { reason: store.raw !== undefined ? 'designs-exist' : plan.kind })
      return
    }
    seededFor.current = hubKey
    store.setDesigns(plan.list)
    log.info('app', 'example widget seeded', {})
  }, [hubKey, scopedTo, raw, syncState, devices, t])

  return null
}
