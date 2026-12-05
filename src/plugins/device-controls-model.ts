/**
 * device-controls-model — the one row a plugin's `DeviceControls` draws for a device id.
 *
 * The camera accessory panel composes MANY rows (links, local additions, prefs); a plugin sheet
 * has exactly one device and no local customisation, so the row is the device with the same label
 * and icon precedence the panel uses (`resolveAccessoryIconKey`), nothing else. Pure.
 */
import { resolveAccessoryIconKey, type AccessoryPanelDevice, type AccessoryPanelRow } from '../accessories/accessory-panel-rows.js'

export function singleDeviceRow(device: AccessoryPanelDevice, roleIcons: Readonly<Record<string, string>>): AccessoryPanelRow {
  return {
    device,
    origin: 'server',
    label: device.name,
    iconKey: resolveAccessoryIconKey({
      localIcon: undefined,
      displayIcon: device.displayIcon,
      role: device.role,
      roleIcons,
      type: device.type,
    }),
    hidden: false,
  }
}
