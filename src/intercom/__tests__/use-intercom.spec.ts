/**
 * @vitest-environment jsdom
 *
 * The hook keeps the microphone safe: `stop` runs on every way the floor can end (planning#1305).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { AppState, type AppStateStatus } from 'react-native'
import type { WalkieEventName } from 'dominevo-push-kit'

import type { IntercomPort } from '../intercom-native.js'

interface Fake {
  readonly port: IntercomPort
  readonly stop: ReturnType<typeof vi.fn>
  readonly answerStart: (ok: boolean) => void
  readonly emit: (event: WalkieEventName) => void
}

function makeFake(): Fake {
  let answer: (ok: boolean) => void = () => undefined
  const listeners = new Map<WalkieEventName, () => void>()
  const stop = vi.fn(() => Promise.resolve())
  const port: IntercomPort = {
    moduleAvailable: true,
    isEnabled: () => Promise.resolve(true),
    token: () => Promise.resolve('tok'),
    targets: () => {
      targetReads += 1
      return Promise.resolve([{ kind: 'device', id: 7, name: 'Kitchen', available: true }])
    },
    start: () =>
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    stop,
    rejoin: () => Promise.resolve(),
    setDoNotDisturb: () => Promise.resolve(),
    isDoNotDisturb: () => Promise.resolve(false),
    onEvent: (event, listener) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  return { port, stop, answerStart: (ok) => answer(ok), emit: (event) => listeners.get(event)?.() }
}

let fake: Fake
let appStateListener: ((state: AppStateStatus) => void) | null = null
/** What the registration read answers: an id, null (none), or a failure. */
let registered: number | null | 'fails' = 7
let targetReads = 0

vi.mock('../intercom-native.js', async (orig) => ({
  ...(await orig<typeof import('../intercom-native.js')>()),
  loadIntercomPort: () => Promise.resolve(fake.port),
  readPersonalDeviceId: () => (registered === 'fails' ? Promise.reject(new Error('meta unreadable')) : Promise.resolve(registered)),
}))

import { useIntercom } from '../use-intercom.js'

async function mounted() {
  const hook = renderHook(() => useIntercom())
  await waitFor(() => expect(hook.result.current.targets?.status).toBe('answered'))
  const targets = hook.result.current.targets
  if (targets === null || targets.status !== 'answered') throw new Error('no targets')
  const row = targets.list.devices[0]
  if (row === undefined) throw new Error('no row')
  return { ...hook, row }
}

beforeEach(() => {
  fake = makeFake()
  registered = 7
  targetReads = 0
  appStateListener = null
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener
    return { remove: () => undefined }
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('a phone that is not a personal device on the hub', () => {
  it('is told so, and never joins the channel or reads targets', async () => {
    registered = null
    const { result } = renderHook(() => useIntercom())
    await waitFor(() => expect(result.current.registration).toBe('missing'))
    expect(targetReads).toBe(0)
    expect(result.current.targets).toBeNull()
  })

  it('is not told so when the registration read failed: unknown is not absent', async () => {
    registered = 'fails'
    const { result } = renderHook(() => useIntercom())
    await waitFor(() => expect(result.current.targets?.status).toBe('answered'))
    expect(result.current.registration).toBe('unknown')
  })

  it('is a registered one when the hub knows it', async () => {
    const { result } = await mounted()
    expect(result.current.registration).toBe('registered')
  })
})

describe('the hook stops the microphone', () => {
  it('when the finger lifts before the start answers', async () => {
    const { result, row } = await mounted()
    act(() => result.current.press(row))
    act(() => result.current.release())
    await act(async () => fake.answerStart(true))
    expect(result.current.talk.phase).toBe('idle')
    expect(fake.stop).toHaveBeenCalled()
  })

  it('on a refusal, and shows the refused row', async () => {
    const { result, row } = await mounted()
    act(() => result.current.press(row))
    await act(async () => fake.answerStart(false))
    expect(result.current.talk.phase).toBe('refused')
    expect(fake.stop).toHaveBeenCalled()
  })

  it('when the channel ends while talking', async () => {
    const { result, row } = await mounted()
    act(() => result.current.press(row))
    await act(async () => fake.answerStart(true))
    expect(result.current.talk.phase).toBe('talking')
    fake.stop.mockClear()
    await act(async () => fake.emit('onWalkieEnded'))
    expect(result.current.talk.phase).toBe('idle')
    expect(fake.stop).toHaveBeenCalled()
  })

  it('when the channel ends before the start answers, and the refusal still shows', async () => {
    const { result, row } = await mounted()
    act(() => result.current.press(row))
    await act(async () => fake.emit('onWalkieEnded'))
    expect(fake.stop).toHaveBeenCalled()
    await act(async () => fake.answerStart(false))
    expect(result.current.talk.phase).toBe('refused')
  })

  it('when the screen unmounts while starting', async () => {
    const { result, row, unmount } = await mounted()
    act(() => result.current.press(row))
    fake.stop.mockClear()
    unmount()
    expect(fake.stop).toHaveBeenCalled()
  })

  it('when the screen unmounts while talking', async () => {
    const { result, row, unmount } = await mounted()
    act(() => result.current.press(row))
    await act(async () => fake.answerStart(true))
    fake.stop.mockClear()
    unmount()
    expect(fake.stop).toHaveBeenCalled()
  })

  it('when the app leaves the foreground with a finger held', async () => {
    const { result, row } = await mounted()
    act(() => result.current.press(row))
    await act(async () => fake.answerStart(true))
    fake.stop.mockClear()
    act(() => appStateListener?.('background'))
    expect(result.current.talk.phase).toBe('idle')
    expect(fake.stop).toHaveBeenCalled()
  })
})
