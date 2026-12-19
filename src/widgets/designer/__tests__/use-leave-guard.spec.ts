/**
 * @vitest-environment jsdom
 *
 * The unsaved-changes guard must LEAVE on a confirmed discard. The fake navigator below behaves like react-navigation:
 * a dispatched removal is prevented (and the callback run) for as long as the guard is armed. A guard that replays the
 * action while still armed loops; this spec counts the callbacks.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'

import { useLeaveGuard } from '../use-leave-guard.js'

const nav = vi.hoisted(() => ({
  armed: false,
  callback: null as null | ((o: { data: { action: string } }) => void),
  left: 0,
  prevented: 0,
  dispatch(action: string): void {
    if (nav.armed && nav.callback) {
      nav.prevented += 1
      if (nav.prevented > 20) throw new Error('prevented-routes loop')
      nav.callback({ data: { action } })
      return
    }
    nav.left += 1
  },
}))
vi.mock('expo-router', () => ({ useNavigation: () => nav }))
vi.mock('expo-router/react-navigation', () => ({
  usePreventRemove: (armed: boolean, cb: (o: { data: { action: string } }) => void) => {
    nav.armed = armed
    nav.callback = cb
  },
}))

function Probe({ ask }: { ask: () => Promise<boolean> }): null {
  useLeaveGuard(true, ask)
  return null
}

afterEach(() => {
  cleanup()
  nav.left = 0
  nav.prevented = 0
})

describe('useLeaveGuard', () => {
  it('leaves exactly once when the operator discards', async () => {
    const ask = vi.fn().mockResolvedValue(true)
    render(React.createElement(Probe, { ask }))
    act(() => nav.dispatch('back'))
    await waitFor(() => expect(nav.left).toBe(1))
    expect(ask).toHaveBeenCalledTimes(1)
    expect(nav.prevented).toBe(1)
  })

  it('stays when the operator keeps editing', async () => {
    const ask = vi.fn().mockResolvedValue(false)
    render(React.createElement(Probe, { ask }))
    act(() => nav.dispatch('back'))
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(nav.left).toBe(0)
  })
})
