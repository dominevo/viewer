/**
 * kit-toolbar-model — which of a plugin toolbar's actions are drawn and which sit behind `⋯`
 * (host API 4, planning#960 §3.1): at most two visible icon actions, the primary create action
 * (`plus`) the last of them, everything else in the menu.
 */
export const MAX_VISIBLE_TOOLBAR_ACTIONS = 2

interface SplittableAction {
  readonly id: string
  readonly icon: unknown
  /** Asks to live in the `⋯` menu whatever the room. */
  readonly overflow?: boolean
}

/** `max`: at most this many in the bar (host API 31); never more than {@link MAX_VISIBLE_TOOLBAR_ACTIONS}. */
export function splitToolbarActions<A extends SplittableAction>(
  actions: readonly A[],
  max: number = MAX_VISIBLE_TOOLBAR_ACTIONS,
): { readonly visible: readonly A[]; readonly overflow: readonly A[] } {
  const limit = Math.max(0, Math.min(MAX_VISIBLE_TOOLBAR_ACTIONS, Math.floor(max)))
  if (limit === 0) return { visible: [], overflow: actions }
  const isPrimary = (a: A): boolean => a.icon === 'plus'
  const menuByRequest = actions.filter((a) => a.overflow === true)
  const candidates = actions.filter((a) => a.overflow !== true)
  const primary = candidates.find(isPrimary)
  const others = candidates.filter((a) => a !== primary)
  const room = limit - (primary === undefined ? 0 : 1)
  const visible = [...others.slice(0, room), ...(primary === undefined ? [] : [primary])]
  const overflow = [...others.slice(room), ...menuByRequest]
  return { visible, overflow }
}
