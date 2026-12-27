/**
 * held-files — the files behind the copies of each app, and where each one is (planning#909). A copy is kept under
 * `<family>@<build>`. One that could not be moved from the name its app had before is found where it still is.
 */
import { log } from '../lib/logger.js'
import { buildKey } from './held-index.js'
import type { PluginCache } from './plugin-cache.js'

export interface HeldFiles {
  /** The builds on the phone. Throws when they cannot be listed: that is not "none". */
  builds(family: string): Promise<readonly string[]>
  read(family: string, build: string): Promise<string | null>
  write(family: string, build: string, source: string): Promise<void>
  remove(family: string, build: string): Promise<void>
  /** Give a copy another build name, without writing it again. */
  rename(family: string, from: string, to: string): Promise<void>
  /**
   * Move every copy of `from` to `to`, by its name alone: no space is needed. A copy of `from` is deleted only when `to`
   * has the same build. `false`: some could not be moved, and are used from where they are. Throws when nothing could be listed.
   */
  moveAll(from: string, to: string): Promise<boolean>
}

export function createHeldFiles(cache: PluginCache): HeldFiles {
  /** By family: the name its copies had before, for as long as some may still have it. */
  const former = new Map<string, string>()
  /** By the name a copy should have: the one it has. */
  const elsewhere = new Map<string, string>()

  const under = (keys: readonly string[], family: string): readonly string[] => keys.filter((key) => key.startsWith(`${family}@`)).map((key) => key.slice(family.length + 1))
  const keyOf = (family: string, build: string): string => elsewhere.get(buildKey(family, build)) ?? buildKey(family, build)

  return {
    builds: async (family) => {
      const keys = await cache.keys()
      const own = under(keys, family)
      const before = former.get(family)
      if (before === undefined) return own
      const left = under(keys, before).filter((build) => !own.includes(build))
      for (const build of left) elsewhere.set(buildKey(family, build), buildKey(before, build))
      return [...own, ...left]
    },
    read: (family, build) => cache.get(keyOf(family, build)),
    write: async (family, build, source) => {
      await cache.set(buildKey(family, build), source)
      elsewhere.delete(buildKey(family, build))
    },
    remove: async (family, build) => {
      await cache.remove(keyOf(family, build))
      elsewhere.delete(buildKey(family, build))
    },
    rename: async (family, from, to) => {
      await cache.move(keyOf(family, from), buildKey(family, to))
      elsewhere.delete(buildKey(family, from))
    },
    moveAll: async (from, to) => {
      former.set(to, from)
      const keys = await cache.keys()
      let all = true
      for (const build of under(keys, from)) {
        const [old, now] = [buildKey(from, build), buildKey(to, build)]
        try {
          if (keys.includes(now)) await cache.remove(old)
          else await cache.move(old, now)
          elsewhere.delete(now)
        } catch (e) {
          all = false
          log.warn('plugin', 'an app copy could not be moved; it is used from where it is', { from: old, to: now, error: String(e) })
        }
      }
      if (all) former.delete(to)
      return all
    },
  }
}
