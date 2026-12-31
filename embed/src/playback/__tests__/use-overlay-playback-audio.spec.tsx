/**
 * planning#1767: the hook's own wiring of the held audio range: it asks for it
 * at the playhead, drops it at the live edge, and hands its level to the frame.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { System } from '@dominevo/sdk'
import { useOverlayPlayback, type OverlayPlayback } from '../use-overlay-playback'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const T = Date.now() - 24 * 60 * 60_000
let unmount = (): void => undefined
afterEach(() => unmount())

/** A hub that has the audio history and no other cap. */
function hub() {
  const reads: number[] = []
  const trpcClient = {
    deviceHistory: {
      query: {
        query: async (input: { readonly deviceId: number }) => {
          reads.push(input.deviceId)
          return { resolution: 'raw', series: [{ points: [{ t: T, last: -40 - input.deviceId }] }] }
        },
      },
    },
  }
  const system: System = Object.create(System.prototype, { trpcClient: { value: trpcClient } })
  return { system, reads }
}

function mount(system: System) {
  let playback: OverlayPlayback | null = null
  function Probe({ deviceId }: { readonly deviceId: number }) {
    playback = useOverlayPlayback(system, deviceId)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(Probe, { deviceId: 1 })))
  unmount = () => act(() => root.unmount())
  const get = (): OverlayPlayback => {
    if (playback === null) throw new Error('not mounted')
    return playback
  }
  const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))
  return {
    level: () => get().frame?.audioDbfs,
    async pausedAt(ms: number) {
      act(() => {
        get().feed.state('paused')
        get().feed.presented(ms)
      })
      await settle()
    },
    async live() {
      act(() => get().feed.state('live'))
      await settle()
    },
  }
}

describe('useOverlayPlayback: the audio level', () => {
  it('asks for the range at the playhead and puts its level in the frame', async () => {
    const h = hub()
    const page = mount(h.system)
    await page.pausedAt(T)
    expect(h.reads).toEqual([1])
    expect(page.level()).toBe(-41)
  })

  it('drops the range at the live edge, so coming back reads again', async () => {
    const h = hub()
    const page = mount(h.system)
    await page.pausedAt(T)
    await page.live()
    expect(page.level()).toBeUndefined()
    await page.pausedAt(T)
    expect(h.reads).toEqual([1, 1])
    expect(page.level()).toBe(-41)
  })
})
