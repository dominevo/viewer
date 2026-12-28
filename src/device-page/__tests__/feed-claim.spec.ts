/**
 * @vitest-environment jsdom
 *
 * One feed at a time, claimed at the tap: a press that still holds the page of a moment ago, before the button is drawn as
 * resting, neither asks nor dispenses again. What is known of a feed outlives the page that asked for it.
 */
import type { HeroAction } from '@dominevo/types'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CommandOutcome } from '../../data/use-accessory-controls.js'
import { FEED_ID } from '../command-safety.js'
import { forgetPersonMemory } from '../../app/person-data.js'
import { useServerScopeStore } from '../../store/server-scope.js'
import { modelOf, tx } from '../fixtures/device-models.js'
import { FEED_REST_MS, forgetFeeds } from '../feed-memory.js'
import { usePageCommands } from '../use-page-commands.js'

const confirm = vi.fn(async () => true)
const sendCall = vi.fn(async (): Promise<CommandOutcome> => 'done')
const refresh = vi.fn(async () => undefined)
const notice = vi.fn()
vi.mock('../../components/ui/confirm.js', () => ({ useConfirm: () => confirm, useNotice: () => notice }))
vi.mock('../../hero/use-hero.js', () => ({ useHeroCaller: () => ({ sendCall, refresh, error: null }) }))
vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string): string => key, i18n: { language: 'en' } }) }))

const model = modelOf(1, 'pet-feeder', 'Sample', ['bone', 'muted'], 'idle', tx('Ready'), {})
const feed: HeroAction = { id: FEED_ID, label: tx('Feed'), icon: 'bone', call: { cap: 'pet-feeder', method: 'feed', args: { grams: 20 } }, emphasis: 'primary', confirm: null }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
  forgetFeeds()
  useServerScopeStore.setState({ serverId: null })
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('a press from before the page was drawn again is dropped, until the rest is over', async () => {
  const { result } = renderHook(() => usePageCommands({ model, name: 'Sample', active: true }))
  const stale = result.current.run
  await act(async () => {
    await Promise.all([stale(FEED_ID, feed), stale(FEED_ID, feed)])
    await stale(FEED_ID, feed)
  })
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(sendCall).toHaveBeenCalledTimes(1)
  expect(result.current.resting).toBe(true)
  const read = refresh.mock.calls.length
  await act(async () => void (await vi.advanceTimersByTimeAsync(FEED_REST_MS)))
  // What the feeder says once it had the time to say it.
  expect(refresh.mock.calls.length).toBe(read + 1)
  await act(async () => void (await stale(FEED_ID, feed)))
  expect(sendCall).toHaveBeenCalledTimes(2)
})

const page = (part: Partial<Parameters<typeof usePageCommands>[0]> = {}) => renderHook((more: { readonly dispensing?: boolean }) => usePageCommands({ model, name: 'Sample', active: true, ...part, ...more }), { initialProps: {} })
const fed = async (outcome: CommandOutcome, shown = page()): Promise<ReturnType<typeof page>> => {
  sendCall.mockResolvedValueOnce(outcome)
  await act(async () => void (await shown.result.current.run(FEED_ID, feed)))
  return shown
}

describe('a page that is closed and opened again', () => {
  it('still rests, and still says that nobody knows whether the food came out', async () => {
    ;(await fed('unanswered')).unmount()
    const again = page()
    expect([again.result.current.resting, again.result.current.feedUnknown]).toEqual([true, true])
    await act(async () => void (await again.result.current.run(FEED_ID, feed)))
    expect(sendCall).toHaveBeenCalledTimes(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(FEED_REST_MS)))
    expect([again.result.current.resting, again.result.current.feedUnknown]).toEqual([false, true])
  })

  it('waits for a feed that is still on its way, and learns how it ended', async () => {
    let end: (outcome: CommandOutcome) => void = () => undefined
    sendCall.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)))
    const first = page()
    await act(async () => void first.result.current.run(FEED_ID, feed))
    first.unmount()
    const again = page()
    expect(again.result.current.resting).toBe(true)
    await act(async () => void (await again.result.current.run(FEED_ID, feed)))
    expect(sendCall).toHaveBeenCalledTimes(1)
    await act(async () => end('unanswered'))
    expect(again.result.current.feedUnknown).toBe(true)
  })

  it('says nothing of another device or of another hub', async () => {
    useServerScopeStore.setState({ serverId: 'hub-a' })
    await fed('unanswered')
    expect(page({ model: { ...model, deviceId: 2 } }).result.current.resting).toBe(false)
    act(() => useServerScopeStore.setState({ serverId: 'hub-b' }))
    expect(page().result.current.feedUnknown).toBe(false)
  })

  it('has forgotten everything for the next person, also a feed that ends after the change', async () => {
    let end: (outcome: CommandOutcome) => void = () => undefined
    sendCall.mockImplementationOnce(() => new Promise((resolve) => (end = resolve)))
    const { result } = page()
    await act(async () => void result.current.run(FEED_ID, feed))
    act(() => forgetPersonMemory())
    await act(async () => end('unanswered'))
    expect([page().result.current.resting, page().result.current.feedUnknown]).toEqual([false, false])
  })
})

describe('a feed that nobody knows the end of', () => {
  it('is known once the feeder says that it dispenses, before the end of the command or after it', async () => {
    const after = await fed('unanswered')
    expect(after.result.current.feedUnknown).toBe(true)
    after.rerender({ dispensing: true })
    expect(after.result.current.feedUnknown).toBe(false)
    after.unmount()
    forgetFeeds()
    const before = page()
    before.rerender({ dispensing: true })
    expect((await fed('unanswered', before)).result.current.feedUnknown).toBe(false)
  })

  it('is not forgotten by a question that is answered with no', async () => {
    const { result } = await fed('failed')
    await act(async () => void (await vi.advanceTimersByTimeAsync(FEED_REST_MS)))
    confirm.mockResolvedValueOnce(false)
    await act(async () => void (await result.current.run(FEED_ID, feed)))
    expect([result.current.feedUnknown, result.current.resting]).toEqual([true, false])
  })
})
