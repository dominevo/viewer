/**
 * media-device-host — `dominevo-media-device` as a plugin sees it (planning#1762). Off the web a binary without the
 * native part refuses the load, so the plugin's `import()` rejects; a browser has no screen level and no outputs to
 * watch, and gets no-ops.
 */
import type { MediaDeviceApi } from '../../modules/dominevo-media-device/src/media-device.js'

export const mediaDeviceStub: MediaDeviceApi = {
  getBrightness: async () => 0,
  setBrightness: async () => undefined,
  restoreBrightness: async () => undefined,
  addOutputListener: () => ({ remove: () => undefined }),
}

export function mediaDeviceFor(platform: string, real: () => MediaDeviceApi | null): MediaDeviceApi {
  if (platform === 'web') return mediaDeviceStub
  const device = real()
  if (device === null) throw new Error('dominevo-media-device is not in this build of the app')
  return device
}
