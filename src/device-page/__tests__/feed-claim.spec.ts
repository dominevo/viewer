/**
 * @vitest-environment jsdom
 *
 * One feed at a time, claimed at the tap: a press that still holds the page of a moment ago, before the button is drawn as
 * resting, neither asks nor dispenses again.
 */
import type { HeroAction } from '@dominevo/types'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { CommandOutcome } from '../../data/use-accessory-controls.js'
import { FEED_ID } from '../command-safety.js'
import { modelOf, tx } from '../fixtures/device-models.js'
import { FEED_REST_MS, usePageCommands } from '../use-page-commands.js'

const confirm = vi.fn(async () => true)
const sendCall = vi.fn(async (): Promise<CommandOutcome> => 'done')
const refresh = vi.fn(async () => undefined)
vi.mock('../../components/ui/confirm.js', () => ({ useConfirm: () => confirm }))
vi.mock('../../hero/use-hero.js', () => ({ useHeroCaller: () => ({ sendCall, refresh, error: null }) }))
vi.mock('react-i18next', async (original) => ({ ...(await original<object>()), useTranslation: () => ({ t: (key: string): string => key, i18n: { language: 'en' } }) }))

const model = modelOf(1, 'pet-feeder', 'Sample', ['bone', 'muted'], 'idle', tx('Ready'), {})
const feed: HeroAction = { id: FEED_ID, label: tx('Feed'), icon: 'bone', call: { cap: 'pet-feeder', method: 'feed', args: { grams: 20 } }, emphasis: 'primary', confirm: null }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  cleanup()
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
