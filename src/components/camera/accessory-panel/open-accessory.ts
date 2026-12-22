/** Opening a device from the accessory panel: the host's in-place detail when it has one, else the device route. */
import type { useRouter } from 'expo-router'

import { noteDeviceEmbedTap } from '../../../device-embed/device-embed-timing.js'
import type { AccessoryPanelRow } from '../../../accessories/accessory-panel-rows.js'
import { deviceRoute } from '../../../remote/device-route.js'

export function openAccessory(
  row: AccessoryPanelRow,
  router: ReturnType<typeof useRouter>,
  onOpenDetails: ((row: AccessoryPanelRow) => void) | undefined,
): void {
  noteDeviceEmbedTap(row.device.id)
  if (onOpenDetails !== undefined) onOpenDetails(row)
  else router.push(deviceRoute(row.device.id, row.label, row.device.type))
}
