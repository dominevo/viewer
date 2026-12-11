/**
 * A schedule window may end at 1440 = end of day (planning#1137): the hub stores an end typed 00:00 as 1440,
 * so a 00:00–00:00 window is the whole day and a 23:59→00:00 window ends at 1440. The mirror must accept it
 * (or a rule saved from the admin is rejected or loses its window here), and 1440 reads as 00:00.
 */
import { describe, expect, it } from 'vitest'
import { NcScheduleWindowSchema } from '../../../data/notification-center.js'
import { hhmmOfMinute, sendTimesOfSchedule } from '../system-event-delivery.js'

describe('schedule window ending at end of day', () => {
  it('the mirror accepts endMinute 1440 and still refuses 1441', () => {
    expect(NcScheduleWindowSchema.safeParse({ days: [1], startMinute: 0, endMinute: 1440 }).success).toBe(true)
    expect(NcScheduleWindowSchema.safeParse({ days: [1], startMinute: 0, endMinute: 1441 }).success).toBe(false)
  })

  it('1440 is shown as 00:00', () => {
    expect(hhmmOfMinute(1440)).toBe('00:00')
    expect(hhmmOfMinute(1439)).toBe('23:59')
  })

  it('a 23:59→1440 window is a midnight send time on the next day, like 23:59→0', () => {
    const viaEndOfDay = sendTimesOfSchedule({ windows: [{ days: [1], startMinute: 1439, endMinute: 1440 }] })
    const viaZero = sendTimesOfSchedule({ windows: [{ days: [1], startMinute: 1439, endMinute: 0 }] })
    expect(viaEndOfDay).toEqual([{ days: [2], minute: 0 }])
    expect(viaEndOfDay).toEqual(viaZero)
  })
})
