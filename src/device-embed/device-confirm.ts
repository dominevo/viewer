import { TILE_CONFIRMS, type TileConfirm } from '@dominevo/types/client'

/**
 * The confirmation word a device link carries (`device/<id>?confirm=<word>`, planning#1417): the widget's primary needed a
 * prompt (unlock, disarm, a garage door, the siren), so the device page opens on it. The words are the hub's own
 * (`TILE_CONFIRMS`); a word outside that list is no prompt: the page opens plain. The link only ARMS the prompt once; the
 * user confirms inside the page, and nothing runs here.
 */
export type DeviceConfirmWord = TileConfirm

export function parseDeviceConfirm(raw: unknown): DeviceConfirmWord | null {
  return TILE_CONFIRMS.find((word) => word === raw) ?? null
}
