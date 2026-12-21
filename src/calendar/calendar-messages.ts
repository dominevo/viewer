/**
 * calendar-messages — which sentence a refused write gets. Literal keys, so the i18n guard sees each one.
 */
import type { CalendarPaletteSlot } from './calendar-palette.js'
import type { CalendarWriteRefusal } from './calendar-types.js'

export const REFUSAL_KEYS: Readonly<Record<CalendarWriteRefusal, string>> = {
  'read-only': 'v2.calendarApp.refusal.read-only',
  'not-found': 'v2.calendarApp.refusal.not-found',
  unsupported: 'v2.calendarApp.refusal.unsupported',
  invalid: 'v2.calendarApp.refusal.invalid',
  'source-unavailable': 'v2.calendarApp.refusal.source-unavailable',
  'source-failed': 'v2.calendarApp.refusal.source-failed',
}

/** The word a colour slot goes by in the colour sheet. */
export const PALETTE_LABEL_KEYS: Readonly<Record<CalendarPaletteSlot, string>> = {
  primary: 'v2.calendarApp.palette.primary',
  info: 'v2.calendarApp.palette.info',
  success: 'v2.calendarApp.palette.success',
  warning: 'v2.calendarApp.palette.warning',
  favourite: 'v2.calendarApp.palette.favourite',
  danger: 'v2.calendarApp.palette.danger',
  live: 'v2.calendarApp.palette.live',
  stationary: 'v2.calendarApp.palette.stationary',
}
