/**
 * The system widgets as documents (planning#1667): batteries, consumables, offline devices, the summary, the cluster and
 * the recordings, each made for one slot. A document is a `WidgetDesign` v2 whose one source is `{ kind: 'system', view }`
 * (`modules/push-kit/ios/Core/SystemAnswers.swift` reads it). Pure, no React.
 */
import type { IconKey } from '@dominevo/types'
import { FAMILIES_OF_PLACE, WIDGET_PLACES, type WidgetFamily, type WidgetPlace } from '../designer/create-flow.js'
import { NAME_MAX, copyName, listWithDesign } from '../designer/widget-draft.js'

/** `SystemView` in Swift, in the order they are offered. */
export const SYSTEM_VIEWS = ['batteries', 'consumables', 'offline', 'attention', 'summary', 'cluster', 'recordings', 'storage'] as const

export type SystemView = (typeof SYSTEM_VIEWS)[number]

/** The formats a system widget is made in: the designer's, and the large square only these fill. */
export type SystemFamily = WidgetFamily | 'large'

/** The hub answers these to administrators only (`SystemView.needsAdmin`). */
const ADMIN_VIEWS: readonly SystemView[] = ['summary', 'cluster', 'recordings', 'storage']

const DEVICE_VIEWS = ['batteries', 'consumables', 'offline'] as const satisfies readonly SystemView[]
const ROOMY: readonly SystemView[] = [...DEVICE_VIEWS, 'summary', 'cluster', 'recordings']
const ROUND: readonly SystemView[] = [...DEVICE_VIEWS, 'cluster', 'recordings', 'storage']

const VIEWS_OF_FAMILY: Readonly<Record<SystemFamily, readonly SystemView[]>> = {
  small: ROOMY,
  medium: ROOMY,
  large: [...DEVICE_VIEWS, 'attention', 'summary', 'cluster', 'recordings'],
  accessoryCircular: ROUND,
  accessoryCorner: ROUND,
  accessoryRectangular: ROOMY,
  accessoryInline: ROOMY,
}

export const SYSTEM_ICONS: Readonly<Record<SystemView, IconKey>> = {
  batteries: 'battery-low',
  consumables: 'droplet',
  offline: 'wifi-off',
  attention: 'wrench',
  summary: 'activity',
  cluster: 'network',
  recordings: 'cctv',
  storage: 'hard-drive',
}

export const needsAdmin = (view: SystemView): boolean => ADMIN_VIEWS.includes(view)

/** The formats of a place, the large square after the ones every widget has. */
export function systemFamiliesOf(place: WidgetPlace): readonly SystemFamily[] {
  return place === 'home' ? [...FAMILIES_OF_PLACE.home, 'large'] : FAMILIES_OF_PLACE[place]
}

/** What a format can show, for this person. */
export function systemViewsFor(family: SystemFamily, admin: boolean): readonly SystemView[] {
  return VIEWS_OF_FAMILY[family].filter((view) => admin || !needsAdmin(view))
}

export function fitsSystemView(family: SystemFamily, view: SystemView): boolean {
  return VIEWS_OF_FAMILY[family].includes(view)
}

export interface SystemDraft {
  readonly id: string
  readonly name: string
  readonly place: WidgetPlace
  readonly family: SystemFamily
  readonly view: SystemView
}

export interface SystemDesign {
  readonly version: 2
  readonly id: string
  readonly name: string
  readonly place: WidgetPlace
  readonly families: readonly [SystemFamily]
  readonly sources: readonly [{ readonly key: 'main'; readonly kind: 'system'; readonly view: SystemView }]
  readonly sizes: Readonly<Record<string, never>>
  readonly tap: 'open-app'
}

export function systemDesignOf(draft: SystemDraft): SystemDesign {
  return {
    version: 2,
    id: draft.id,
    name: draft.name.trim(),
    place: draft.place,
    families: [draft.family],
    sources: [{ key: 'main', kind: 'system', view: draft.view }],
    sizes: {},
    tap: 'open-app',
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The entry read back; `null` for one this build cannot draw, which stays in the list untouched. */
export function systemDraftFromRaw(raw: unknown): SystemDraft | null {
  if (!isRecord(raw) || raw.version !== 2 || typeof raw.id !== 'string' || raw.id === '' || typeof raw.name !== 'string') return null
  const place = WIDGET_PLACES.find((candidate) => candidate === raw.place)
  if (place === undefined || raw.name.trim() === '' || raw.name.length > NAME_MAX) return null
  const [first]: readonly unknown[] = Array.isArray(raw.families) ? raw.families : []
  const [source]: readonly unknown[] = Array.isArray(raw.sources) ? raw.sources : []
  const family = systemFamiliesOf(place).find((candidate) => candidate === first)
  if (family === undefined || !isRecord(source) || source.kind !== 'system') return null
  const view = SYSTEM_VIEWS.find((candidate) => candidate === source.view)
  if (view === undefined || !fitsSystemView(family, view)) return null
  return { id: raw.id, name: raw.name, place, family, view }
}

/** The entries of the raw list this build can draw, in order. */
export function systemDraftsOf(raw: unknown): readonly SystemDraft[] {
  const list: readonly unknown[] = Array.isArray(raw) ? raw : []
  return list.flatMap((entry) => {
    const draft = systemDraftFromRaw(entry)
    return draft === null ? [] : [draft]
  })
}

/** An entry this build cannot draw (a newer app made it, or its slot cannot show it): listed so that it can be deleted. */
export interface RefusedSystemWidget {
  readonly id: string
  readonly name: string
}

export function refusedSystemsOf(raw: unknown): readonly RefusedSystemWidget[] {
  const list: readonly unknown[] = Array.isArray(raw) ? raw : []
  return list.flatMap((entry) =>
    isRecord(entry) && typeof entry.id === 'string' && entry.id !== '' && systemDraftFromRaw(entry) === null
      ? [{ id: entry.id, name: typeof entry.name === 'string' ? entry.name : '' }]
      : [],
  )
}

/** A copy to make for another slot, with a name of its own. */
export function systemCopyOf(draft: SystemDraft, id: string, taken: readonly string[]): SystemDraft {
  return { ...draft, id, name: copyName(draft.name, taken) }
}

export type SystemSavePlan = { readonly kind: 'ok'; readonly list: readonly unknown[] } | { readonly kind: 'notReady' } | { readonly kind: 'invalid' }

/** The list to store for `draft`, or why not: written before the hub's list arrived, it would drop what the hub holds. */
export function planSystemSave(raw: unknown, ready: boolean, draft: SystemDraft): SystemSavePlan {
  if (!ready) return { kind: 'notReady' }
  const design = systemDesignOf(draft)
  return systemDraftFromRaw(design) === null ? { kind: 'invalid' } : { kind: 'ok', list: listWithDesign(raw, design) }
}
