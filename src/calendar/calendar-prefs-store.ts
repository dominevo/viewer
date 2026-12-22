/**
 * calendar-prefs-store — the Calendar app's remembered choices, DEVICE level, one document per hub
 * (`calendar-prefs.ts` says what is in it). In memory first, so a remount in the same session opens on it
 * with no storage round trip; storage carries it across a restart; a hub switch loads that hub's copy.
 * Unreadable storage is "nothing remembered", never a throw.
 *
 * DEVICE level on purpose, for now: which calendars are hidden and which colour each wears is NOT written to the hub,
 * because the hub's per-calendar preference call (`setCalendarPreference`) exists only on the administrators' `calendars`
 * cap, not on the `calendarsRead` cap a viewer holds. A per-user hub preference would replace this store.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { onServerScopeChange, scopedStorageKey, whenServerScoped } from '../store/server-scope.js'
import { CALENDAR_PREFS_DEFAULTS, parseCalendarPrefs, withHidden, withMonthMode, withSlot, withView, type CalendarPrefs, type MonthMode } from './calendar-prefs.js'
import type { CalendarPaletteSlot } from './calendar-palette.js'
import type { CalendarView } from './calendar-types.js'

export const CALENDAR_PREFS_STORAGE_KEY = 'dominevo.v2.calendar-prefs'

interface CalendarPrefsState {
  readonly prefs: CalendarPrefs
  readonly hydrated: boolean
  readonly serverId: string | null
  hydrate: () => Promise<void>
  setHidden: (calendarId: string, hidden: boolean) => void
  setSlot: (calendarId: string, slot: CalendarPaletteSlot) => void
  setView: (view: CalendarView) => void
  setMonthMode: (mode: MonthMode) => void
}

async function read(serverId: string): Promise<CalendarPrefs> {
  const raw = await AsyncStorage.getItem(scopedStorageKey(CALENDAR_PREFS_STORAGE_KEY, serverId)).catch(() => null)
  if (raw === null) return CALENDAR_PREFS_DEFAULTS
  try {
    return parseCalendarPrefs(JSON.parse(raw))
  } catch {
    return CALENDAR_PREFS_DEFAULTS
  }
}

export const useCalendarPrefsStore = create<CalendarPrefsState>((set, get) => {
  const commit = (prefs: CalendarPrefs): void => {
    set({ prefs })
    const { serverId } = get()
    if (serverId === null) return
    void AsyncStorage.setItem(scopedStorageKey(CALENDAR_PREFS_STORAGE_KEY, serverId), JSON.stringify(prefs)).catch(() => {})
  }
  return {
    prefs: CALENDAR_PREFS_DEFAULTS,
    hydrated: false,
    serverId: null,
    hydrate: async () => {
      if (get().hydrated) return
      const serverId = await whenServerScoped()
      if (get().hydrated) return
      set({ prefs: await read(serverId), serverId, hydrated: true })
    },
    setHidden: (calendarId, hidden) => commit(withHidden(get().prefs, calendarId, hidden)),
    setSlot: (calendarId, slot) => commit(withSlot(get().prefs, calendarId, slot)),
    setView: (view) => commit(withView(get().prefs, view)),
    setMonthMode: (mode) => commit(withMonthMode(get().prefs, mode)),
  }
})

// Another hub's calendar ids mean nothing here: a switch loads that hub's copy.
onServerScopeChange((serverId) => {
  void read(serverId).then((prefs) => useCalendarPrefsStore.setState({ prefs, serverId, hydrated: true }))
})
