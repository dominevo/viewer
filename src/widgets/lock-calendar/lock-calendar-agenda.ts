/**
 * The person's own events as the lock-screen calendar widget writes them (planning#1729), for the preview in Settings.
 * It repeats the native source (`WidgetCalendarSource.agenda` and `.todayAllDay`, over `CalendarLayout.upcoming`): the
 * timed events from now in order, the running one under "now", one on another day under its weekday, and today's
 * all-day events apart. The rows are then `lockRows`' to decide.
 */
import type { LockAppointment } from './lock-calendar-model.js'

/** What the agenda reads of a hub event. */
export interface AgendaEvent {
  readonly id: string
  readonly calendarId: string
  readonly title: string
  readonly startMs: number
  readonly endMs: number
  readonly allDay?: boolean | undefined
}

/** The words and the clock of the person the widget is drawn for. */
export interface AgendaWords {
  readonly now: string
  readonly today: string
  readonly time: (ms: number) => string
  readonly weekday: (ms: number) => string
}

export interface LockAgenda {
  readonly timed: readonly LockAppointment[]
  readonly allDay: readonly string[]
}

/** `DrawSchedule.maxRows`: the most appointments the source hands over. */
const MOST = 4
/** The days the widget reads, today first. */
export const AGENDA_DAYS = 7

/** The start of the local day `days` after the one `ms` is in. */
export function dayStart(ms: number, days = 0): number {
  const date = new Date(ms)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}

/** `CalendarLayout.ordered`: each event once, by start, the longer first, then by title. */
function ordered(events: readonly AgendaEvent[]): readonly AgendaEvent[] {
  const seen = new Set<string>()
  const once = events.filter((event) => {
    const key = `${event.calendarId}\u0000${event.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return [...once].sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0))
}

export function lockAgenda(events: readonly AgendaEvent[], nowMs: number, words: AgendaWords): LockAgenda {
  const today = dayStart(nowMs)
  const tomorrow = dayStart(nowMs, 1)
  const sorted = ordered(events)
  const coming = sorted.filter((event) => event.allDay !== true && (event.endMs > nowMs || (event.endMs <= event.startMs && event.startMs >= nowMs)))
  const timed = coming.slice(0, MOST).map((event) => {
    const running = event.startMs <= nowMs
    const later = event.startMs >= tomorrow
    return {
      time: running ? words.now : words.time(event.startMs),
      title: later ? `${words.weekday(event.startMs)} \u00B7 ${event.title}` : event.title,
      now: running,
      later,
    }
  })
  // `CalendarLayout.touches`: an all-day event is today's when any of it is.
  const allDay = sorted
    .filter((event) => event.allDay === true)
    .filter((event) => (event.endMs <= event.startMs ? event.startMs >= today && event.startMs < tomorrow : event.startMs < tomorrow && event.endMs > today))
    .map((event) => event.title)
  return { timed, allDay }
}
