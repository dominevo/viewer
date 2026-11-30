/**
 * @vitest-environment jsdom
 *
 * The toolbar's long-press drag, as a gesture: what a tap does, what a held
 * press does, and where a drop lands. The geometry is pinned in
 * `grid-toolbar-placement.spec`; this is only the state machine around it.
 * PanResponder is replaced by a capture of its config so the move / release
 * callbacks can be driven with a gesture state directly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Responder = Record<string, (...args: never[]) => unknown>
const captured: { config: Responder | null } = { config: null }

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    PanResponder: {
      create: (config: Responder) => {
        captured.config = config
        return { panHandlers: {} }
      },
    },
  }
})

import { useToolbarDrag, type ToolbarDragInput } from '../use-toolbar-drag.js'

const CONTAINER = { width: 800, height: 400 } as const
// A rail on the left, vertically centred: 48 wide, 200 tall.
const RECT = { x: 16, y: 100, width: 48, height: 200 } as const

function mount(over: Partial<ToolbarDragInput> = {}) {
  const onArm = vi.fn()
  const onDrop = vi.fn()
  const hook = renderHook(() =>
    useToolbarDrag({
      enabled: true,
      edge: 'left',
      rect: RECT,
      container: CONTAINER,
      length: 200,
      onArm,
      onDrop,
      ...over,
    }),
  )
  return { hook, onArm, onDrop }
}

function call(name: string, ...args: unknown[]): unknown {
  const fn = captured.config?.[name] as ((...a: unknown[]) => unknown) | undefined
  if (fn === undefined) throw new Error(`no responder callback ${name}`)
  return fn(...args)
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a short tap', () => {
  it('reaches the button', () => {
    const { hook } = mount()
    const press = vi.fn()
    hook.result.current.guardPress(press)()
    expect(press).toHaveBeenCalledTimes(1)
  })
})

describe('a long press that never moves', () => {
  it('arms the bar, presses nothing, and gives the buttons back afterwards', () => {
    const { hook, onArm, onDrop } = mount()
    const press = vi.fn()
    act(() => hook.result.current.longPress())
    expect(onArm).toHaveBeenCalledTimes(1)
    expect(hook.result.current.armed).toBe(true)

    // The release: pressOut, then the click the button would turn into a press.
    act(() => hook.result.current.pressEnd())
    hook.result.current.guardPress(press)()
    expect(press).not.toHaveBeenCalled()
    expect(onDrop).not.toHaveBeenCalled()
    expect(hook.result.current.armed).toBe(false)

    act(() => {
      vi.advanceTimersByTime(200)
    })
    hook.result.current.guardPress(press)()
    expect(press).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the drag is not enabled', () => {
    const { hook, onArm } = mount({ enabled: false })
    act(() => hook.result.current.longPress())
    expect(onArm).not.toHaveBeenCalled()
    expect(hook.result.current.armed).toBe(false)
  })
})

describe('a drag', () => {
  it('captures the move only once armed', () => {
    mount()
    expect(call('onMoveShouldSetPanResponderCapture')).toBe(false)
  })

  it('drops on the nearest anchor and reports it', () => {
    const { hook, onDrop } = mount()
    act(() => hook.result.current.longPress())
    expect(call('onMoveShouldSetPanResponderCapture')).toBe(true)
    act(() => {
      call('onPanResponderGrant')
    })
    // Carry the rail's centre (40, 200) to the right half: lands on the right side.
    act(() => {
      call('onPanResponderMove', {}, { dx: 700, dy: 0 })
    })
    expect(hook.result.current.target?.position).toBe('right')
    act(() => {
      call('onPanResponderRelease', {}, { dx: 700, dy: 0 })
    })
    expect(onDrop).toHaveBeenCalledTimes(1)
    expect(onDrop.mock.calls[0]?.[0]).toMatchObject({ position: 'right', offset: 0.5 })
    expect(hook.result.current.armed).toBe(false)
  })
})

describe('the bar', () => {
  it('closes an open panel the moment it is lifted', () => {
    const src = readFileSync(join(__dirname, '..', 'FloatingControlBar.tsx'), 'utf8')
    const arm = src.slice(src.indexOf('onArm: () => {'), src.indexOf('onDrop:'))
    expect(arm).toContain('onPanelKey(null)')
  })
})
