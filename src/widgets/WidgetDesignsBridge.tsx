/**
 * WidgetDesignsBridge — keeps the iPhone widgets' design list (the App Group
 * file) equal to the account's `viewer.widgets` designs of the bound hub
 * (planning#1353). iOS only; a no-op on a binary built before the design widget
 * (`writeWidgetDesigns` is absent there). Renders nothing.
 */
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useActiveServerId } from '../store/server-scope.js'
import { useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { writeWidgetDesignsToNative } from './write-widget-designs.js'

export function WidgetDesignsBridge(): null {
  const hubKey = useActiveServerId()
  const designs = useWidgetDesignsStore((s) => s.designs)
  const scopedTo = useWidgetDesignsStore((s) => (s.hydrated ? s.serverId : null))

  useEffect(() => {
    // Only a list that belongs to the bound hub: another hub's cache is never stamped with this hub's slot.
    if (Platform.OS !== 'ios' || hubKey === null || scopedTo !== hubKey) return
    void (async () => {
      const kit = await import('dominevo-push-kit')
      await writeWidgetDesignsToNative(designs, hubKey, kit.writeWidgetDesigns)
    })()
  }, [designs, hubKey, scopedTo])

  return null
}
