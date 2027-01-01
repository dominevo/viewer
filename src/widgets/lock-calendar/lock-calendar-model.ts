/**
 * The calendars the lock-screen calendar widgets and the watch complications read (planning#1408): ONE global choice,
 * because iOS lets the app set no parameter of a widget already placed on the lock screen. The shape is the native
 * `LockCalendarSelection` (`modules/push-kit/ios/Core/LockCalendarSelection.swift`). Only the calendars explicitly
 * picked are shown: there is no "all", and an empty pick is written as empty (planning#1415). Home-screen calendar
 * widgets are not governed by it. `lines` is how the lock-screen widget writes its rows (planning#1729): the native
 * `ScheduleLines`, whose sizes `LINES` repeats for the preview.
 */

/** Compact: four rows at 13 points. Large: three rows at 16. */
export type LockCalendarLines = 'compact' | 'large'

export interface LockLinesMetrics {
  readonly rows: number
  readonly points: number
}

export const LINES: Readonly<Record<LockCalendarLines, LockLinesMetrics>> = {
  compact: { rows: 4, points: 13 },
  large: { rows: 3, points: 16 },
}

export const LINES_ORDER: readonly LockCalendarLines[] = ['compact', 'large']

export interface LockCalendarSelection {
  readonly hubIds: readonly string[]
  readonly phoneIds: readonly string[]
  readonly lines: LockCalendarLines
}

export type CalendarSource = 'hub' | 'phone'

/** The choice nobody made: no calendar. */
export const NOTHING: LockCalendarSelection = { hubIds: [], phoneIds: [], lines: 'compact' }

function idList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** The lines a stored value names; one stored before the choice existed, or a word this build does not know, is compact. */
function linesOf(value: unknown): LockCalendarLines {
  return value === 'large' ? 'large' : 'compact'
}

/** The choice from the native JSON; an absent or unreadable value is no calendar, never a failure. */
export function parseSelection(raw: string | null): LockCalendarSelection {
  if (raw === null) return NOTHING
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return NOTHING
    const record = value as Record<string, unknown>
    return { hubIds: idList(record['hubIds']), phoneIds: idList(record['phoneIds']), lines: linesOf(record['lines']) }
  } catch {
    return NOTHING
  }
}

export function serializeSelection(selection: LockCalendarSelection): string {
  return JSON.stringify({ hubIds: selection.hubIds, phoneIds: selection.phoneIds, lines: selection.lines })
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

/** The choice written the other way, its calendars untouched. */
export function withLines(selection: LockCalendarSelection, lines: LockCalendarLines): LockCalendarSelection {
  return { ...selection, lines }
}

/** One appointment as the widget's source hands it over: its time ("16:15", "now"), its title, whether it runs and whether it is on another day. */
export interface LockAppointment {
  readonly time: string
  readonly title: string
  readonly now: boolean
  readonly later: boolean
}

/** One row as the widget writes it; `more` counts the all-day events after the one the row names. */
export interface LockRow extends LockAppointment {
  readonly more: number
}

/** `DrawSchedule.maxTitle`: the letters a title keeps. */
const MAX_TITLE = 30

/** `DrawSchedule.cut`: the title in its thirty letters, cut with an ellipsis and never without one. */
export function cutTitle(title: string): string {
  const letters = [...title]
  if (letters.length <= MAX_TITLE) return title
  return `${letters.slice(0, MAX_TITLE - 1).join('').trimEnd()}\u2026`
}

/**
 * The rows of the lock-screen widget, as `DrawSchedule.make(timed:allDay:note:lines:today:)` decides them: appointments
 * first, then today's all-day events in one row that starts with `today`, names the first and counts the others. With no
 * all-day event that row is one more appointment. The fixture `lock-schedule-rules.json` holds both to the same answers.
 */
export function lockRows(timed: readonly LockAppointment[], allDay: readonly string[], lines: LockCalendarLines, today: string): readonly LockRow[] {
  const first = allDay[0]
  const day: readonly LockRow[] = first === undefined ? [] : [{ time: today, title: cutTitle(first), now: false, later: false, more: allDay.length - 1 }]
  const appointments = timed.slice(0, LINES[lines].rows - day.length).map((row) => ({ ...row, title: cutTitle(row.title), more: 0 }))
  return [...appointments, ...day]
}

/** `DrawSchedule.clockEms` and `.widestTime`: the width of "00:00" in sizes of its text, and the most the time column takes. */
const CLOCK_EMS = 2.72
const WIDEST_TIME = 59

/** `DrawSchedule.ems`: the width of a time in sizes of its text; a twelve hour clock carries its AM or PM. */
function ems(time: string): number {
  return [...time].reduce((sum, letter) => sum + (/\p{N}/u.test(letter) ? 0.62 : /[\s\p{P}]/u.test(letter) ? 0.24 : /\p{Lu}/u.test(letter) ? 0.78 : 0.6), 0)
}

/** The one width of the time column at a text size, so that every title starts at the same place. */
export function timeColumn(rows: readonly LockRow[], points: number): number {
  return Math.min(WIDEST_TIME, points * Math.max(CLOCK_EMS, ...rows.map((row) => ems(row.time))))
}

/** `ScheduleLeaf`'s `minimumScaleFactor` of a time: the least a time is written at, in sizes of the row's text. */
export const LEAST_TIME_SCALE = 0.7

/** The size a time is written at in a column `width` wide: smaller when it is wider than the column, as the widget shrinks it. */
export function timePoints(time: string, points: number, width: number): number {
  const needed = points * ems(time)
  return needed <= width ? points : points * Math.max(LEAST_TIME_SCALE, width / needed)
}
