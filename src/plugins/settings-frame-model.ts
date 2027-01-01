/** Which tab of a `SettingsFrame` shows, and which are mounted, pure (planning#1801). */

/** The tab asked for when it is offered, else the first; `undefined` with none. */
export function selectedTab(offered: readonly string[], asked: string | undefined): string | undefined {
  return asked !== undefined && offered.includes(asked) ? asked : offered[0]
}

/** The mounted tabs: those opened before that are still offered, and the one showing. */
export function openedTabs(opened: readonly string[], offered: readonly string[], shown: string | undefined): readonly string[] {
  const kept = opened.filter((id) => offered.includes(id))
  return shown === undefined || kept.includes(shown) ? kept : [...kept, shown]
}
