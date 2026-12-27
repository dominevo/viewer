/**
 * system-widgets-store — the system widgets the operator made (planning#1667): batteries, consumables, offline devices,
 * summary, cluster, recordings.
 *
 * Apart from `widget-designs-store.ts` because the hub checks the whole `viewer.widgets` list against its published
 * schema: one source kind it does not know would make it refuse every design. This namespace is the app's own, so what
 * it holds is checked by `widgets/system/system-widget.ts`. Both lists reach the native widgets as one.
 */
import { createRawListStore } from './raw-list-store.js'

export const SYSTEM_WIDGETS_NAMESPACE = 'viewer.system-widgets'

/** Base key; an ACCOUNT setting, so one cached copy per hub. */
export const SYSTEM_WIDGETS_STORAGE_KEY = 'dominevo.v2.system-widgets'

const list = createRawListStore(SYSTEM_WIDGETS_STORAGE_KEY)

export const useSystemWidgetsStore = list.useStore
export const readCachedSystemWidgets = list.readCached
