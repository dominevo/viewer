/**
 * The favourites the phone and the Apple Watch share (planning#1242 S2). The list is the phone's
 * (`camera-favourites-store`, device ids per hub). The phone queues it for the watch; a star toggled on the watch comes
 * back as an edit, queued with guaranteed delivery. The phone applies the edit to its store and sends the list again,
 * naming the edit ids it handled so the watch stops showing them as pending.
 *
 * An edit names the hub of the list it was made on; the phone applies it only when that is the hub it holds now, and
 * otherwise acknowledges it as skipped. The handled ids are kept per hub across launches, so a redelivered transfer is
 * never applied twice and an acknowledgement is never lost.
 *
 * Pure of the native module and of React: the dependencies are injected, so the rules are testable.
 */

import type { AppCameraPrefs } from '../store/camera-prefs-store.js'

/** Edit ids remembered for the acknowledgement; older ones belong to an edit the watch has long since dropped. */
export const MAX_APPLIED = 32

export interface WatchFavouriteEdit {
  readonly editId: string
  readonly deviceId: number
  readonly on: boolean
  /** The hub the watch's list was for; empty when the watch had no list yet. */
  readonly hub: string
}

/** Reads what crossed WatchConnectivity as untrusted input: anything but a well-formed edit is null. */
export function parseFavouriteEdit(body: unknown): WatchFavouriteEdit | null {
  if (typeof body !== 'object' || body === null) return null
  if (Reflect.get(body, 'kind') !== 'watch-fav-edit') return null
  const editId: unknown = Reflect.get(body, 'editId')
  const deviceId: unknown = Reflect.get(body, 'deviceId')
  const on: unknown = Reflect.get(body, 'on')
  const hub: unknown = Reflect.get(body, 'hub')
  if (typeof editId !== 'string' || editId === '') return null
  if (typeof deviceId !== 'number' || !Number.isSafeInteger(deviceId) || deviceId < 0) return null
  if (typeof on !== 'boolean') return null
  return { editId, deviceId, on, hub: typeof hub === 'string' ? hub : '' }
}

/** True when the body says a watch with the app is now reachable for a list (activated, paired, installed). */
export function isWatchReady(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false
  return Reflect.get(body, 'kind') === 'watch-state' && Reflect.get(body, 'paired') === true && Reflect.get(body, 'installed') === true
}

/** The renames the phone keeps, as the watch reads them: device id (a string) → name; only cameras that HAVE one. */
export type WatchNames = Readonly<Record<string, string>>

export function localNamesOf(byId: AppCameraPrefs['byId']): WatchNames {
  const names: Record<string, string> = {}
  for (const [id, pref] of Object.entries(byId)) {
    const name = pref.localName?.trim()
    if (name !== undefined && name !== '') names[id] = name
  }
  return names
}

export function sameNames(a: WatchNames, b: WatchNames): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

export interface WatchFavouritesDeps {
  readonly ids: () => ReadonlySet<number>
  /** The opaque id of the hub `ids` belong to; null before the store is scoped. */
  readonly hub: () => string | null
  /** The phone's camera renames, sent with the list so the watch shows the same names. */
  readonly names: () => WatchNames
  /** The phone's saved camera order (`viewer.cameras`): the watch lists its cameras by the same arrangement. */
  readonly order: () => readonly number[]
  readonly setMember: (deviceId: number, on: boolean) => void
  /** Queues the list for the watch; false when no watch can receive it. */
  readonly send: (
    ids: readonly number[],
    applied: readonly string[],
    hub: string,
    names: WatchNames,
    order: readonly number[],
  ) => Promise<boolean>
  /** The handled edit ids kept for a hub. */
  readonly loadApplied: (hub: string) => Promise<readonly string[]>
  readonly saveApplied: (hub: string, applied: readonly string[]) => void
}

export interface WatchFavouritesSync {
  /** Handles what the watch sent (an edit, or its state); true when it was one of those. Calls run one after another. */
  readonly receive: (body: unknown) => Promise<boolean>
  /** Sends the current list (after the store changed, or at start). */
  readonly push: () => Promise<void>
}

export function createWatchFavouritesSync(deps: WatchFavouritesDeps): WatchFavouritesSync {
  const appliedByHub = new Map<string, readonly string[]>()
  let queue: Promise<unknown> = Promise.resolve()

  const appliedOf = async (hub: string): Promise<readonly string[]> => {
    const held = appliedByHub.get(hub)
    if (held !== undefined) return held
    const loaded = await deps.loadApplied(hub)
    appliedByHub.set(hub, loaded)
    return loaded
  }

  const sendList = async (hub: string): Promise<void> => {
    await deps.send([...deps.ids()], await appliedOf(hub), hub, deps.names(), deps.order())
  }

  const push = (): Promise<void> => {
    const hub = deps.hub()
    if (hub === null) return Promise.resolve()
    return sendList(hub)
  }

  const handleEdit = async (edit: WatchFavouriteEdit): Promise<void> => {
    const hub = deps.hub()
    if (hub === null) return
    const applied = await appliedOf(hub)
    // A transfer delivered twice is handled once: a second apply could undo a newer phone-side change.
    if (!applied.includes(edit.editId)) {
      // Recorded before the store changes: the store's own change notification sends a list too, naming this edit.
      const next = [...applied, edit.editId].slice(-MAX_APPLIED)
      appliedByHub.set(hub, next)
      deps.saveApplied(hub, next)
      if (edit.hub === hub) deps.setMember(edit.deviceId, edit.on)
    }
    await sendList(hub)
  }

  const receive = (body: unknown): Promise<boolean> => {
    const edit = parseFavouriteEdit(body)
    const ready = edit === null && isWatchReady(body)
    if (edit === null && !ready) return Promise.resolve(false)
    const job = queue.then(() => (edit === null ? push() : handleEdit(edit)))
    queue = job.catch(() => undefined)
    return job.then(() => true, () => true)
  }

  return { receive, push }
}
