/**
 * calendar-types — the shapes the Calendar app reads and writes, taken from the hub's own cap definitions
 * (`calendars-read`, `calendars-edit`) so a field the hub renames fails to compile here.
 */
import type { CapInput, CapOutput } from '../data/cap-types.js'

/** One calendar the hub lists (cluster-stable id, colour, `writes`, why writes are blocked). */
export type CalendarEntry = CapOutput<'calendarsRead', 'listCalendars'>[number]
/** One event of a calendar. All-day events are UTC-midnight dates (see `eventLocalSpan`). */
export type CalendarEvent = CapOutput<'calendarsRead', 'listEvents'>[number]
/** What an author supplies for an event: everything but the ids. */
export type CalendarEventDraft = CapInput<'calendarsEdit', 'createEvent'>['event']
/** A write's answer: stored, or a typed refusal. */
export type CalendarWriteResult = CapOutput<'calendarsEdit', 'createEvent'>
/** Why a write was refused. */
export type CalendarWriteRefusal = Extract<CalendarWriteResult, { ok: false }>['reason']

/** The four ways the app shows time. */
export type CalendarView = 'month' | 'week' | 'agenda' | 'day'
export const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'agenda', 'day']
