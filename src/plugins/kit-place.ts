/**
 * useKitPlace — where a person IS in an app that keeps its page in its own state (host API 35, planning#1685): the open
 * rule, the room. The app uses it as that state, and the host brings it back when the app is opened again, also after a
 * restart. A link ends it, so a CHOICE that has to survive one (which network, which controller) is not a place: that is
 * `useKitStorage`. The rules are `kit-place-scope.ts`; an app with a `NavigationContainer` needs none of it.
 */
import { useCallback, useContext, useMemo, useState, useSyncExternalStore } from 'react'

import { createKitPlaceScope, KitPlaceContext } from './kit-place-scope.js'

/** Short, plain JSON. */
export type KitPlaceValue = string | number | boolean | readonly KitPlaceValue[] | { readonly [member: string]: KitPlaceValue | null | undefined }

export interface KitPlace {
  /** `false` while what was remembered is not read yet: neither a place nor "none". It becomes `true` within a second. */
  readonly ready: boolean
  /** The place, or `null` for none. It may come from an older version of the app: check it before using it. */
  readonly value: unknown
  /** The person is here now; `null`: nowhere to come back to. Never throws, and stays the same function until a link opens the app. */
  readonly set: (value: KitPlaceValue | null) => void
}

export function useKitPlace(name: string): KitPlace {
  const frame = useContext(KitPlaceContext)
  // Outside a frame (a gallery, a test) it is plain state.
  const [own] = useState(() => createKitPlaceScope(null, { appId: '', restore: false, acted: { current: false } }))
  const scope = frame ?? own
  const watch = useCallback((onChange: () => void) => scope.watch(name, onChange), [scope, name])
  const read = useCallback(() => scope.read(name), [scope, name])
  const state = useSyncExternalStore(watch, read, read)
  const set = useCallback((value: KitPlaceValue | null): void => scope.set(name, value), [scope, name])
  return useMemo(() => ({ ready: state.ready, value: state.value, set }), [state, set])
}
