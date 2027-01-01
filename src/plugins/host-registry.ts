/**
 * host-registry — the modules a downloaded plugin bundle may `require`, and the host API version
 * that names them (`docs/plugin-host-api.md`).
 *
 * Pure: the registry is built from a map handed in (`host-modules.ts` holds the real one), so the
 * rules here run under node. A bundle asking for anything else gets a refusal that names the module
 * and the API, never `undefined`.
 */

/** The contract version this build of the viewer implements. A bundle built for a newer one is refused. */
export const HOST_API = 40

/** The ids a plugin may require at host API 2 to 40 (API 1 bundles use the first ten; API 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38 and 39 add no id, only kit exports and props; API 5 adds `react-native-webview`, native only, and API 37 `react-native-svg`; `dominevo-media-device` came without a bump: a plugin only ever loads it with `import()`). */
export const HOST_MODULE_IDS = [
  'react',
  'react-native',
  'react-native-video',
  'expo-image',
  'react-native-safe-area-context',
  'expo-linear-gradient',
  '@tanstack/react-query',
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@dominevo/viewer-kit',
  '@react-native-async-storage/async-storage',
  'expo-screen-orientation',
  'react-native-volume-manager',
  'react-native-webview',
  'react-native-svg',
  'dominevo-media-device',
] as const

export type HostModuleId = (typeof HOST_MODULE_IDS)[number]

/** Module id → the module object the bundle receives. */
export type HostModules = Readonly<Partial<Record<HostModuleId, unknown>>>

export type HostRequire = (id: string) => unknown

/** Modules loaded on first `require`: the native ones a binary may lack, so one missing never breaks the others. */
export type LazyHostModules = Readonly<Partial<Record<HostModuleId, () => unknown>>>

export function createHostRequire(modules: HostModules, lazy: LazyHostModules = {}, onLoadError: (id: string, error: unknown) => void = () => undefined): HostRequire {
  const loaded = new Map<string, unknown>()
  return (id: string): unknown => {
    if (Object.prototype.hasOwnProperty.call(modules, id)) return (modules as Readonly<Record<string, unknown>>)[id]
    if (Object.prototype.hasOwnProperty.call(lazy, id)) {
      if (loaded.has(id)) return loaded.get(id)
      const load = (lazy as Readonly<Record<string, () => unknown>>)[id]
      if (load === undefined) throw new Error(`module ${id} is not provided by this app (host API ${HOST_API})`)
      try {
        const module = load()
        loaded.set(id, module)
        return module
      } catch (error) {
        onLoadError(id, error)
        throw new Error(`module ${id} is not available in this build of the app (host API ${HOST_API})`)
      }
    }
    throw new Error(`module ${id} is not provided by this app (host API ${HOST_API})`)
  }
}
