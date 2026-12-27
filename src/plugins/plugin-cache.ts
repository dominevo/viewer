/**
 * plugin-cache — where a downloaded plugin source is kept between launches, keyed by
 * `hub|addon|asset@build`. A new build is a new key, so nothing is ever invalidated. Which copy opens and which
 * go is decided above it: `held-builds.ts` on a phone, `plugin-loader.ts` in a browser.
 *
 * Native: a file under the document directory. Web: memory, backed by the Cache API where the
 * browser has one. A cache that fails is a miss, never an error (the loader treats it so).
 */
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'

export interface PluginCache {
  get(key: string): Promise<string | null>
  set(key: string, source: string): Promise<void>
  remove(key: string): Promise<void>
  /** Every key held. */
  keys(): Promise<readonly string[]>
}

export function createMemoryPluginCache(): PluginCache {
  const store = new Map<string, string>()
  return {
    get: async (key) => store.get(key) ?? null,
    set: async (key, source) => {
      store.set(key, source)
    },
    remove: async (key) => {
      store.delete(key)
    },
    keys: async () => [...store.keys()],
  }
}

const DIR_NAME = 'plugins/'

/** A key as a file name: no separators, and no collision between two different keys (`$` is always escaped by `encodeURIComponent`). */
export function cacheFileName(key: string): string {
  return `${encodeURIComponent(key).replace(/%/g, '$')}.js`
}

/** The key a file name stands for; `null` for a file this cache did not write. */
export function keyOfCacheFile(name: string): string | null {
  if (!name.endsWith('.js')) return null
  try {
    return decodeURIComponent(name.slice(0, -3).replace(/\$/g, '%'))
  } catch {
    return null
  }
}

function createFilePluginCache(root: string): PluginCache {
  const dir = `${root}${DIR_NAME}`
  const pathOf = (key: string): string => `${dir}${cacheFileName(key)}`
  return {
    get: async (key) => {
      const info = await FileSystem.getInfoAsync(pathOf(key))
      return info.exists ? FileSystem.readAsStringAsync(pathOf(key)) : null
    },
    set: async (key, source) => {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true })
      // Written aside and moved: a phone that dies half way must not leave half a bundle under a good name.
      const part = `${pathOf(key)}.part`
      await FileSystem.writeAsStringAsync(part, source)
      await FileSystem.deleteAsync(pathOf(key), { idempotent: true })
      await FileSystem.moveAsync({ from: part, to: pathOf(key) })
    },
    remove: async (key) => {
      await FileSystem.deleteAsync(pathOf(key), { idempotent: true })
    },
    keys: async () => {
      const info = await FileSystem.getInfoAsync(dir)
      if (!info.exists) return []
      return (await FileSystem.readDirectoryAsync(dir)).map(keyOfCacheFile).filter((k): k is string => k !== null)
    },
  }
}

const WEB_CACHE_NAME = 'dominevo-plugins'

/** Memory in front of the browser Cache API; the cached entry is keyed by a synthetic same-origin URL. */
function createWebPluginCache(): PluginCache {
  const memory = createMemoryPluginCache()
  const storage = (): Promise<Cache> | null => (typeof caches === 'undefined' ? null : caches.open(WEB_CACHE_NAME))
  const requestOf = (key: string): string => `/__plugin-cache/${encodeURIComponent(key)}`
  return {
    get: async (key) => {
      const hit = await memory.get(key)
      if (hit !== null) return hit
      const cache = await storage()
      const response = cache === null ? undefined : await cache.match(requestOf(key))
      if (response === undefined) return null
      const text = await response.text()
      await memory.set(key, text)
      return text
    },
    set: async (key, source) => {
      await memory.set(key, source)
      const cache = await storage()
      if (cache !== null) await cache.put(requestOf(key), new Response(source))
    },
    remove: async (key) => {
      await memory.remove(key)
      const cache = await storage()
      if (cache !== null) await cache.delete(requestOf(key))
    },
    keys: async () => {
      const cache = await storage()
      const stored = cache === null ? [] : (await cache.keys()).map((r) => decodeURIComponent(new URL(r.url, 'http://x').pathname.replace('/__plugin-cache/', '')))
      return [...new Set([...(await memory.keys()), ...stored])]
    },
  }
}

let shared: PluginCache | null = null

/** The process-wide cache for this platform. */
export function pluginCache(): PluginCache {
  if (shared === null) {
    const root = FileSystem.documentDirectory
    shared = Platform.OS === 'web' || root === null ? createWebPluginCache() : createFilePluginCache(root)
  }
  return shared
}
