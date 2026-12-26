/**
 * @vitest-environment jsdom
 *
 * The question the designer asks the hub about today's extremes: one value with `today`, and nothing offered on a guess.
 */
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { LevelsFixtureHub } from '../../../device-levels/level-client.js'
import { useTodayExtremes } from '../use-today-extremes.js'
import type { DraftBinding } from '../widget-draft.js'

vi.stubGlobal('__DEV__', true)

const MAIN: DraftBinding = { key: 'main', deviceId: 7, cap: 'weather-station', path: 'temperature' }

function ask(binding: DraftBinding | undefined, answer: () => Promise<unknown>) {
  const query = vi.fn((_input: unknown) => answer())
  const client = { deviceTiles: { readValues: { query } } }
  const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element =>
    React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(LevelsFixtureHub.Provider, { value: client }, children))
  return { query, hook: renderHook(() => useTodayExtremes(binding), { wrapper }) }
}

describe('useTodayExtremes', () => {
  it('asks for the value with its day, and gives what the hub answers', async () => {
    const { query, hook } = ask(MAIN, async () => ({ items: [{ value: 12, today: { min: 5, max: 20 } }] }))
    await waitFor(() => expect(hook.result.current).toEqual({ kind: 'known', extremes: { min: 5, max: 20 } }))
    expect(query.mock.calls[0]?.[0]).toEqual({ items: [{ deviceId: 7, cap: 'weather-station', path: 'temperature', today: true }] })
  })

  it('is unknown for an old hub and for a failed read', async () => {
    for (const answer of [async () => ({ items: [{ value: 12 }] }), () => Promise.reject(new Error('down'))]) {
      const { query, hook } = ask(MAIN, answer)
      await waitFor(() => expect(query).toHaveBeenCalled())
      await new Promise((done) => setTimeout(done, 20))
      expect(hook.result.current).toEqual({ kind: 'unknown' })
    }
  })

  it('asks nothing without a value', () => {
    expect(ask(undefined, async () => ({ items: [] })).query).not.toHaveBeenCalled()
  })
})
