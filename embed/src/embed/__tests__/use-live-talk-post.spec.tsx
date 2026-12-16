import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const postLiveTalk = vi.hoisted(() => vi.fn(() => true))
vi.mock('../host-bridge', () => ({ postLiveTalk }))

import type { MicState } from '../use-exclusive-intercom'
import { useLiveTalkPost } from '../use-live-talk-post'

afterEach(() => {
  cleanup()
  postLiveTalk.mockClear()
})

type Props = { id: number | null; state: MicState }

describe('useLiveTalkPost', () => {
  it('posts talking true when the microphone starts and false when it ends', () => {
    const { rerender } = renderHook(({ id, state }: Props) => useLiveTalkPost(id, state), {
      initialProps: { id: null, state: 'idle' } as Props,
    })
    expect(postLiveTalk).not.toHaveBeenCalled()
    rerender({ id: 7, state: 'starting' })
    expect(postLiveTalk).toHaveBeenLastCalledWith(7, true)
    rerender({ id: 7, state: 'talking' })
    expect(postLiveTalk).toHaveBeenCalledTimes(1)
    rerender({ id: 7, state: 'idle' })
    expect(postLiveTalk).toHaveBeenLastCalledWith(7, false)
    expect(postLiveTalk).toHaveBeenCalledTimes(2)
  })

  it('an error ends the talk like an idle does', () => {
    const { rerender } = renderHook(({ id, state }: Props) => useLiveTalkPost(id, state), {
      initialProps: { id: 7, state: 'talking' } as Props,
    })
    rerender({ id: 7, state: 'error' })
    expect(postLiveTalk).toHaveBeenLastCalledWith(7, false)
  })

  it('moving the microphone to another camera ends the first talk and starts the second', () => {
    const { rerender } = renderHook(({ id, state }: Props) => useLiveTalkPost(id, state), {
      initialProps: { id: 7, state: 'talking' } as Props,
    })
    rerender({ id: 9, state: 'talking' })
    expect(postLiveTalk.mock.calls).toEqual([
      [7, true],
      [7, false],
      [9, true],
    ])
  })

  it('posts talking false when the page unmounts mid-talk, and nothing when it was not talking', () => {
    const talking = renderHook(() => useLiveTalkPost(7, 'talking'))
    postLiveTalk.mockClear()
    talking.unmount()
    expect(postLiveTalk.mock.calls).toEqual([[7, false]])

    postLiveTalk.mockClear()
    renderHook(() => useLiveTalkPost(null, 'idle')).unmount()
    expect(postLiveTalk).not.toHaveBeenCalled()
  })
})
