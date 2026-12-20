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

let leaveWith: (go: () => void) => void = () => {}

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
  leaveWith = useLeaveGuard(true, ask)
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

  it('leaves through its own exit (after a save) without being held, and without asking', async () => {
    const ask = vi.fn().mockResolvedValue(true)
    render(React.createElement(Probe, { ask }))
    act(() => leaveWith(() => nav.dispatch('back')))
    await waitFor(() => expect(nav.left).toBe(1))
    expect(ask).not.toHaveBeenCalled()
    expect(nav.prevented).toBe(0)
  })

  it('arms again after leaving, for a screen that stays mounted', async () => {
    const ask = vi.fn().mockResolvedValue(true)
    render(React.createElement(Probe, { ask }))
    act(() => nav.dispatch('back'))
    await waitFor(() => expect(nav.left).toBe(1))
    await waitFor(() => expect(nav.armed).toBe(true))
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
