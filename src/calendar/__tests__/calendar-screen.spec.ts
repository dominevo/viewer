/**
 * @vitest-environment jsdom
 *
 * The Calendar screen, mounted over a stub hub: a failed read is an error with Retry (never an empty day), the write
 * controls exist only for a session that holds `calendars.edit` on a calendar that lists the write, and a delete the hub
 * refuses is told to the person inside the detail sheet, which stays open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import React from 'react'

import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'

import { resetStubConnection } from '../../testing/connection-stub.js'
import { routerCalls, setTestSearchParams } from '../../testing/native-stubs/expo-router.js'
import { mountScreen } from '../../testing/mount.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { log } from '../../lib/logger.js'
import { CalendarScreen } from '../CalendarScreen.js'
import { useCalendarPrefsStore } from '../calendar-prefs-store.js'
import { CALENDAR_PREFS_DEFAULTS, withMonthMode } from '../calendar-prefs.js'

const env = vi.hoisted(() => ({ edit: true, answer: true as boolean | Promise<boolean>, asked: [] as string[] }))

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())
// The shell bar fits its actions to a measured width (none in jsdom): the header's actions are plain buttons here.
vi.mock('../../components/ScreenHeader.js', async () => {
  const { createElement } = await import('react')
  return {
    ScreenHeader: ({ actions }: { readonly actions?: readonly { readonly id: string; readonly testID?: string; readonly onPress: () => void }[] }) =>
      createElement('div', null, (actions ?? []).map((action) => createElement('button', { key: action.id, 'data-testid': action.testID, onClick: action.onPress }))),
  }
})
vi.mock('../../data/use-me.js', async (original) => ({ ...(await original<typeof import('../../data/use-me.js')>()), useHasFeature: () => env.edit }))
vi.mock('../../components/ui/confirm.js', async (original) => ({ ...(await original<typeof import('../../components/ui/confirm.js')>()), useConfirm: () => async (options: { readonly title: string }) => { env.asked.push(options.title); return env.answer } }))

const NOW = new Date()
const at = (hour: number): number => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), hour).getTime()

const calendar = (writes: readonly string[]): unknown => ({
  id: 'hub:family', name: 'Family', source: 'addon', enabled: true, writes, color: '#336699', visible: true,
})
const meeting = { id: 'e1', calendarId: 'hub:family', title: 'Meeting', startMs: at(10), endMs: at(11) }

function hub(over: { readonly writes?: readonly string[]; readonly deleteEvent?: unknown; readonly listCalendars?: unknown }): HubResponses {
  return {
    'auth.me': { id: 'u1', username: 'tester' },
    'calendarsRead.listCalendars': over.listCalendars ?? [calendar(over.writes ?? ['create', 'update', 'delete'])],
    'calendarsRead.listEvents': [meeting],
    'calendarsEdit.deleteEvent': over.deleteEvent ?? { ok: true },
  }
}

beforeEach(() => {
  resetStubConnection()
  env.edit = true
  env.answer = true
  env.asked = []
  useCalendarPrefsStore.setState({ prefs: CALENDAR_PREFS_DEFAULTS })
})
afterEach(() => {
  cleanup()
  setTestPlatform('ios')
  vi.restoreAllMocks()
})

describe('CalendarScreen', () => {
  it('a failed read shows the error with Retry, not an empty day', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), {
      hub: hub({
        listCalendars: () => {
          throw new Error('hub unreachable')
        },
      }),
    })
    expect(await view.findByText('Calendar not available')).toBeTruthy()
    expect(view.getByText('Retry')).toBeTruthy()
    expect(view.queryByTestId('calendar-empty-day')).toBeNull()
  })

  it('without calendars.edit there is no New event and no Edit or Delete', async () => {
    env.edit = false
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    expect(await view.findByTestId('calendar-detail-header')).toBeTruthy()
    expect(view.queryByTestId('calendar-new')).toBeNull()
    expect(view.queryByTestId('calendar-detail-edit')).toBeNull()
    expect(view.queryByTestId('calendar-detail-delete')).toBeNull()
  })

  it('a calendar that does not list the write offers no Edit or Delete either', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({ writes: [] }) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    expect(await view.findByTestId('calendar-detail-header')).toBeTruthy()
    expect(view.queryByTestId('calendar-detail-edit')).toBeNull()
    expect(view.queryByTestId('calendar-detail-delete')).toBeNull()
  })

  it('a tap on an editable event goes straight to the edit form, with Delete inside it', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    expect(await view.findByTestId('calendar-form-save')).toBeTruthy()
    expect(view.queryByTestId('calendar-detail-header')).toBeNull()
    expect(view.getByTestId('calendar-form-delete')).toBeTruthy()
  })

  it('an event whose calendar lists only delete opens the read-only detail with Delete', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({ writes: ['delete'] }) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    expect(await view.findByTestId('calendar-detail-header')).toBeTruthy()
    expect(view.queryByTestId('calendar-form-save')).toBeNull()
    expect(view.getByTestId('calendar-detail-delete')).toBeTruthy()
  })

  it('a delete the hub refuses is shown in the form, which stays open with what was typed', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({ deleteEvent: { ok: false, reason: 'source-unavailable' } }) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    fireEvent.click(await view.findByTestId('calendar-form-delete'))
    const error = await waitFor(() => view.getByTestId('calendar-form-error'))
    expect(error.textContent).toBe('The calendar source is not reachable right now.')
    expect(view.getByTestId('calendar-form-save')).toBeTruthy()
  })

  it('a delete the hub refuses on a delete-only event is shown in the detail sheet, which stays open', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({ writes: ['delete'], deleteEvent: { ok: false, reason: 'source-unavailable' } }) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    fireEvent.click(await view.findByTestId('calendar-detail-delete'))
    const error = await waitFor(() => view.getByTestId('calendar-detail-error'))
    expect(error.textContent).toBe('The calendar source is not reachable right now.')
    expect(view.getByTestId('calendar-detail-header')).toBeTruthy()
  })

  it.each([
    ['with no answer', new CommandOutcomeUnknownError(), 'Connection lost: it is not known whether the command was carried out. Check before trying again.'],
    ['that was never sent', new HubNotConnectedError(), 'Not connected: the command was not sent.'],
    ['that failed otherwise', new Error('store down'), 'The hub did not answer. Nothing was changed.'],
  ])('a save and a delete %s say what is known', async (_what, error, words) => {
    const fail = (): never => {
      throw error
    }
    for (const button of ['calendar-form-save', 'calendar-form-delete']) {
      const view = mountScreen(React.createElement(CalendarScreen), { hub: { ...hub({ deleteEvent: fail }), 'calendarsEdit.updateEvent': fail } })
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      const title = await view.findByTestId('calendar-form-title')
      fireEvent.change(title, { target: { value: 'Moved' } })
      fireEvent.click(view.getByTestId(button))
      expect((await view.findByTestId('calendar-form-error')).textContent).toBe(words)
      cleanup()
    }
  })

  it('reads the events again after a delete whose outcome is not known, and not after one never sent', async () => {
    const reads = (): number => hubCalls().filter((call) => call.path === 'calendarsRead.listEvents').length
    for (const [error, more] of [[new CommandOutcomeUnknownError(), true], [new HubNotConnectedError(), false]] as const) {
      const view = mountScreen(React.createElement(CalendarScreen), {
        hub: hub({
          deleteEvent: () => {
            throw error
          },
        }),
      })
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      const button = await view.findByTestId('calendar-form-delete')
      const before = reads()
      fireEvent.click(button)
      await view.findByTestId('calendar-form-error')
      if (more) await waitFor(() => expect(reads()).toBeGreaterThan(before))
      else expect(reads()).toBe(before)
      cleanup()
    }
  })

  it('an accepted delete leaves nothing open, so the screen answers again', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
    fireEvent.click(await view.findByLabelText(/^Meeting,/))
    fireEvent.click(await view.findByTestId('calendar-form-delete'))
    await waitFor(() => expect(view.queryByTestId('calendar-form-save')).toBeNull())
    expect(view.queryByTestId('calendar-detail-header')).toBeNull()
  })

  it('an event: landing target opens the edit form of an editable event (the Dentist is neutral, the id 101)', async () => {
    const dentist = { id: '101', calendarId: 'hub:family', title: 'Dentist', startMs: at(14), endMs: at(15) }
    const view = mountScreen(React.createElement(CalendarScreen), { hub: { ...hub({}), 'calendarsRead.listEvents': [meeting, dentist] }, params: { target: 'event:101' } })
    const title = await view.findByTestId('calendar-form-title')
    expect((title as HTMLInputElement).value).toBe('Dentist')
  })

  it('an event: landing target on a read-only event opens the detail', async () => {
    const dentist = { id: '101', calendarId: 'hub:family', title: 'Dentist', startMs: at(14), endMs: at(15) }
    const view = mountScreen(React.createElement(CalendarScreen), { hub: { ...hub({ writes: [] }), 'calendarsRead.listEvents': [meeting, dentist] }, params: { target: 'event:101' } })
    const header = await view.findByTestId('calendar-detail-header')
    expect(header.textContent).toContain('Dentist')
  })

  it('an unreadable or unknown target opens nothing', async () => {
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}), params: { target: 'event:999' } })
    await view.findByLabelText(/^Meeting,/)
    await waitFor(() => expect(view.queryByTestId('calendar-detail-header')).toBeNull())
  })

  it('a day: target jumps to that day and consumes the param', async () => {
    const dayA = new Date(NOW.getFullYear(), NOW.getMonth() - 2, 10)
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}), params: { target: `day:${dayA.getFullYear()}-${String(dayA.getMonth() + 1).padStart(2, '0')}-10` } })
    await waitFor(() => expect(view.getByTestId('calendar-title').textContent).toContain(dayA.toLocaleString('en', { month: 'long' })))
    expect(routerCalls().some((c) => c.kind === 'setParams')).toBe(true)
  })

  it('landing on the SAME day again after browsing away applies it again', async () => {
    const dayA = new Date(NOW.getFullYear(), NOW.getMonth() - 2, 10)
    const target = `day:${dayA.getFullYear()}-${String(dayA.getMonth() + 1).padStart(2, '0')}-10`
    const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}), params: { target } })
    await waitFor(() => expect(view.getByTestId('calendar-title').textContent).toContain(dayA.toLocaleString('en', { month: 'long' })))
    const landed = view.getByTestId('calendar-title').textContent
    fireEvent.click(view.getByTestId('calendar-next'))
    await waitFor(() => expect(view.getByTestId('calendar-title').textContent).not.toBe(landed))
    setTestSearchParams({})
    fireEvent.click(view.getByTestId('calendar-next'))
    setTestSearchParams({ target })
    fireEvent.click(view.getByTestId('calendar-next'))
    await waitFor(() => expect(view.getByTestId('calendar-title').textContent).toBe(landed))
  })

  describe('the expanded phone month', () => {
    const expand = (): void => useCalendarPrefsStore.setState({ prefs: withMonthMode(CALENDAR_PREFS_DEFAULTS, 'expanded') })
    const todayCell = (view: ReturnType<typeof mountScreen>): Promise<HTMLElement> => view.findByTestId(`calendar-day-${new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime()}`)

    it('is compact by default, and the toggle switches it and remembers the choice', async () => {
      const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
      await view.findByLabelText(/^Meeting,/)
      fireEvent.click(view.getByTestId('calendar-month-mode'))
      expect(useCalendarPrefsStore.getState().prefs.monthMode).toBe('expanded')
      fireEvent.click(view.getByTestId('calendar-month-mode'))
      expect(useCalendarPrefsStore.getState().prefs.monthMode).toBe('compact')
    })

    it('has no toggle outside the month view', async () => {
      const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
      await view.findByLabelText(/^Meeting,/)
      fireEvent.click(view.getByText('Agenda'))
      expect(view.queryByTestId('calendar-month-mode')).toBeNull()
    })

    it('a tap on a day opens that day\'s list; an empty day says so', async () => {
      expand()
      const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
      const empty = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() === 15 ? 16 : 15).getTime()
      fireEvent.click(await view.findByTestId(`calendar-day-${empty}`))
      expect(await view.findByTestId('calendar-day-sheet-empty')).toBeTruthy()
    })

    it('a tap on a day lists its events, and an event there opens the edit form with the list closed', async () => {
      expand()
      const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
      fireEvent.click(await todayCell(view))
      const header = await view.findByTestId('calendar-day-sheet-header')
      expect(header).toBeTruthy()
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      expect(await view.findByTestId('calendar-form-save')).toBeTruthy()
      await waitFor(() => expect(view.queryByTestId('calendar-day-sheet-header')).toBeNull())
    })
  })

  describe('one function opens every event (planning#1474)', () => {
    const dentist = { id: '101', calendarId: 'hub:family', title: 'Dentist', startMs: at(14), endMs: at(15) }
    const withDentist = (over: Parameters<typeof hub>[0] = {}): HubResponses => ({ ...hub(over), 'calendarsRead.listEvents': [meeting, dentist] })
    const expand = (): void => useCalendarPrefsStore.setState({ prefs: withMonthMode(CALENDAR_PREFS_DEFAULTS, 'expanded') })
    const todayCell = (view: ReturnType<typeof mountScreen>): Promise<HTMLElement> => view.findByTestId(`calendar-day-${new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate()).getTime()}`)
    const land = (view: ReturnType<typeof mountScreen>, target: string): void => {
      setTestSearchParams({ target })
      // Any state change re-renders the screen so it reads the new param.
      fireEvent.click(view.getByTestId('calendar-month-mode'))
    }
    const titleOf = (view: ReturnType<typeof mountScreen>): string => (view.getByTestId('calendar-form-title') as HTMLInputElement).value

    it('on the web an event in the day list opens the form and closes the list', async () => {
      setTestPlatform('web')
      expand()
      const view = mountScreen(React.createElement(CalendarScreen), { hub: hub({}) })
      fireEvent.click(await todayCell(view))
      await view.findByTestId('calendar-day-sheet-header')
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      expect(await view.findByTestId('calendar-form-save')).toBeTruthy()
      await waitFor(() => expect(view.queryByTestId('calendar-day-sheet-header')).toBeNull())
    })

    it('a landing target with the day list open replaces it, one sheet at a time', async () => {
      expand()
      const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist() })
      fireEvent.click(await todayCell(view))
      await view.findByTestId('calendar-day-sheet-header')
      land(view, 'event:101')
      await waitFor(() => expect(view.queryByTestId('calendar-day-sheet-header')).toBeNull())
      // The list is gone BEFORE the form is presented: two native modals never swap in one render.
      expect(view.queryByTestId('calendar-form-title')).toBeNull()
      await waitFor(() => expect(titleOf(view)).toBe('Dentist'))
      expect(env.asked).toEqual([])
    })

    it('a landing target over an untouched form just switches to the other event', async () => {
      expand()
      const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist() })
      fireEvent.click(await todayCell(view))
      await view.findByTestId('calendar-day-sheet-header')
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
      land(view, 'event:101')
      await waitFor(() => expect(view.queryByTestId('calendar-form-title')).toBeNull())
      await waitFor(() => expect(titleOf(view)).toBe('Dentist'))
      expect(env.asked).toEqual([])
    })

    it('a landing target over a form with typed input asks first, and "keep" leaves the form and the typing alone', async () => {
      const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
      env.answer = false
      const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist(), params: { target: 'event:e1' } })
      await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
      fireEvent.change(view.getByTestId('calendar-form-title'), { target: { value: 'Meeting moved' } })
      land(view, 'event:101')
      await waitFor(() => expect(env.asked).toEqual(['Discard your changes?']))
      await waitFor(() => expect(warn).toHaveBeenCalledWith('calendar', expect.stringContaining('dropped'), expect.anything()))
      expect(titleOf(view)).toBe('Meeting moved')
    })

    it('a landing target over a form with typed input switches once the person discards', async () => {
      env.answer = true
      const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist(), params: { target: 'event:e1' } })
      await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
      fireEvent.change(view.getByTestId('calendar-form-title'), { target: { value: 'Meeting moved' } })
      land(view, 'event:101')
      await waitFor(() => expect(titleOf(view)).toBe('Dentist'), { timeout: 3000 })
      expect(env.asked).toEqual(['Discard your changes?'])
    })

    it('a request answered after the screen is gone does nothing', async () => {
      const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
      let answer: (keep: boolean) => void = () => undefined
      env.answer = new Promise<boolean>((resolve) => {
        answer = resolve
      })
      const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist(), params: { target: 'event:e1' } })
      await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
      fireEvent.change(view.getByTestId('calendar-form-title'), { target: { value: 'Meeting moved' } })
      land(view, 'event:101')
      await waitFor(() => expect(env.asked.length).toBe(1))
      view.unmount()
      answer(false)
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(warn).not.toHaveBeenCalledWith('calendar', expect.stringContaining('dropped'), expect.anything())
    })

    it('a tap before the hub has said who the session is waits, then opens the form by the answer', async () => {
      let release: (me: unknown) => void = () => undefined
      const late = new Promise<unknown>((resolve) => {
        release = resolve
      })
      const view = mountScreen(React.createElement(CalendarScreen), { hub: { ...hub({}), 'auth.me': () => late } })
      fireEvent.click(await view.findByLabelText(/^Meeting,/))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(view.queryByTestId('calendar-detail-header')).toBeNull()
      expect(view.queryByTestId('calendar-form-title')).toBeNull()
      release({ id: 'u1', username: 'tester' })
      expect(await view.findByTestId('calendar-form-title')).toBeTruthy()
      expect(view.queryByTestId('calendar-detail-header')).toBeNull()
    })
  })

  describe('a request is judged against the sheet it is for (planning#1474)', () => {
    const dentist = { id: '101', calendarId: 'hub:family', title: 'Dentist', startMs: at(14), endMs: at(15) }
    const withDentist = (extra: HubResponses = {}): HubResponses => ({ ...hub({}), 'calendarsRead.listEvents': [meeting, dentist], ...extra })
    const ME = { id: 'u1', username: 'tester' }
    const titleOf = (view: ReturnType<typeof mountScreen>): string => (view.getByTestId('calendar-form-title') as HTMLInputElement).value
    const noForm = (view: ReturnType<typeof mountScreen>): boolean => view.queryByTestId('calendar-form-title') === null
    const later = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
    const deferred = (): { readonly promise: Promise<unknown>; readonly resolve: (value: unknown) => void } => {
      let resolve: (value: unknown) => void = () => undefined
      const promise = new Promise<unknown>((done) => {
        resolve = done
      })
      return { promise, resolve }
    }
    const land = (view: ReturnType<typeof mountScreen>, target: string): void => {
      setTestSearchParams({ target })
      fireEvent.click(view.getByTestId('calendar-month-mode'))
    }

    describe('a save that settles after the person moved on', () => {
      async function openThenCancelDuringSave(save: ReturnType<typeof deferred>): Promise<ReturnType<typeof mountScreen>> {
        const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist({ 'calendarsEdit.updateEvent': () => save.promise }) })
        fireEvent.click(await view.findByLabelText(/^Meeting,/))
        await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
        fireEvent.click(view.getByTestId('calendar-form-save'))
        fireEvent.click(view.getByText('Cancel'))
        await waitFor(() => expect(noForm(view)).toBe(true))
        fireEvent.click(await view.findByLabelText(/^Dentist,/))
        await waitFor(() => expect(titleOf(view)).toBe('Dentist'), { timeout: 3000 })
        return view
      }

      it('success: the other event stays open', async () => {
        const save = deferred()
        const view = await openThenCancelDuringSave(save)
        save.resolve({ ok: true })
        await later(40)
        expect(titleOf(view)).toBe('Dentist')
      })

      it('failure: its error is not written into the other event\'s form', async () => {
        const save = deferred()
        const view = await openThenCancelDuringSave(save)
        save.resolve({ ok: false, reason: 'source-unavailable' })
        await later(40)
        expect(titleOf(view)).toBe('Dentist')
        expect(view.queryByTestId('calendar-form-error')).toBeNull()
      })

      it('a New form: a save started from one New form does not close the next', async () => {
        const save = deferred()
        const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist({ 'calendarsEdit.createEvent': () => save.promise }) })
        await view.findByLabelText(/^Meeting,/)
        fireEvent.click(view.getByTestId('calendar-new'))
        fireEvent.change(await view.findByTestId('calendar-form-title'), { target: { value: 'First' } })
        fireEvent.click(view.getByTestId('calendar-form-save'))
        fireEvent.click(view.getByText('Cancel'))
        await waitFor(() => expect(noForm(view)).toBe(true))
        fireEvent.click(view.getByTestId('calendar-new'))
        await waitFor(() => expect(titleOf(view)).toBe(''), { timeout: 3000 })
        save.resolve({ ok: true })
        await later(40)
        expect(titleOf(view)).toBe('')
      })
    })

    describe('a request made while the open form is being saved', () => {
      async function typedAndSaving(save: ReturnType<typeof deferred>): Promise<ReturnType<typeof mountScreen>> {
        env.answer = false
        const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist({ 'calendarsEdit.updateEvent': () => save.promise }), params: { target: 'event:e1' } })
        await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
        fireEvent.change(view.getByTestId('calendar-form-title'), { target: { value: 'Meeting moved' } })
        fireEvent.click(view.getByTestId('calendar-form-save'))
        land(view, 'event:101')
        await later(60)
        return view
      }

      it('does not ask to discard what is being written, and opens after the save went through', async () => {
        const save = deferred()
        const view = await typedAndSaving(save)
        expect(env.asked).toEqual([])
        expect(titleOf(view)).toBe('Meeting moved')
        save.resolve({ ok: true })
        await waitFor(() => expect(titleOf(view)).toBe('Dentist'), { timeout: 3000 })
        expect(env.asked).toEqual([])
      })

      it('after a failed save the form stays with its error and the discard question applies', async () => {
        const save = deferred()
        const view = await typedAndSaving(save)
        save.resolve({ ok: false, reason: 'source-unavailable' })
        await waitFor(() => expect(env.asked).toEqual(['Discard your changes?']))
        expect(titleOf(view)).toBe('Meeting moved')
        expect(view.getByTestId('calendar-form-error')).toBeTruthy()
      })

      it('is dropped when the person closes the form meanwhile, so a late save opens nothing', async () => {
        const save = deferred()
        const view = await typedAndSaving(save)
        fireEvent.click(view.getByText('Cancel'))
        await waitFor(() => expect(noForm(view)).toBe(true))
        save.resolve({ ok: true })
        await later(600)
        expect(noForm(view)).toBe(true)
      })
    })

    describe('a sheet right after another closed', () => {
      async function closeThenTap(platform: 'ios' | 'web', tap: (view: ReturnType<typeof mountScreen>) => void): Promise<{ readonly view: ReturnType<typeof mountScreen>; readonly closedAt: number }> {
        setTestPlatform(platform)
        const view = mountScreen(React.createElement(CalendarScreen), { hub: withDentist() })
        fireEvent.click(await view.findByLabelText(/^Meeting,/))
        await waitFor(() => expect(titleOf(view)).toBe('Meeting'))
        // Stamped BEFORE the click: the screen stamps its own close during it, so the wait measured here is never the shorter one.
        const closedAt = Date.now()
        fireEvent.click(view.getByText('Cancel'))
        await waitFor(() => expect(noForm(view)).toBe(true))
        tap(view)
        return { view, closedAt }
      }

      it('native: an event waits out the dismissal of the close before it is presented', async () => {
        const { view, closedAt } = await closeThenTap('ios', (v) => fireEvent.click(v.getByLabelText(/^Dentist,/)))
        await later(120)
        expect(noForm(view)).toBe(true)
        await waitFor(() => expect(titleOf(view)).toBe('Dentist'), { timeout: 3000 })
        expect(Date.now() - closedAt).toBeGreaterThanOrEqual(430)
      })

      it('native: New waits the same way', async () => {
        const { view, closedAt } = await closeThenTap('ios', (v) => fireEvent.click(v.getByTestId('calendar-new')))
        await later(120)
        expect(noForm(view)).toBe(true)
        await waitFor(() => expect(titleOf(view)).toBe(''), { timeout: 3000 })
        expect(Date.now() - closedAt).toBeGreaterThanOrEqual(430)
      })

      it('web: there is no dismissal to wait for, it opens at once', async () => {
        const { view, closedAt } = await closeThenTap('web', (v) => fireEvent.click(v.getByLabelText(/^Dentist,/)))
        await waitFor(() => expect(titleOf(view)).toBe('Dentist'))
        expect(Date.now() - closedAt).toBeLessThan(400)
      })
    })

    describe('a tap made before the hub said who the session is', () => {
      const lateSession = (): { readonly hub: HubResponses; readonly release: () => void } => {
        const gate = deferred()
        return { hub: withDentist({ 'auth.me': () => gate.promise }), release: () => gate.resolve(ME) }
      }

      it('is dropped when the person opens New instead, and never closes it', async () => {
        const { hub: late, release } = lateSession()
        const view = mountScreen(React.createElement(CalendarScreen), { hub: late })
        fireEvent.click(await view.findByLabelText(/^Meeting,/))
        fireEvent.click(view.getByTestId('calendar-new'))
        await waitFor(() => expect(titleOf(view)).toBe(''))
        release()
        await later(60)
        expect(titleOf(view)).toBe('')
      })

      it('is dropped when the person changes month', async () => {
        const { hub: late, release } = lateSession()
        const view = mountScreen(React.createElement(CalendarScreen), { hub: late })
        fireEvent.click(await view.findByLabelText(/^Meeting,/))
        fireEvent.click(view.getByTestId('calendar-next'))
        release()
        await later(60)
        expect(noForm(view)).toBe(true)
        expect(view.queryByTestId('calendar-detail-header')).toBeNull()
      })
    })

    describe('a session or calendars read that could not answer', () => {
      const failedSession = (): HubResponses =>
        withDentist({
          'auth.me': () => {
            throw new Error('offline')
          },
        })

      it('a tap opens the read-only detail that says it cannot check, never "not listed" and never silence', async () => {
        const view = mountScreen(React.createElement(CalendarScreen), { hub: failedSession() })
        fireEvent.click(await view.findByLabelText(/^Meeting,/))
        expect(await view.findByTestId('calendar-detail-header')).toBeTruthy()
        expect(view.getByText(/could not confirm what you may change/)).toBeTruthy()
        expect(view.queryByText(/calendar is not available/)).toBeNull()
        expect(view.queryByTestId('calendar-detail-delete')).toBeNull()
        expect(noForm(view)).toBe(true)
      })

      it('a landing target opens the same detail, logs it, and clears the param', async () => {
        const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
        const view = mountScreen(React.createElement(CalendarScreen), { hub: failedSession(), params: { target: 'event:101' } })
        const header = await view.findByTestId('calendar-detail-header')
        expect(header.textContent).toContain('Dentist')
        expect(warn).toHaveBeenCalledWith('calendar', expect.stringContaining('could not be checked'), expect.anything())
        expect(routerCalls().some((c) => c.kind === 'setParams')).toBe(true)
      })
    })
  })

  describe('the expanded month, to a screen reader', () => {
    it('a day names its events, and counts them when there are many', async () => {
      useCalendarPrefsStore.setState({ prefs: withMonthMode(CALENDAR_PREFS_DEFAULTS, 'expanded') })
      const many = ['A', 'B', 'C', 'D', 'E'].map((title, index) => ({ id: `m${index}`, calendarId: 'hub:family', title, startMs: at(8 + index), endMs: at(9 + index) }))
      const today = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate())
      const other = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() === 15 ? 16 : 15)
      const spread = [meeting, ...many.map((event) => ({ ...event, startMs: other.getTime() + 3_600_000 * 8, endMs: other.getTime() + 3_600_000 * 9 }))]
      const view = mountScreen(React.createElement(CalendarScreen), { hub: { ...hub({}), 'calendarsRead.listEvents': spread } })
      const cell = await view.findByTestId(`calendar-day-${today.getTime()}`)
      await waitFor(() => expect(cell.getAttribute('aria-label')).toMatch(/, Meeting$/))
      const busy = await view.findByTestId(`calendar-day-${other.getTime()}`)
      await waitFor(() => expect(busy.getAttribute('aria-label')).toMatch(/, 5 events$/))
    })
  })
})
