/**
 * @vitest-environment jsdom
 *
 * "When the doorbell rings" on the camera panel: a row per phone of the signed-in person, a sheet of four choices, and
 * what each state of the read and of the write draws.
 */
import { QueryClient, useQueryClient } from '@tanstack/react-query'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { doorbellRingKey, keepRingAnswer } from '../../../../data/use-doorbell-ring.js'
import { hubCalls } from '../../../../testing/hub-stub.js'
import { mountScreen } from '../../../../testing/mount.js'
import { DoorbellRingSection } from '../DoorbellRingSection.js'

vi.mock('../../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(() => cleanup())

type Phone = Record<string, unknown>

const phone = (deviceId: number, extra: Phone = {}): Phone => ({
  deviceId,
  label: `Phone ${deviceId}`,
  mode: 'off',
  setByUser: 'own',
  ...extra,
})

const list = (...phones: readonly Phone[]): Phone => ({ supported: true, phones })

const DOORBELL = { entries: [{ capName: 'doorbell' }] }

function mount(getMine: unknown, extra: Record<string, unknown> = {}): void {
  mountScreen(React.createElement(DoorbellRingSection, { deviceId: 101 }), {
    hub: { 'deviceManager.getBindings': DOORBELL, 'doorbellCall.getMine': getMine, ...extra },
  })
}

const calls = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
const row = (id: number): HTMLElement => screen.getByTestId(`doorbell-ring-phone-${id}`)
const option = (choice: string): HTMLElement => screen.getByTestId(`doorbell-ring-choice-${choice}`)
const inert = (el: HTMLElement): boolean => el.getAttribute('aria-disabled') === 'true'
const open = async (id: number): Promise<void> => {
  fireEvent.click(await screen.findByTestId(`doorbell-ring-phone-${id}`))
  await screen.findByTestId('doorbell-ring-choice-off')
}

interface Deferred {
  readonly promise: Promise<unknown>
  readonly resolve: (value: unknown) => void
}
function deferred(): Deferred {
  let resolve: (value: unknown) => void = () => undefined
  const promise = new Promise<unknown>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('when the section is drawn', () => {
  it('one row per phone with the choice in force, and whose phones they are', async () => {
    mount(list(phone(1, { mode: 'call' }), phone(2)))
    expect((await screen.findByTestId('doorbell-ring-phone-1')).textContent).toContain('Call')
    expect(row(2).textContent).toContain('Nothing')
    expect(screen.getByText('When the doorbell rings')).toBeTruthy()
    expect(screen.getByText('Only for your own phones: everyone at home chooses for theirs.')).toBeTruthy()
    expect(calls('doorbellCall.getMine')).toEqual([{ deviceId: 101 }])
  })

  it.each([
    ['a hub without the method', undefined],
    ['a read that has not answered', () => new Promise(() => undefined)],
    ['a device that is not a doorbell', { supported: false, phones: [] }],
    ['no phone of theirs', { supported: true, phones: [] }],
  ])('%s draws nothing', async (_name, getMine) => {
    mountScreen(React.createElement(DoorbellRingSection, { deviceId: 101 }), {
      hub: { 'deviceManager.getBindings': DOORBELL, ...(getMine === undefined ? {} : { 'doorbellCall.getMine': getMine }) },
    })
    await waitFor(() => expect(calls('doorbellCall.getMine').length).toBe(1))
    await settle()
    expect(screen.queryByTestId('doorbell-ring-section')).toBeNull()
  })

  it('a camera with no doorbell is not asked about', async () => {
    mount(list(phone(1)), { 'deviceManager.getBindings': { entries: [{ capName: 'motion' }] } })
    await waitFor(() => expect(calls('deviceManager.getBindings').length).toBe(1))
    await settle()
    expect(calls('doorbellCall.getMine')).toEqual([])
    expect(screen.queryByTestId('doorbell-ring-section')).toBeNull()
  })

  it.each([
    ['a failed read', () => {
      throw new Error('unreachable')
    }],
    ['an unreadable answer', { phones: 'x' }],
  ])('%s is a line saying so, not "no phones"', async (_name, getMine) => {
    mount(getMine)
    expect(await screen.findByText('Your doorbell choices could not be read.')).toBeTruthy()
    expect(screen.queryByText(/Only for your own phones/)).toBeNull()
  })
})

describe('the sheet of choices', () => {
  it('four choices with a line each, the one in force ticked', async () => {
    mount(list(phone(1, { mode: 'call' })))
    await open(1)
    expect(option('call').getAttribute('aria-checked')).toBe('true')
    expect(option('off').getAttribute('aria-checked')).toBe('false')
    expect(option('off').textContent).toContain('Your rules’ alerts still arrive.')
    expect(option('both').textContent).toContain('Rings, and the alert stays in the list.')
  })

  it('a phone that cannot be called: both call choices are inert, with the reason', async () => {
    mount(list(phone(1, { canBeCalled: false })), { 'doorbellCall.setMine': list(phone(1)) })
    await open(1)
    for (const choice of ['call', 'both']) {
      expect(inert(option(choice))).toBe(true)
      expect(option(choice).textContent).toContain('This phone cannot be called.')
      fireEvent.click(option(choice))
    }
    expect(inert(option('notification'))).toBe(false)
    await settle()
    expect(calls('doorbellCall.setMine')).toEqual([])
  })

  it('a calls-only phone: Notification is inert, and both promises no notification', async () => {
    mount(list(phone(1, { callsOnly: true, mode: 'both' })))
    expect((await screen.findByTestId('doorbell-ring-phone-1')).textContent).toContain('no notification arrives')
    await open(1)
    expect(inert(option('notification'))).toBe(true)
    expect(option('notification').textContent).toContain('takes calls only')
    expect(inert(option('both'))).toBe(false)
    expect(option('both').textContent).not.toContain('stays in the list')
  })

  it('a choice in force that is now inert stays ticked, and Nothing stays choosable', async () => {
    mount(list(phone(1, { canBeCalled: false, mode: 'call' })))
    expect((await screen.findByTestId('doorbell-ring-phone-1')).textContent).toContain('This phone cannot be called.')
    await open(1)
    expect(option('call').getAttribute('aria-checked')).toBe('true')
    expect(inert(option('off'))).toBe(false)
  })

  it('the choice in force writes nothing', async () => {
    mount(list(phone(1, { mode: 'call' })), { 'doorbellCall.setMine': list(phone(1)) })
    await open(1)
    fireEvent.click(option('call'))
    await settle()
    expect(calls('doorbellCall.setMine')).toEqual([])
  })
})

describe('saving a choice', () => {
  it('applies at once: the row shows it, a second change waits, the answer is the new truth', async () => {
    const answer = deferred()
    mount(list(phone(1)), { 'doorbellCall.setMine': () => answer.promise })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByTestId('doorbell-ring-saving-1')).toBeTruthy()
    expect(calls('doorbellCall.setMine')).toEqual([{ deviceId: 101, phoneId: 1, mode: 'call' }])
    expect(row(1).textContent).toContain('Nothing')
    await waitFor(() => expect(screen.queryByTestId('doorbell-ring-choice-off')).toBeNull())
    fireEvent.click(row(1))
    await settle()
    expect(screen.queryByTestId('doorbell-ring-choice-off')).toBeNull()

    await act(async () => answer.resolve(list(phone(1, { mode: 'call' }))))
    await waitFor(() => expect(row(1).textContent).toContain('Call'))
    expect(screen.queryByTestId('doorbell-ring-saving-1')).toBeNull()
  })

  it('a second phone is sent only after the first is answered, so answers arrive in order', async () => {
    const first = deferred()
    let sent = 0
    mount(list(phone(1), phone(2)), {
      'doorbellCall.setMine': () => {
        sent += 1
        return sent === 1 ? first.promise : list(phone(1, { mode: 'call' }), phone(2, { mode: 'notification' }))
      },
    })
    await open(1)
    fireEvent.click(option('call'))
    await waitFor(() => expect(screen.queryByTestId('doorbell-ring-choice-off')).toBeNull())
    await open(2)
    fireEvent.click(option('notification'))
    await settle()
    expect(calls('doorbellCall.setMine').length).toBe(1)
    await act(async () => first.resolve(list(phone(1, { mode: 'call' }), phone(2))))
    await waitFor(() => expect(row(2).textContent).toContain('Notification'))
    expect(row(1).textContent).toContain('Call')
  })

  it.each([
    ['list-full', 'The doorbell’s list of phones is full.'],
    ['cannot-be-called', 'This phone cannot be called.'],
    ['not-yours', 'This phone is not one of yours any more.'],
    ['no-doorbell', 'This camera has no doorbell you can see.'],
  ])('a refusal (%s) keeps the old value and says why', async (reason, text) => {
    mount(list(phone(1, { mode: 'notification' })), { 'doorbellCall.setMine': { status: 'refused', reason } })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText(text)).toBeTruthy()
    expect(row(1).textContent).toContain('Notification')
  })

  it('a failed write keeps the old value, says so and reads again', async () => {
    mount(list(phone(1)), {
      'doorbellCall.setMine': () => {
        throw new Error('down')
      },
    })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText('The choice was not saved.')).toBeTruthy()
    expect(row(1).textContent).toContain('Nothing')
    await waitFor(() => expect(calls('doorbellCall.getMine').length).toBe(2))
  })
})

describe('a late read', () => {
  it('does not overwrite the answer of a write', async () => {
    const client = new QueryClient()
    const key = ['ring']
    const late = deferred()
    client.setQueryData(key, list(phone(1)))
    const reading = client.fetchQuery({ queryKey: key, queryFn: () => late.promise, staleTime: 0 }).catch(() => undefined)
    await keepRingAnswer(client, key, { supported: true, phones: [] })
    late.resolve(list(phone(1)))
    await reading
    await new Promise((done) => setTimeout(done, 10))
    expect(client.getQueryData(key)).toEqual({ supported: true, phones: [] })
    client.clear()
  })
})

/** The section with the query client in reach (a re-read on demand) and a way to close and reopen the panel. */
let client: QueryClient
let setPanel: (open: boolean) => void = () => undefined
function Host(): React.ReactElement {
  const queryClient = useQueryClient()
  const [panel, set] = React.useState(true)
  React.useEffect(() => {
    client = queryClient
    setPanel = set
  }, [queryClient])
  return React.createElement(React.Fragment, null, panel ? React.createElement(DoorbellRingSection, { deviceId: 101 }) : null)
}
function mountHost(hub: Record<string, unknown>): void {
  mountScreen(React.createElement(Host), { hub: { 'deviceManager.getBindings': DOORBELL, ...hub } })
}
const reread = async (): Promise<void> => {
  await act(() => client.refetchQueries({ queryKey: ['v2', 'doorbell-ring'] }))
  await settle()
}
const sheetGone = (): Promise<void> => waitFor(() => expect(screen.queryByTestId('doorbell-ring-choice-off')).toBeNull())
const down = (): never => {
  throw new Error('down')
}
const UNREAD = 'Your doorbell choices could not be read.'

describe('a sheet whose phone can no longer be vouched for', () => {
  it.each([
    ['a failed re-read', down],
    ['the phone leaving the list', () => list(phone(2))],
  ])('%s closes it for good: a later good read does not reopen it', async (_name, bad) => {
    let answer: () => unknown = () => list(phone(1), phone(2))
    mountHost({ 'doorbellCall.getMine': () => answer() })
    await open(1)
    answer = bad
    await reread()
    await sheetGone()
    answer = () => list(phone(1), phone(2))
    await reread()
    await settle()
    expect(screen.queryByTestId('doorbell-ring-choice-off')).toBeNull()
    await open(1)
  })
})

describe('after a write that did not go through', () => {
  it('a refusal reads again, so the sheet offers what is true now, and the reason stays', async () => {
    let reads = 0
    mount(
      () => {
        reads += 1
        return list(phone(1, reads === 1 ? {} : { canBeCalled: false }))
      },
      { 'doorbellCall.setMine': { status: 'refused', reason: 'cannot-be-called' } },
    )
    await open(1)
    fireEvent.click(option('call'))
    await waitFor(() => expect(calls('doorbellCall.getMine').length).toBe(2))
    expect(await screen.findByTestId('doorbell-ring-phone-1-error')).toBeTruthy()
    await sheetGone()
    await open(1)
    expect(inert(option('call'))).toBe(true)
  })

  it.each([
    ['not-yours', list(phone(2)), 'Phone 1: This phone is not one of yours any more.'],
    ['not-yours', list(), 'Phone 1: This phone is not one of yours any more.'],
    ['no-doorbell', { supported: false, phones: [] }, 'Phone 1: This camera has no doorbell you can see.'],
  ])('a refusal (%s) stays readable when the re-read drops the phone', async (reason, after, text) => {
    let reads = 0
    mount(
      () => {
        reads += 1
        return reads === 1 ? list(phone(1)) : after
      },
      { 'doorbellCall.setMine': { status: 'refused', reason } },
    )
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByTestId('doorbell-ring-phone-1')).toBeNull()
  })

  it('a failed re-read keeps the rows and keeps saying the choice was not saved', async () => {
    let reads = 0
    mount(
      () => {
        reads += 1
        return reads === 1 ? list(phone(1)) : down()
      },
      { 'doorbellCall.setMine': down },
    )
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText(UNREAD)).toBeTruthy()
    expect(screen.getByText('The choice was not saved.')).toBeTruthy()
    expect(row(1).textContent).toContain('Nothing')
    await sheetGone()
    // The kept row still opens.
    await open(1)
  })

  it('the line goes when the panel is reopened and a newer read answers', async () => {
    mountHost({ 'doorbellCall.getMine': list(phone(1)), 'doorbellCall.setMine': down })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText('The choice was not saved.')).toBeTruthy()
    await settle()
    act(() => setPanel(false))
    act(() => setPanel(true))
    await screen.findByTestId('doorbell-ring-phone-1')
    await waitFor(() => expect(screen.queryByText('The choice was not saved.')).toBeNull())
  })

  it('a re-read that fails does not clear the line', async () => {
    let good = true
    mountHost({ 'doorbellCall.getMine': () => (good ? list(phone(1)) : down()), 'doorbellCall.setMine': down })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText('The choice was not saved.')).toBeTruthy()
    await settle()
    good = false
    await reread()
    expect(screen.getByText('The choice was not saved.')).toBeTruthy()
  })

  it('the line goes when that phone’s sheet is opened again', async () => {
    mount(list(phone(1), phone(2)), { 'doorbellCall.setMine': { status: 'refused', reason: 'list-full' } })
    await open(1)
    fireEvent.click(option('call'))
    expect(await screen.findByText('The doorbell’s list of phones is full.')).toBeTruthy()
    await sheetGone()
    await open(1)
    expect(screen.queryByText('The doorbell’s list of phones is full.')).toBeNull()
  })
})

describe('when the bindings could not be read', () => {
  it('the hub is asked anyway and a doorbell is still drawn', async () => {
    mount(list(phone(1)), { 'deviceManager.getBindings': down })
    expect(await screen.findByTestId('doorbell-ring-phone-1')).toBeTruthy()
  })

  it.each([
    ['not a doorbell', { supported: false, phones: [] }],
    ['a failed read of a camera not known to be a doorbell', down],
  ])('%s draws nothing', async (_name, getMine) => {
    mount(getMine, { 'deviceManager.getBindings': down })
    await waitFor(() => expect(calls('doorbellCall.getMine').length).toBe(1))
    await settle()
    expect(screen.queryByTestId('doorbell-ring-section')).toBeNull()
  })
})

describe('while saving', () => {
  it('the row says so to a screen reader', async () => {
    mount(list(phone(1)), { 'doorbellCall.setMine': () => new Promise(() => undefined) })
    await open(1)
    fireEvent.click(option('call'))
    const saving = await screen.findByTestId('doorbell-ring-saving-1')
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(saving.getAttribute('aria-label')).toBe('Saving the choice for Phone 1. Still Nothing.')
  })
})

describe('the cache key', () => {
  it('separates servers, sessions and cameras, and never holds the token', () => {
    const key = (server: string, token: string, device = 101): string => JSON.stringify(doorbellRingKey(server, token, device))
    const base = key('https://a.invalid', 'token-one')
    expect(key('https://a.invalid', 'token-one')).toBe(base)
    expect(key('https://b.invalid', 'token-one')).not.toBe(base)
    expect(key('https://a.invalid', 'token-two')).not.toBe(base)
    expect(key('https://a.invalid', 'token-one', 102)).not.toBe(base)
    expect(base).not.toContain('token-one')
  })
})
