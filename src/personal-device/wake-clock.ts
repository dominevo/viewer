/**
 * When the OS woke the app (planning#1317). iOS counts its few seconds from there, while the first line that hears of a
 * position may run much later: the code of a report still has to load, and a process started for the wake has to start.
 *
 * Imported by `task.ts`, so this module loads with the app's own entry.
 */

/** From the start of a process to its first line of JavaScript: an allowance, the phone does not tell. */
const COLD_START_MS = 1_500
/** News this soon after the code loaded is what the process was started for. */
const COLD_WINDOW_MS = 2_000

const loadedAt = Date.now()

/** Call it the moment the news arrives, before anything is loaded or awaited. */
export function wakeStartedAt(): number {
  const now = Date.now()
  return now - loadedAt <= COLD_WINDOW_MS ? loadedAt - COLD_START_MS : now
}
