/**
 * The confirmation word a device link carries (`device/<id>?confirm=<word>`, planning#1417): the widget's primary needed a
 * prompt (unlock, disarm, a garage door, the siren), so the device page opens on it. A word outside the hub's list is no
 * prompt: the page opens plain. The link only ARMS the prompt once; the user confirms inside the page, and nothing runs here.
 */
export const DEVICE_CONFIRM_WORDS = ['unlock', 'disarm', 'garage-open', 'garage-close', 'siren'] as const

export type DeviceConfirmWord = (typeof DEVICE_CONFIRM_WORDS)[number]

export function parseDeviceConfirm(raw: unknown): DeviceConfirmWord | null {
  return DEVICE_CONFIRM_WORDS.find((word) => word === raw) ?? null
}
