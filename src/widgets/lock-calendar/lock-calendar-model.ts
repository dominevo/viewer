/**
 * The calendars the lock-screen calendar widgets and the watch complications read (planning#1408): ONE global choice,
 * because iOS lets the app set no parameter of a widget already placed on the lock screen. The shape is the native
 * `LockCalendarSelection` (`modules/push-kit/ios/Core/LockCalendarSelection.swift`). Only the calendars explicitly
 * picked are shown: there is no "all", and an empty pick is written as empty (planning#1415). Home-screen calendar
 * widgets are not governed by it.
 */

export interface LockCalendarSelection {
  readonly hubIds: readonly string[]
  readonly phoneIds: readonly string[]
}

export type CalendarSource = 'hub' | 'phone'

/** The choice nobody made: no calendar. */
export const NOTHING: LockCalendarSelection = { hubIds: [], phoneIds: [] }

function idList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** The choice from the native JSON; an absent or unreadable value is no calendar, never a failure. */
export function parseSelection(raw: string | null): LockCalendarSelection {
  if (raw === null) return NOTHING
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return NOTHING
    const record = value as Record<string, unknown>
    return { hubIds: idList(record['hubIds']), phoneIds: idList(record['phoneIds']) }
  } catch {
    return NOTHING
  }
}

export function serializeSelection(selection: LockCalendarSelection): string {
  return JSON.stringify({ hubIds: selection.hubIds, phoneIds: selection.phoneIds })
}

/** The choice with one calendar ticked or unticked. */
export function toggleCalendar(selection: LockCalendarSelection, source: CalendarSource, id: string): LockCalendarSelection {
  const key = source === 'hub' ? 'hubIds' : 'phoneIds'
  const current = selection[key]
  return { ...selection, [key]: current.includes(id) ? current.filter((v) => v !== id) : [...current, id] }
}

export function isSelected(selection: LockCalendarSelection, source: CalendarSource, id: string): boolean {
  return (source === 'hub' ? selection.hubIds : selection.phoneIds).includes(id)
}

/** What the Settings row says: nothing chosen, "N of M" over the calendars the lists hold now, or only a count when a list is unknown. */
export type SelectionSummary =
  | { readonly kind: 'none' }
  | { readonly kind: 'some'; readonly selected: number; readonly total: number }
  | { readonly kind: 'count'; readonly selected: number }

/**
 * `hubIds` / `phoneIds` are the ids the lists hold now; null when the list is not known (the hub did not answer). A
 * stored id no list holds any more is not counted (a deleted calendar), but while a list is unknown its stored ids are
 * all that can be counted, and the total is not claimed.
 */
export function summarize(
  selection: LockCalendarSelection,
  hubIds: readonly string[] | null,
  phoneIds: readonly string[] | null,
): SelectionSummary {
  const hub = hubIds === null ? selection.hubIds : selection.hubIds.filter((id) => hubIds.includes(id))
  const phone = phoneIds === null ? selection.phoneIds : selection.phoneIds.filter((id) => phoneIds.includes(id))
  const selected = hub.length + phone.length
  if (selected === 0) return { kind: 'none' }
  if (hubIds === null || phoneIds === null) return { kind: 'count', selected }
  return { kind: 'some', selected, total: hubIds.length + phoneIds.length }
}
