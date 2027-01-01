/**
 * @vitest-environment jsdom
 *
 * The preview on Settings -> Widgets -> Calendar draws the person's own next events of the calendars ticked
 * (planning#1729): the hub's (one read, narrowed by the ticks without another) and the iPhone's own (read by the native
 * kit, never sent to the hub and never logged), and sample events, called samples, only when there is nothing of the
 * person's to draw. The two sources answer apart: one that failed never hides the other. A session that may not read
 * the hub's calendars never asks for their events.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { resetStubConnection } from '../../../testing/connection-stub.js'
import { hubCalls, type HubResponses } from '../../../testing/hub-stub.js'
import { mountScreen } from '../../../testing/mount.js'

const kit = vi.hoisted(() => ({
  readLockCalendarSelection: vi.fn<() => Promise<string | null>>(),
  writeLockCalendarSelection: vi.fn<(json: string) => Promise<void>>(),
  listPhoneCalendarEvents: vi.fn<(startMs: number, endMs: number, ids: readonly string[]) => Promise<readonly unknown[] | null>>(),
}))
vi.mock('dominevo-push-kit', () => kit)
// The phone's list is answered here, not by the kit: under vitest a second kit import in the same tick as the stored
// choice's is handed the real module.
vi.mock('../use-lock-calendars.js', async (original) => ({
  ...(await original<typeof import('../use-lock-calendars.js')>()),
  usePhoneCalendars: () => ({ data: [], isPending: false, isError: false }),
}))
vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())
// The shell bar measures a width jsdom does not have; the page under it is what is tested.
vi.mock('../../../components/ScreenHeader.js', () => ({ ScreenHeader: () => null }))

import { LockCalendarPage } from '../LockCalendarPage.js'
import { log } from '../../../lib/logger.js'
import { serializeSelection, type LockCalendarSelection } from '../lock-calendar-model.js'

const LIST_CALENDARS = 'calendarsRead.listCalendars'
const LIST_EVENTS = 'calendarsRead.listEvents'
const HOUR = 3_600_000
const FAMILY = { id: 'hub:family', name: 'Family', source: 'addon', enabled: true, writes: [], color: '#336699', visible: true }
const WORK = { id: 'hub:work', name: 'Work', source: 'addon', enabled: true, writes: [], color: '#996633', visible: true }
const FAMILY_ONLY: LockCalendarSelection = { hubIds: ['hub:family'], phoneIds: [], lines: 'compact' }
const FAMILY_AND_PHONE: LockCalendarSelection = { hubIds: ['hub:family'], phoneIds: ['phone:home'], lines: 'compact' }
const PHONE_ONLY: LockCalendarSelection = { hubIds: [], phoneIds: ['phone:home'], lines: 'compact' }
const PHONE_TITLE = 'Physiotherapy'

/** One event of the phone's own calendar, later today or tomorrow, and one of a calendar that is not ticked. */
function phoneEvents(): readonly unknown[] {
  const startMs = Date.now() + HOUR
  return [
    { id: 'p1', calendarId: 'phone:home', title: PHONE_TITLE, startMs, endMs: startMs + HOUR, allDay: false },
    { id: 'p2', calendarId: 'phone:other', title: 'Not ticked', startMs, endMs: startMs + HOUR, allDay: false },
  ]
}

const refuse = (): never => {
  throw new Error('socket closed')
}

/** One event that runs now in each calendar. */
function running(): readonly unknown[] {
  const startMs = Date.now() - HOUR
  return [
    { id: 'e1', calendarId: 'hub:family', title: 'Swimming lesson', startMs, endMs: startMs + 2 * HOUR },
    { id: 'e2', calendarId: 'hub:work', title: 'Site inspection', startMs, endMs: startMs + 2 * HOUR },
  ]
}

function hub(features: readonly string[], events: unknown): HubResponses {
  const scope = {
    isAdmin: false,
    role: 'grants',
    features,
    allDevicesViewable: true,
    viewableDeviceCount: 0,
    device: { view: { all: true, deviceCount: 0 }, create: { all: false, deviceCount: 0 }, delete: { all: false, deviceCount: 0 } },
  }
  return { 'auth.me': { id: 'u1', username: 'tester', isAdmin: false, scope }, [LIST_CALENDARS]: [FAMILY, WORK], [LIST_EVENTS]: events }
}

const eventReads = (): number => hubCalls().filter((call) => call.path === LIST_EVENTS).length
const page = (): React.ReactElement => React.createElement(LockCalendarPage, { onBack: () => undefined })

beforeEach(() => {
  resetStubConnection()
  kit.readLockCalendarSelection.mockReset().mockResolvedValue(serializeSelection(FAMILY_ONLY))
  kit.writeLockCalendarSelection.mockReset().mockResolvedValue(undefined)
  kit.listPhoneCalendarEvents.mockReset().mockResolvedValue(phoneEvents())
})
afterEach(() => {
  cleanup()
})

describe('the lock calendar preview', () => {
  it('draws the events of the ticked hub calendars, and follows a tick without another read', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    const own = await view.findByTestId('lock-calendar-preview-own')
    expect(own.textContent).toContain('nowSwimming lesson')
    expect(own.textContent).not.toContain('Site inspection')
    expect(view.queryByText('Morning shift')).toBeNull()

    fireEvent.click(await view.findByTestId('lock-calendar-hub-hub:work'))
    expect(view.getByTestId('lock-calendar-preview-own').textContent).toContain('Site inspection')

    fireEvent.click(view.getByTestId('lock-calendar-hub-hub:work'))
    fireEvent.click(view.getByTestId('lock-calendar-hub-hub:family'))
    // Nothing ticked: samples, said to be samples.
    expect(view.getByTestId('lock-calendar-preview-sample').textContent).toContain('Morning shift')
    expect(view.getByText('Sample events. Choose a calendar to see your own.')).toBeTruthy()
    expect(eventReads()).toBe(1)
  })

  it('keeps the person\u2019s events when the lines change', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    await view.findByTestId('lock-calendar-preview-own')
    fireEvent.click(view.getByTestId('lock-calendar-lines-large'))
    expect(view.getByTestId('lock-calendar-preview-large').textContent).toContain('Swimming lesson')
  })

  it('draws samples and says the calendars have nothing coming up', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], []) })
    expect((await view.findByTestId('lock-calendar-preview-sampleEmpty')).textContent).toContain('Morning shift')
    expect(view.getByText('Sample events. Your calendars have nothing coming up.')).toBeTruthy()
  })

  it('draws samples and says the hub cannot be reached when the read failed', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], refuse) })
    expect((await view.findByTestId('lock-calendar-preview-sampleOffline')).textContent).toContain('Morning shift')
    expect(view.getByText("Sample events. The hub can't be reached.")).toBeTruthy()
  })

  it('draws no event, a sample neither, while the hub has not answered', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], () => new Promise(() => undefined)) })
    await waitFor(() => expect(eventReads()).toBe(1))
    expect(view.getByTestId('lock-calendar-preview-loading').textContent).toBe('')
    expect(view.getByText('Loading your events')).toBeTruthy()
  })

  it('never asks for the events without calendars.view', async () => {
    const view = mountScreen(page(), { hub: hub([], running) })
    expect(await view.findByTestId('lock-calendar-preview-sample')).toBeTruthy()
    expect(eventReads()).toBe(0)
  })
})

describe('the lock calendar preview, with a calendar of the phone ticked', () => {
  beforeEach(() => {
    kit.readLockCalendarSelection.mockResolvedValue(serializeSelection(FAMILY_AND_PHONE))
  })

  it('draws the phone\u2019s events with the hub\u2019s, and reads only the ticked calendars', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    const own = await view.findByTestId('lock-calendar-preview-own')
    expect(own.textContent).toContain('nowSwimming lesson')
    expect(own.textContent).toContain(PHONE_TITLE)
    expect(own.textContent).not.toContain('Not ticked')
    expect(view.getByText('Your next events. The lock screen draws widgets in one colour.')).toBeTruthy()
    expect(kit.listPhoneCalendarEvents).toHaveBeenCalledTimes(1)
    const [startMs, endMs, ids] = kit.listPhoneCalendarEvents.mock.calls[0] ?? []
    expect(ids).toEqual(['phone:home'])
    expect((endMs ?? 0) - (startMs ?? 0)).toBeLessThanOrEqual(31 * 24 * HOUR)
    expect(eventReads()).toBe(1)
  })

  it('never sends the phone\u2019s events to the hub, and never logs them', async () => {
    const lines = [vi.spyOn(log, 'debug'), vi.spyOn(log, 'info'), vi.spyOn(log, 'warn'), vi.spyOn(log, 'error')]
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    expect((await view.findByTestId('lock-calendar-preview-own')).textContent).toContain(PHONE_TITLE)
    fireEvent.click(view.getByTestId('lock-calendar-lines-large'))
    expect(JSON.stringify(hubCalls())).not.toContain(PHONE_TITLE)
    expect(JSON.stringify(lines.flatMap((line) => line.mock.calls))).not.toContain(PHONE_TITLE)
    expect(JSON.stringify(kit.writeLockCalendarSelection.mock.calls)).not.toContain(PHONE_TITLE)
    lines.forEach((line) => line.mockRestore())
  })

  it('draws the phone\u2019s events and says the hub cannot be reached when the hub\u2019s read failed', async () => {
    const view = mountScreen(page(), { hub: hub(['calendars.view'], refuse) })
    const own = await view.findByTestId('lock-calendar-preview-ownNoHub')
    expect(own.textContent).toContain(PHONE_TITLE)
    expect(own.textContent).not.toContain('Morning shift')
    expect(view.getByText("Your next events from this phone. The hub can't be reached.")).toBeTruthy()
  })

  it('draws the hub\u2019s events and says the phone\u2019s could not be read when that read failed', async () => {
    kit.listPhoneCalendarEvents.mockRejectedValue(new Error('ERR_CALENDAR_RANGE'))
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    const own = await view.findByTestId('lock-calendar-preview-ownNoPhone')
    expect(own.textContent).toContain('Swimming lesson')
    expect(view.getByText("Your next events from the hub. This phone's calendars couldn't be read.")).toBeTruthy()
  })

  it('keeps the earlier sentence on a binary that cannot read the phone\u2019s events', async () => {
    kit.listPhoneCalendarEvents.mockResolvedValue(null)
    const view = mountScreen(page(), { hub: hub(['calendars.view'], running) })
    expect((await view.findByTestId('lock-calendar-preview-ownHubOnly')).textContent).toContain('Swimming lesson')
    expect(view.getByText("Your next events from the hub. This phone's calendars can't be shown in this preview.")).toBeTruthy()
  })

  it('draws the phone\u2019s events for a person who may not read the hub\u2019s calendars', async () => {
    kit.readLockCalendarSelection.mockResolvedValue(serializeSelection(PHONE_ONLY))
    const view = mountScreen(page(), { hub: hub([], running) })
    expect((await view.findByTestId('lock-calendar-preview-own')).textContent).toContain(PHONE_TITLE)
    expect(eventReads()).toBe(0)
  })

  it('says the ticked calendars have nothing coming up when the phone answered with no event', async () => {
    kit.readLockCalendarSelection.mockResolvedValue(serializeSelection(PHONE_ONLY))
    kit.listPhoneCalendarEvents.mockResolvedValue([])
    const view = mountScreen(page(), { hub: hub([], running) })
    expect((await view.findByTestId('lock-calendar-preview-sampleEmpty')).textContent).toContain('Morning shift')
  })
})
