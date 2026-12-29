/**
 * `useKitImages(namespace)` — the photos a person adds to an app (planning#1665, `docs/plugin-host-api.md`).
 *
 * The app gets ids, sizes and an address to draw from, and never the original. Every method answers with a value; none
 * throws. They belong to the hub and the person of the moment they were asked for, like `useKitFiles`.
 */
import { useMemo } from 'react'
import { Linking, Platform } from 'react-native'

import { useServer } from '../app/ServerProvider.js'
import { useMe } from '../data/use-me.js'
import { addPhotos, type KitImagesAdded, type KitImageSource } from './kit-photo-add.js'
import { photoDesk } from './kit-photo-desk.js'
import { photoPickers } from './kit-photo-pickers.js'
import { kitPhotoStoreOf } from './kit-photos.js'
import { photoNamespace, type KitImageFound } from './kit-photos-model.js'

export type { KitImage, KitImageFound } from './kit-photos-model.js'
export type { KitImageProblem, KitImagesAdded, KitImageSource } from './kit-photo-add.js'

export interface KitImages {
  /** Where a photo can come from here, in the order to show them. Empty: draw no button. */
  readonly sources: readonly KitImageSource[]
  /** Only from a tap, and in a browser from the tap itself. Never more than `max`. */
  add(source: KitImageSource, max: number): Promise<KitImagesAdded>
  /** One answer per id, in the same order. */
  find(ids: readonly string[]): Promise<readonly KitImageFound[]>
  /** The app has these written down: they outlive this start of the app. `false`: not all of them do. */
  keep(ids: readonly string[]): Promise<boolean>
  /** `false`: one of them may still be here. */
  remove(ids: readonly string[]): Promise<boolean>
  /** The phone's settings of this app. `null` in a browser, which has none. */
  readonly openSystemSettings: (() => void) | null
}

const openSystemSettings = (): void => void Linking.openSettings().catch(() => undefined)

export function useKitImages(namespace: string): KitImages {
  const { server } = useServer()
  const { data: me } = useMe()
  const serverId = server?.id ?? null
  const userId = me?.id ?? null
  return useMemo(() => {
    const scope = serverId !== null && userId !== null ? { serverId, userId } : null
    const store = () => kitPhotoStoreOf(scope, photoNamespace(namespace))
    const pickers = photoPickers(photoDesk)
    return {
      sources: scope === null ? [] : pickers.offered,
      add: (source, max) => addPhotos({ pickers, desk: photoDesk, store: store() }, source, max),
      find: async (ids) => (await store()?.find(ids)) ?? ids.map((id) => ({ id, state: 'unread' as const })),
      keep: async (ids) => (await store()?.keep(ids)) ?? false,
      remove: async (ids) => (await store()?.remove(ids)) ?? false,
      openSystemSettings: Platform.OS === 'web' ? null : openSystemSettings,
    }
  }, [serverId, userId, namespace])
}
