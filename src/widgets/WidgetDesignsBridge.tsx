/**
 * WidgetDesignsBridge — keeps the iPhone widgets' design list (the App Group
 * file) equal to the valid designs of the account's `viewer.widgets` value of
 * the bound hub (planning#1353), with its system widgets (planning#1667). iOS only; a no-op on a binary built before the
 * design widget (`writeWidgetDesigns` is absent there). Renders nothing.
 */
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useRegisteredSlotHubKey } from '../notifications/registration/use-registered-slot.js'
import { useActiveServerId } from '../store/server-scope.js'
import { useSystemWidgetsStore } from '../store/system-widgets-store.js'
import { useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { writeWidgetDesignsToNative } from './write-widget-designs.js'

export function WidgetDesignsBridge(): null {
  const hubKey = useActiveServerId()
  const raw = useWidgetDesignsStore((s) => s.raw)
  const scopedTo = useWidgetDesignsStore((s) => (s.hydrated ? s.serverId : null))
  const system = useSystemWidgetsStore((s) => s.raw)
  const systemScopedTo = useSystemWidgetsStore((s) => (s.hydrated ? s.serverId : null))

  // The slot the credential was registered in (planning#1364): a hub on the legacy slot is stamped `null`.
  const slotHubKey = useRegisteredSlotHubKey(hubKey)

  useEffect(() => {
    // Only a value that belongs to the bound hub: another hub's cache is never stamped with this hub's slot.
    if (Platform.OS !== 'ios' || hubKey === null || scopedTo !== hubKey || systemScopedTo !== hubKey || slotHubKey === undefined) return
    void (async () => {
      const kit = await import('dominevo-push-kit')
      await writeWidgetDesignsToNative(raw, slotHubKey, kit.writeWidgetDesigns, system)
    })()
  }, [raw, system, hubKey, scopedTo, systemScopedTo, slotHubKey])

  return null
}
