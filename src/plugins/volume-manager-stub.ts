/**
 * volume-manager-stub — `react-native-volume-manager` as a plugin sees it. The package is a
 * no-op on the web, but a build without its native side throws on every call; the plugin gets the
 * same API with no-ops wherever the real one cannot work, so a volume swipe simply does nothing.
 */
export interface VolumeManagerApi {
  readonly getVolume: (...args: never[]) => Promise<{ readonly volume: number }>
  readonly setVolume: (...args: never[]) => Promise<void>
}

export const volumeManagerStub: VolumeManagerApi = {
  getVolume: async () => ({ volume: 0 }),
  setVolume: async () => undefined,
}

/** The real module off the web, the stub on it (the web build has no system volume to move). */
export function volumeManagerFor(platform: string, real: () => object): object {
  return platform === 'web' ? volumeManagerStub : real()
}
