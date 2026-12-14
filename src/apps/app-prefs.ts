/**
 * app-prefs — the operator's order and visibility of the shell's apps (planning#1238), pure.
 *
 * ACCOUNT-level (`viewer.app` → `appPrefs`): an ordered list of app ids and a hidden list. The hub
 * decides which apps exist; these two lists only arrange them.
 *
 *   - an app the order does not know (just installed) is appended at the end, in the hub's order;
 *   - an id the hub no longer offers is ignored and NEVER removed here (the app may come back, or
 *     the answer may have been partial): {@link applyPrefsDraft} carries it over;
 *   - a hidden app is dropped from the rail and the strip, except the app the shell hosts itself
 *     (the Viewer), which can never be hidden.
 */

export interface AppPrefs {
  /** App ids, first to last. */
  readonly order: readonly string[]
  /** App ids left out of the rail and the strip. */
  readonly hidden: readonly string[]
}

export const APP_PREFS_DEFAULTS: AppPrefs = Object.freeze({ order: [], hidden: [] })

/** What the order function needs of an app. */
export interface PrefApp {
  readonly id: string
  /** The app the shell hosts itself (the Viewer). */
  readonly hosted: boolean
}

function idList(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item !== '' && !out.includes(item)) out.push(item)
  }
  return out
}

/** What the account (or a stored blob) holds, validated: anything else is the defaults. */
export function parseAppPrefs(raw: unknown): AppPrefs {
  if (typeof raw !== 'object' || raw === null) return APP_PREFS_DEFAULTS
  const record: Record<string, unknown> = { ...raw }
  const order = idList(record['order'])
  const hidden = idList(record['hidden'])
  return order.length === 0 && hidden.length === 0 ? APP_PREFS_DEFAULTS : { order, hidden }
}

export function isDefaultAppPrefs(prefs: AppPrefs): boolean {
  return prefs.order.length === 0 && prefs.hidden.length === 0
}

/** Every app, in the operator's order: the apps the order names first, the rest after, in the hub's order. */
export function orderAllApps<T extends PrefApp>(hubApps: readonly T[], prefs: AppPrefs): readonly T[] {
  const byId = new Map(hubApps.map((app) => [app.id, app]))
  const named: T[] = []
  for (const id of prefs.order) {
    const app = byId.get(id)
    if (app !== undefined && !named.includes(app)) named.push(app)
  }
  return [...named, ...hubApps.filter((app) => !named.includes(app))]
}

/** Is this app hidden? The hosted app never is. */
export function isAppHidden(app: PrefApp, prefs: AppPrefs): boolean {
  return !app.hosted && prefs.hidden.includes(app.id)
}

/** What the rail and the strip draw: {@link orderAllApps} without the hidden apps. */
export function orderVisibleApps<T extends PrefApp>(hubApps: readonly T[], prefs: AppPrefs): readonly T[] {
  return orderAllApps(hubApps, prefs).filter((app) => !isAppHidden(app, prefs))
}

/** The edit sheet's draft: the full list's ids in order, and the ids switched off. */
export interface AppPrefsDraft {
  readonly order: readonly string[]
  readonly hidden: readonly string[]
}

export function draftOf<T extends PrefApp>(hubApps: readonly T[], prefs: AppPrefs): AppPrefsDraft {
  const all = orderAllApps(hubApps, prefs)
  return { order: all.map((app) => app.id), hidden: all.filter((app) => isAppHidden(app, prefs)).map((app) => app.id) }
}

/** Move one id a step up (-1) or down (+1); an edge or an unknown id changes nothing. */
export function moveInDraft(draft: AppPrefsDraft, id: string, delta: -1 | 1): AppPrefsDraft {
  const from = draft.order.indexOf(id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= draft.order.length) return draft
  const order = [...draft.order]
  const moved = order[from]
  const other = order[to]
  if (moved === undefined || other === undefined) return draft
  order[from] = other
  order[to] = moved
  return { ...draft, order }
}

/** The draft with a new order (a drag ended). */
export function reorderDraft(draft: AppPrefsDraft, order: readonly string[]): AppPrefsDraft {
  return { ...draft, order }
}

export function setDraftHidden(draft: AppPrefsDraft, id: string, hidden: boolean): AppPrefsDraft {
  const rest = draft.hidden.filter((h) => h !== id)
  return { ...draft, hidden: hidden ? [...rest, id] : rest }
}

/**
 * The prefs a saved draft makes. Ids the hub does not offer are kept as they were — order and
 * hidden both — so an app that is only missing for now returns to where the operator put it.
 */
export function applyPrefsDraft<T extends PrefApp>(hubApps: readonly T[], previous: AppPrefs, draft: AppPrefsDraft): AppPrefs {
  const known = new Set(hubApps.map((app) => app.id))
  const hostedIds = new Set(hubApps.filter((app) => app.hosted).map((app) => app.id))
  const order = [...draft.order, ...previous.order.filter((id) => !known.has(id))]
  const hidden = [
    ...draft.hidden.filter((id) => known.has(id) && !hostedIds.has(id)),
    ...previous.hidden.filter((id) => !known.has(id)),
  ]
  return parseAppPrefs({ order, hidden })
}

/**
 * The prefs after dragging one VISIBLE app to a new place among the visible apps (the rail). Hidden apps
 * keep their own slots in the full order, so a drag never reshuffles what the operator switched off, and
 * an id the hub does not offer is carried over by {@link applyPrefsDraft}. The hosted app (the Viewer)
 * moves like any other. An unknown id, or a drop where it already is, returns `previous` itself.
 */
export function moveVisibleApp<T extends PrefApp>(hubApps: readonly T[], previous: AppPrefs, id: string, toVisibleIndex: number): AppPrefs {
  const all = orderAllApps(hubApps, previous)
  const visible = all.filter((app) => !isAppHidden(app, previous)).map((app) => app.id)
  const from = visible.indexOf(id)
  const to = Math.max(0, Math.min(visible.length - 1, toVisibleIndex))
  if (from < 0 || from === to) return previous
  const reordered = [...visible]
  reordered.splice(from, 1)
  reordered.splice(to, 0, id)
  let next = 0
  const order = all.map((app) => (isAppHidden(app, previous) ? app.id : (reordered[next++] ?? app.id)))
  return applyPrefsDraft(hubApps, previous, { order, hidden: draftOf(hubApps, previous).hidden })
}
