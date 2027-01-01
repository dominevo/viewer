import { beforeEach, describe, expect, it, vi } from 'vitest'

// The iPhone's own events for the preview of the lock-screen calendar (planning#1729). An over-the-air update runs on
// binaries built before the call existed: "this binary cannot" (null) is never "no events" ([]).
const box = vi.hoisted(() => ({ module: null as Record<string, unknown> | null }))
vi.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'PushKit' ? box.module : null),
  requireNativeModule: () => {
    throw new Error('no native module')
  },
}))

const START = 1_800_000_000_000
const END = START + 7 * 86_400_000

async function kit(): Promise<typeof import('../index')> {
  vi.resetModules()
  return import('../index')
}

describe('listPhoneCalendarEvents', () => {
  beforeEach(() => {
    box.module = null
  })

  it('answers null without the native module, and on a binary built before the call', async () => {
    expect(await (await kit()).listPhoneCalendarEvents(START, END, ['home'])).toBeNull()
    box.module = { listPhoneCalendars: async () => [] }
    expect(await (await kit()).listPhoneCalendarEvents(START, END, ['home'])).toBeNull()
  })

  it('answers the events the binary gave, an empty list included', async () => {
    const native = vi.fn(async () => [{ id: 'e1', calendarId: 'home', title: 'Dentist', startMs: START, endMs: START + 3_600_000, allDay: false }])
    box.module = { listPhoneCalendarEvents: native }
    expect(await (await kit()).listPhoneCalendarEvents(START, END, ['home'])).toEqual([
      { id: 'e1', calendarId: 'home', title: 'Dentist', startMs: START, endMs: START + 3_600_000, allDay: false },
    ])
    expect(native).toHaveBeenCalledWith(START, END, ['home'])
    box.module = { listPhoneCalendarEvents: async () => [] }
    expect(await (await kit()).listPhoneCalendarEvents(START, END, ['home'])).toEqual([])
  })

  it('never reaches the binary with no calendar to read', async () => {
    const native = vi.fn(async () => [])
    box.module = { listPhoneCalendarEvents: native }
    expect(await (await kit()).listPhoneCalendarEvents(START, END, [])).toEqual([])
    expect(native).not.toHaveBeenCalled()
  })

  it('drops a row that is not an event', async () => {
    box.module = {
      listPhoneCalendarEvents: async () => [
        { id: 'e1', calendarId: 'home', title: 'Dentist', startMs: START, endMs: START + 1, allDay: true },
        { id: 'e2', calendarId: 'home', title: 'No times' },
        { id: 3, calendarId: 'home', title: 'Bad id', startMs: START, endMs: START + 1, allDay: false },
        null,
      ],
    }
    expect((await (await kit()).listPhoneCalendarEvents(START, END, ['home']))?.map((event) => event.id)).toEqual(['e1'])
  })

  it('rejects when the binary refused the read: a failure is not an empty answer', async () => {
    box.module = { listPhoneCalendarEvents: async () => Promise.reject(new Error('ERR_CALENDAR_RANGE')) }
    await expect((await kit()).listPhoneCalendarEvents(END, START, ['home'])).rejects.toThrow('ERR_CALENDAR_RANGE')
    box.module = { listPhoneCalendarEvents: async () => ({ events: [] }) }
    await expect((await kit()).listPhoneCalendarEvents(START, END, ['home'])).rejects.toThrow('ERR_CALENDAR_ANSWER')
  })
})
