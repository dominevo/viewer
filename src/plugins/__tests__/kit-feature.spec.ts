/**
 * @vitest-environment jsdom
 *
 * `useKitFeature` never turns "the hub has not said" into "no": pending and unavailable are their own states (D315).
 */
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { featureStateOf } from '../kit-feature-model.js'
import { useKitFeature } from '../kit-feature.js'

const ctl = vi.hoisted(() => ({
  me: { data: undefined, isError: false, fetchStatus: 'fetching' } as {
    data: { isAdmin: boolean; scope: { role: string; features: string[] } | null } | undefined
    isError: boolean
    fetchStatus: string
  },
}))
vi.mock('../../data/use-me.js', () => ({ useMe: () => ctl.me }))

afterEach(() => {
  cleanup()
  ctl.me = { data: undefined, isError: false, fetchStatus: 'fetching' }
})

describe('featureStateOf', () => {
  const none = { hasData: false, isError: false, paused: false, granted: [] }
  it('is pending until the hub answered, unavailable when the read failed or waits for the network', () => {
    expect(featureStateOf(none, 'calendars.edit')).toBe('pending')
    expect(featureStateOf({ ...none, isError: true }, 'calendars.edit')).toBe('unavailable')
    expect(featureStateOf({ ...none, paused: true }, 'calendars.edit')).toBe('unavailable')
  })
  it('is granted or denied only from an answer, and an answer wins over a later error', () => {
    expect(featureStateOf({ hasData: true, isError: false, paused: false, granted: ['calendars.edit'] }, 'calendars.edit')).toBe('granted')
    expect(featureStateOf({ hasData: true, isError: true, paused: true, granted: [] }, 'calendars.edit')).toBe('denied')
  })
})

describe('useKitFeature', () => {
  it('walks pending -> unavailable -> granted/denied with the session', () => {
    const view = renderHook(() => useKitFeature('calendars.edit'))
    expect(view.result.current).toBe('pending')
    ctl.me = { data: undefined, isError: true, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('unavailable')
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.edit'] } }, isError: false, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('granted')
    ctl.me = { data: { isAdmin: false, scope: { role: 'viewer', features: ['calendars.view'] } }, isError: false, fetchStatus: 'idle' }
    view.rerender()
    expect(view.result.current).toBe('denied')
  })

  it('an admin holds every feature the build knows, and an id it does not know is denied', () => {
    ctl.me = { data: { isAdmin: true, scope: null }, isError: false, fetchStatus: 'idle' }
    expect(renderHook(() => useKitFeature('calendars.edit')).result.current).toBe('granted')
    expect(renderHook(() => useKitFeature('no.such.feature')).result.current).toBe('denied')
  })
})
