/**
 * host-registry — the modules a downloaded plugin bundle may `require`, and the host API version
 * that names them (`docs/plugin-host-api.md`).
 *
 * Pure: the registry is built from a map handed in (`host-modules.ts` holds the real one), so the
 * rules here run under node. A bundle asking for anything else gets a refusal that names the module
 * and the API, never `undefined`.
 */

/** The contract version this build of the viewer implements. A bundle built for a newer one is refused. */
export const HOST_API = 2

/** The ids a plugin may require at host API 2 (API 1 bundles use the first ten). */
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
] as const

export type HostModuleId = (typeof HOST_MODULE_IDS)[number]

/** Module id → the module object the bundle receives. */
export type HostModules = Readonly<Partial<Record<HostModuleId, unknown>>>

export type HostRequire = (id: string) => unknown

export function createHostRequire(modules: HostModules): HostRequire {
  return (id: string): unknown => {
    if (Object.prototype.hasOwnProperty.call(modules, id)) return (modules as Readonly<Record<string, unknown>>)[id]
    throw new Error(`module ${id} is not provided by this app (host API ${HOST_API})`)
  }
}
