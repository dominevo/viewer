/**
 * @vitest-environment jsdom
 *
 * planning#1368: the talk button in front of a page that does the talking, in the browser and in the app.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmbedChannel, registerEmbedChannel, type EmbedChannel } from '../embed-channel.js'
import type { PlayerCommand } from '../embed-player-messages.js'
import { PAGE_ANSWER_MAX_MS, type PageTalkAudio, usePageIntercom } from '../use-page-intercom.js'

let posted: PlayerCommand[] = []
let offs: (() => void)[] = []
function pageOf(deviceId: number): EmbedChannel {
  const channel = createEmbedChannel((command) => void posted.push(command))
  offs.push(registerEmbedChannel(deviceId, channel))
  return channel
}
const press = (hook: { current: { controller: { toggle: () => void } } }): void => act(() => hook.current.controller.toggle())

beforeEach(() => {
  vi.useFakeTimers()
  posted = []
})
afterEach(() => {
  cleanup()
  for (const off of offs) off()
  offs = []
  vi.useRealTimers()
})

describe('in the browser', () => {
  it('finds a page that comes after the button, and follows its states', () => {
    const { result } = renderHook(() => usePageIntercom(7))
    expect(result.current.isThere).toBe(false)
    press(result)
    let page = createEmbedChannel()
    act(() => {
      page = pageOf(7)
    })
    expect(result.current.isThere).toBe(true)
    press(result)
    // In the touch itself.
    expect(posted).toEqual([{ kind: 'setMic', value: true }])
    act(() => page.setMicState('starting'))
    expect(result.current.controller).toMatchObject({ talking: false, busy: true, error: null })
    act(() => page.setMicState('talking'))
    expect(result.current.controller).toMatchObject({ talking: true, busy: false })
    press(result)
    expect(posted.at(-1)).toEqual({ kind: 'setMic', value: false })
  })

  it('says why, and says the same again when it happens again', () => {
    const { result } = renderHook(() => usePageIntercom(7))
    let page = createEmbedChannel()
    act(() => {
      page = pageOf(7)
    })
    act(() => page.setMicState('error', 'talk-busy'))
    expect(result.current.controller.error).toBe('talk-busy')
    press(result)
    expect(result.current.controller.error).toBeNull()
    act(() => page.setMicState('error', 'talk-busy'))
    expect(result.current.controller.error).toBe('talk-busy')
  })

  it('has nothing to say of a page that is gone', () => {
    const { result } = renderHook(() => usePageIntercom(7))
    let page = createEmbedChannel()
    act(() => {
      page = pageOf(7)
    })
    act(() => page.setMicState('talking'))
    act(() => offs[0]?.())
    expect(result.current).toMatchObject({ isThere: false, controller: { talking: false } })
  })
})

describe('in the app', () => {
  let steps: string[] = []
  const audio: PageTalkAudio = {
    prepare: async () => void steps.push('prepare'),
    done: () => void steps.push('done'),
  }
  beforeEach(() => {
    steps = []
  })
  async function withPage() {
    const page = pageOf(7)
    const hook = renderHook(() => usePageIntercom(7, audio))
    steps = []
    return { page, ...hook }
  }

  it('has the sound of the phone ready before the page opens the microphone, and gives it back after', async () => {
    const { page, result } = await withPage()
    press(result)
    expect(steps).toEqual(['prepare'])
    expect(posted).toEqual([])
    expect(result.current.controller.busy).toBe(true)
    await act(async () => undefined)
    expect(posted).toEqual([{ kind: 'setMic', value: true }])
    act(() => page.setMicState('starting'))
    act(() => page.setMicState('talking'))
    expect(steps).toEqual(['prepare'])
    act(() => page.setMicState('idle'))
    expect(steps).toEqual(['prepare', 'done'])
  })

  it('gives it back when the talk comes to nothing', async () => {
    const { page, result } = await withPage()
    press(result)
    await act(async () => undefined)
    act(() => page.setMicState('error', 'talk-no-microphone'))
    expect(steps).toEqual(['prepare', 'done'])
    expect(result.current.controller).toMatchObject({ busy: false, error: 'talk-no-microphone' })
  })

  it('does not wait for ever for a page that says nothing', async () => {
    const { result } = await withPage()
    press(result)
    await act(() => vi.advanceTimersByTimeAsync(PAGE_ANSWER_MAX_MS))
    expect(steps).toEqual(['prepare', 'done'])
    expect(posted.at(-1)).toEqual({ kind: 'setMic', value: false })
    expect(result.current.controller).toMatchObject({ busy: false, error: 'talk-failed' })
  })

  it('a screen that goes away ends the talk it began, also before the page heard of it', async () => {
    const { result, unmount } = await withPage()
    press(result)
    unmount()
    await act(async () => undefined)
    expect(posted).toEqual([{ kind: 'setMic', value: false }])
    expect(steps).toEqual(['prepare', 'done'])
  })
})
