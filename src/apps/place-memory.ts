// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * place-memory — where a person was in each app, kept on this device across an app switch, a server switch, a
 * restart and an app update (planning#1685). The rules are `place-model.ts`; this file holds the copies.
 *
 * One document per hub, stamped with the person it belongs to (as `data/app-list-cache.ts`): somebody else's is never
 * read, and {@link PlaceMemory.forget} removes it with the rest of his data. Several windows of a browser share it: each
 * writes only the places IT moved, and none writes a document that is gone or somebody else's by now. A session is one sign-in to one hub, and
 * every read and write goes through it, so a screen still mounted from the session before cannot write into the next.
 * A token that names nobody keeps its places in memory only.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

import { userIdOf } from '../auth/session-token.js'
import type { KvStore } from '../connection/server-store.js'
import { log } from '../lib/logger.js'
import { pruneRoutes, withRouteKey, type StoredState } from '../plugins/plugin-nav-memory.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { boundKitPlaces, boundPlaces, isSectionId, kitPlaceId, MAX_FAILED_OPENINGS, MAX_PLAYING_NAMES, NO_PLACES, parsePlaces, placesOwner, serializePlaces, storableKitPlace, storableNavState, type KitPlaceEntry, type NavPlaceEntry, type PlacesDoc, type TextPlaceEntry } from './place-model.js'

export const APP_PLACES_STORAGE_KEY = 'dominevo.v2.app-places'
/** How long a move waits for the next one before it is written. */
export const PLACES_WRITE_DELAY_MS = 400
/** The longest an app waits for the stored places: past it, it opens at its start. */
export const PLACES_READ_WAIT_MS = 500

/** How an opening on a remembered place went. */
export interface PlaceOpening {
  /** The app is being opened on the remembered place: counted, and on disk at once, until {@link opened}. */
  readonly opening: () => void
  /** It works, or the person left before it could tell. */
  readonly opened: () => void
}

/** A remembered place that is one text. */
interface TextMemory extends PlaceOpening {
  /** The place to open on; `null` when there is none, or when opening on it kept failing (it is dropped then). */
  readonly recall: () => string | null
  readonly remember: (path: string) => void
  readonly forget: () => void
}

/** The remembered page of one framed app. */
export type FrameMemory = TextMemory
/** The remembered section of one native app that has a section bar (`plugins/app-sections-scope.ts`). */
export type SectionMemory = TextMemory

/** The remembered navigation state of one native app. */
export interface NavMemory extends PlaceOpening {
  readonly recall: () => StoredState | undefined
  readonly remember: (state: StoredState | undefined) => void
  /** The route must not come back by itself. */
  readonly markNonRestorable: (routeKey: string, routeName: string) => void
  readonly forget: () => void
}

/** What one app keeps under one name of its own (`plugins/kit-place.ts`). */
export interface KitPlaceMemory extends PlaceOpening {
  /** `null` when there is none, or when opening on it kept failing (it is dropped then). */
  readonly recall: () => unknown
  /** Answers whether it could be kept; one that cannot be leaves nothing remembered. */
  readonly remember: (value: unknown) => boolean
  readonly forget: () => void
}

export interface PlaceSession {
  /** Whether the stored places have been read. */
  readonly loaded: () => boolean
  /** Resolves once the stored places are read, or after {@link PLACES_READ_WAIT_MS}. Never rejects. */
  readonly ready: () => Promise<void>
  readonly frame: (appId: string) => FrameMemory
  /** `build` is the version of the app that runs: what it said about its routes holds for that version. */
  readonly nav: (addonId: string, appId: string, build: string) => NavMemory
  readonly section: (addonId: string, appId: string) => SectionMemory
  readonly place: (addonId: string, appId: string, name: string) => KitPlaceMemory
  /** The entry of the Viewer's own bottom bar (`viewer-section.ts`). */
  readonly viewer: () => SectionMemory
}

interface LiveNav {
  readonly state: StoredState | undefined
  readonly marked: ReadonlySet<string>
}

interface Held extends PlaceSession {
  readonly serverId: string
  readonly flush: () => Promise<void>
  /** Nothing is read from or written by this session any more. */
  readonly close: () => void
}

export interface PlaceMemory {
  /** The session of `token` on `serverId`; the same one for the same pair. `null` when nobody is signed in. */
  readonly session: (serverId: string | null, token: string | null) => PlaceSession | null
  /** Write what still waits: the app may be ended after this. */
  readonly flush: () => Promise<void>
  /** The person who used `serverId` here has left it. */
  readonly forget: (serverId: string) => Promise<void>
}

const without = <T>(entries: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(entries).filter(([at]) => at !== key))

const reason = (e: unknown): { readonly error: string } => ({ error: e instanceof Error ? e.message : String(e) })

export function createPlaceMemory(kv: KvStore, now: () => number = Date.now): PlaceMemory {
  const sessions = new Map<string, Held>()
  /** One line of storage work per hub: a removal is never overtaken by a write that started before it. */
  const lines = new Map<string, Promise<unknown>>()

  function inLine<T>(serverId: string, work: () => Promise<T>): Promise<T> {
    const run = (lines.get(serverId) ?? Promise.resolve()).then(work, work)
    lines.set(serverId, run.catch(() => undefined))
    return run
  }

  function open(serverId: string, userId: string | null): Held {
    const key = scopedStorageKey(APP_PLACES_STORAGE_KEY, serverId)
    let doc: PlacesDoc = NO_PLACES
    let closed = false
    let loaded = userId === null
    let dirty = false
    let timer: ReturnType<typeof setTimeout> | undefined
    /** A write asked for at once is on its way: what else changes in the same moment goes with it. */
    let writing = false
    // Moved or dropped by this session: what is on disk for them is older, or another window's.
    const touched = new Set<string>()
    const live = new Map<string, LiveNav>()

    const write = async (): Promise<void> => {
      clearTimeout(timer)
      timer = undefined
      if (!dirty || !loaded || closed || userId === null) return
      dirty = false
      try {
        await inLine(serverId, async () => {
          const raw = await kv.getItem(key)
          if (closed) return
          // Written when this session began, so it was removed since: the person signed out in another window.
          if (placesOwner(raw) !== userId) {
            log.warn('apps', 'where the person was is not saved: the stored places are not theirs any more')
            return
          }
          await kv.setItem(key, serializePlaces(over(parsePlaces(raw, userId)), userId))
        })
      } catch (e) {
        log.warn('apps', 'where the person was could not be saved', reason(e))
      }
    }

    /** What is stored, with this session's own moves over it. */
    const over = (stored: PlacesDoc): PlacesDoc => {
      const merge = <T extends { readonly at: number; readonly tries: number }>(kind: keyof PlacesDoc, older: Readonly<Record<string, T>>, mine: Readonly<Record<string, T>>, bound: (entries: Readonly<Record<string, T>>) => Readonly<Record<string, T>> = boundPlaces): Readonly<Record<string, T>> => {
        const isMine = ([at]: readonly [string, T]): boolean => touched.has(`${kind}:${at}`)
        return bound(Object.fromEntries([...Object.entries(older).filter((entry) => !isMine(entry)), ...Object.entries(mine).filter(isMine)]))
      }
      return { frames: merge('frames', stored.frames, doc.frames), navs: merge('navs', stored.navs, doc.navs), sections: merge('sections', stored.sections, doc.sections), places: merge('places', stored.places, doc.places, boundKitPlaces) }
    }

    const read = async (user: string): Promise<void> => {
      let stored: PlacesDoc = NO_PLACES
      try {
        stored = await inLine(serverId, async () => {
          const raw = await kv.getItem(key)
          // From here on, no document means it was removed.
          if (!closed && placesOwner(raw) !== user) await kv.setItem(key, serializePlaces(NO_PLACES, user))
          return parsePlaces(raw, user)
        })
      } catch (e) {
        log.warn('apps', 'where the person was could not be read', reason(e))
      }
      if (closed) return
      doc = over(stored)
      loaded = true
      if (dirty) void write()
    }
    const reading = userId === null ? Promise.resolve() : read(userId)

    // An app that shows several places counts them all in one moment: one write, not one of the whole document for each.
    const writeSoon = (): void => {
      if (writing) return
      writing = true
      void Promise.resolve().then(() => {
        writing = false
        return write()
      })
    }

    const change = (next: PlacesDoc, at: string, soon: boolean): void => {
      if (closed) return
      doc = next
      touched.add(at)
      dirty = true
      if (soon) writeSoon()
      else timer ??= setTimeout(() => void write(), PLACES_WRITE_DELAY_MS)
    }

    const text = (kind: 'frames' | 'sections', id: string): TextMemory => {
      const at = `${kind}:${id}`
      const held = (): TextPlaceEntry | undefined => (closed ? undefined : doc[kind][id])
      const put = (entry: TextPlaceEntry, soon: boolean): void => change({ ...doc, [kind]: boundPlaces({ ...doc[kind], [id]: entry }) }, at, soon)
      // Nothing held before the read landed is not "nothing stored": an app at its start says nothing about it.
      const forget = (): void => {
        if (held() !== undefined) change({ ...doc, [kind]: without(doc[kind], id) }, at, true)
      }
      const tried = (tries: number): void => {
        const entry = held()
        if (entry !== undefined && entry.tries !== tries) put({ ...entry, tries }, true)
      }
      return {
        recall: () => {
          const entry = held()
          if (entry === undefined) return null
          if (entry.tries < MAX_FAILED_OPENINGS) return entry.path
          log.warn('apps', 'the remembered place did not open; starting at the root', { kind, app: id, tries: entry.tries })
          forget()
          return null
        },
        remember: (path) => {
          if (kind === 'sections' && !isSectionId(path)) return
          const entry = held()
          if (entry?.path !== path) put({ path, tries: entry?.tries ?? 0, at: now() }, false)
        },
        forget,
        opening: () => tried((held()?.tries ?? 0) + 1),
        opened: () => tried(0),
      }
    }

    const nav = (addonId: string, appId: string, build: string): NavMemory => {
      const id = `${addonId}|${appId}`
      const at = `navs:${id}`
      const held = (): NavPlaceEntry | undefined => (closed ? undefined : doc.navs[id])
      const put = (entry: NavPlaceEntry, soon: boolean): void => change({ ...doc, navs: boundPlaces({ ...doc.navs, [id]: entry }) }, at, soon)
      const playingNow = (): readonly string[] => {
        const entry = held()
        return entry?.build === build ? entry.playing : []
      }
      /** The disk copy follows the live one: without the routes that said no, by key and by the names learnt so far. */
      const keep = (next: LiveNav, playing: readonly string[], soon: boolean): void => {
        if (closed) return
        live.set(id, next)
        const allowed = next.state === undefined ? undefined : pruneRoutes(next.state, next.marked)
        put({ state: allowed === undefined ? undefined : storableNavState(allowed, new Set(playing)), playing, build, tries: next.state === undefined ? 0 : (held()?.tries ?? 0), at: now() }, soon)
      }
      const forget = (): void => {
        if (held() !== undefined) keep({ state: undefined, marked: new Set() }, playingNow(), true)
      }
      const tried = (tries: number): void => {
        const entry = held()
        if (entry !== undefined && entry.tries !== tries) put({ ...entry, tries }, true)
      }
      return {
        recall: () => {
          const entry = held()
          if (entry === undefined) return undefined
          if (entry.tries >= MAX_FAILED_OPENINGS) {
            log.warn('plugin', 'the remembered place did not open; starting fresh', { appId, tries: entry.tries })
            forget()
            return undefined
          }
          const here = live.get(id)
          if (here === undefined) return entry.state
          return here.state === undefined ? undefined : pruneRoutes(here.state, here.marked)
        },
        remember: (state) => keep({ state, marked: live.get(id)?.marked ?? new Set() }, playingNow(), false),
        markNonRestorable: (routeKey, routeName) => {
          const here = live.get(id)
          const playing = playingNow()
          const names = playing.includes(routeName) ? playing : [...playing, routeName].slice(-MAX_PLAYING_NAMES)
          // At once: the app may be ended while this route plays.
          const state = here === undefined ? held()?.state : here.state
          keep({ state: state === undefined ? undefined : withRouteKey(state, routeName, routeKey), marked: new Set([...(here?.marked ?? []), routeKey]) }, names, true)
        },
        forget,
        opening: () => tried((held()?.tries ?? 0) + 1),
        opened: () => tried(0),
      }
    }

    const place = (addonId: string, appId: string, name: string): KitPlaceMemory => {
      const id = kitPlaceId(addonId, appId, name)
      const at = `places:${id}`
      const held = (): KitPlaceEntry | undefined => (closed ? undefined : doc.places[id])
      const put = (entry: KitPlaceEntry, soon: boolean): void => change({ ...doc, places: boundKitPlaces({ ...doc.places, [id]: entry }) }, at, soon)
      const forget = (): void => {
        // Said before the disk answered, it holds for what is on it as well.
        if (!loaded || held() !== undefined) change({ ...doc, places: without(doc.places, id) }, at, true)
      }
      const tried = (tries: number): void => {
        const entry = held()
        if (entry !== undefined && entry.tries !== tries) put({ ...entry, tries }, true)
      }
      return {
        recall: () => {
          const entry = held()
          if (entry === undefined) return null
          if (entry.tries < MAX_FAILED_OPENINGS) return entry.value
          log.warn('plugin', 'the remembered place did not open; starting without it', { appId, tries: entry.tries })
          forget()
          return null
        },
        remember: (value) => {
          const kept = storableKitPlace(name, value)
          if (kept === null) forget()
          else put({ value: kept.value, tries: held()?.tries ?? 0, at: now() }, false)
          return kept !== null
        },
        forget,
        opening: () => tried((held()?.tries ?? 0) + 1),
        opened: () => tried(0),
      }
    }

    return {
      serverId,
      loaded: () => loaded,
      ready: () => {
        if (loaded) return Promise.resolve()
        let wait: ReturnType<typeof setTimeout> | undefined
        const late = new Promise<void>((resolve) => {
          wait = setTimeout(resolve, PLACES_READ_WAIT_MS)
        })
        return Promise.race([reading, late]).finally(() => clearTimeout(wait))
      },
      frame: (appId) => text('frames', appId),
      nav,
      section: (addonId, appId) => text('sections', `${addonId}|${appId}`),
      place,
      viewer: () => text('sections', 'viewer'),
      flush: write,
      close: () => {
        closed = true
        clearTimeout(timer)
        live.clear()
        doc = NO_PLACES
      },
    }
  }

  const on = (serverId: string): readonly Held[] => [...sessions.values()].filter((held) => held.serverId === serverId)

  return {
    session: (serverId, token) => {
      if (serverId === null || token === null) return null
      const id = JSON.stringify([serverId, token])
      const known = sessions.get(id)
      if (known !== undefined) return known
      // A new sign-in on this hub: the one before writes its last move and is over.
      for (const older of on(serverId)) {
        void older.flush().finally(older.close)
      }
      const opened = open(serverId, userIdOf(token))
      sessions.set(id, opened)
      return opened
    },
    flush: async () => {
      await Promise.all([...sessions.values()].map((held) => held.flush()))
    },
    forget: async (serverId) => {
      for (const held of on(serverId)) held.close()
      await inLine(serverId, () => kv.removeItem(scopedStorageKey(APP_PLACES_STORAGE_KEY, serverId)))
    },
  }
}

export const placeMemory: PlaceMemory = createPlaceMemory({
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
})
