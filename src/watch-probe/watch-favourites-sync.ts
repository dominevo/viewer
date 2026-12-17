/**
 * The favourites the phone and the Apple Watch share (planning#1242 S2). The list is the phone's
 * (`camera-favourites-store`, device ids per hub). The phone queues it for the watch; a star toggled on the watch comes
 * back as an edit, queued with guaranteed delivery. The phone applies the edit to its store and sends the list again,
 * naming the edit ids it applied so the watch stops showing them as pending.
 *
 * Pure of the native module and of React: the dependencies are injected, so the rules are testable.
 */

/** Edit ids remembered for the acknowledgement; older ones belong to an edit the watch has long since dropped. */
const MAX_APPLIED = 32

export interface WatchFavouriteEdit {
  readonly editId: string
  readonly deviceId: number
  readonly on: boolean
}

/** Reads what crossed WatchConnectivity as untrusted input: anything but a well-formed edit is null. */
export function parseFavouriteEdit(body: unknown): WatchFavouriteEdit | null {
  if (typeof body !== 'object' || body === null) return null
  if (Reflect.get(body, 'kind') !== 'watch-fav-edit') return null
  const editId: unknown = Reflect.get(body, 'editId')
  const deviceId: unknown = Reflect.get(body, 'deviceId')
  const on: unknown = Reflect.get(body, 'on')
  if (typeof editId !== 'string' || editId === '') return null
  if (typeof deviceId !== 'number' || !Number.isSafeInteger(deviceId) || deviceId < 0) return null
  if (typeof on !== 'boolean') return null
  return { editId, deviceId, on }
}

export interface WatchFavouritesDeps {
  readonly ids: () => ReadonlySet<number>
  readonly setMember: (deviceId: number, on: boolean) => void
  /** Queues the list for the watch; false when no watch can receive it. */
  readonly send: (ids: readonly number[], applied: readonly string[]) => Promise<boolean>
}

export interface WatchFavouritesSync {
  /** Applies the watch's edit when `body` is one; true when it was. */
  readonly receive: (body: unknown) => boolean
  /** Sends the current list (after the store changed, or at start). */
  readonly push: () => void
}

export function createWatchFavouritesSync(deps: WatchFavouritesDeps): WatchFavouritesSync {
  let applied: readonly string[] = []

  const push = (): void => {
    void deps.send([...deps.ids()], applied)
  }

  const receive = (body: unknown): boolean => {
    const edit = parseFavouriteEdit(body)
    if (edit === null) return false
    // A transfer delivered twice is applied once: a second apply could undo a newer phone-side change.
    if (!applied.includes(edit.editId)) {
      // Recorded first: the store's own change notification sends a list too, and it must already name this edit.
      applied = [...applied, edit.editId].slice(-MAX_APPLIED)
      deps.setMember(edit.deviceId, edit.on)
    }
    push()
    return true
  }

  return { receive, push }
}
