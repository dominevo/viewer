/**
 * @vitest-environment jsdom
 *
 * planning#1466 — talk-back holds the app's audio claim BEFORE it reconfigures the audio session (the effect-based
 * claim only lands after the commit), and gives it back on every way a start can end.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  captureMicStream: vi.fn(),
  configureForPlayback: vi.fn(async () => undefined),
  busyAtConfigure: [] as boolean[],
  noSystem: false,
  configureForIntercom: vi.fn(async () => undefined),
  pcClose: vi.fn(),
  stopSession: vi.fn(async () => undefined),
}))

vi.mock('react-native-webrtc', () => ({
  RTCSessionDescription: class {
    constructor(readonly init: unknown) {}
  },
  RTCPeerConnection: class {
    iceGatheringState = 'complete'
    localDescription = { sdp: 'answer' }
    setRemoteDescription = vi.fn(async () => undefined)
    addTrack = vi.fn()
    createAnswer = vi.fn(async () => ({ type: 'answer', sdp: 'answer' }))
    setLocalDescription = vi.fn(async () => undefined)
    addEventListener = vi.fn()
    removeEventListener = vi.fn()
    close = h.pcClose
  },
}))
vi.mock('../../audio/audio-session.js', () => ({
  configureForIntercom: h.configureForIntercom,
  configureForPlayback: h.configureForPlayback,
  hasAudioSessionControl: () => true,
}))
vi.mock('../mic-capture.js', () => ({ captureMicStream: h.captureMicStream }))
vi.mock('../../connection/ConnectionProvider.js', () => {
  // One controller for every render, like the real provider: a new one per render would re-run the unmount cleanup.
  const system = {
    trpcClient: {
      turnProvider: { getTurnServers: { query: async () => [] } },
      intercom: {
        startSession: { mutate: async () => ({ sessionId: 's1', sdpOffer: 'offer' }) },
        handleAnswer: { mutate: async () => undefined },
        stopSession: { mutate: h.stopSession },
      },
    },
  }
  const value = { controller: { getSystem: () => (h.noSystem ? null : system) } }
  return { useConnection: () => value }
})

import { audioOwners } from '../../audio/audio-owners.js'
import { useIntercom } from '../use-intercom.js'


beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.noSystem = false
  h.busyAtConfigure.length = 0
  h.configureForIntercom.mockImplementation(async () => {
    h.busyAtConfigure.push(audioOwners.isBusy())
  })
  h.captureMicStream.mockResolvedValue({ getTracks: () => [{ enabled: true, stop: vi.fn() }], getAudioTracks: () => [] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('talk-back audio claim', () => {
  it('is held when the session is reconfigured, and kept while the session is open', async () => {
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    expect(h.busyAtConfigure).toEqual([true])
    await waitFor(() => expect(result.current.talking).toBe(true))
    expect(audioOwners.held()).toEqual(['intercom'])
  })

  it('is released after a start that fails', async () => {
    h.captureMicStream.mockRejectedValue(new Error('mic refused'))
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.error).toBe('mic refused'))
    await waitFor(() => expect(audioOwners.held()).toEqual([]))
  })

  it('is released after a start refused before anything opened', async () => {
    h.noSystem = true
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.error).toBe('no-connection'))
    await waitFor(() => expect(audioOwners.held()).toEqual([]))
  })

  it('is released by a start that fails before the commit that would have claimed', async () => {
    h.noSystem = true
    const { result } = renderHook(() => useIntercom(7))
    // Outside act the state update is scheduled, not committed: the early claim is all there is when the start fails.
    result.current.toggle()
    expect(audioOwners.held()).toEqual(['intercom'])
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(audioOwners.held()).toEqual([])
  })

  it('is released when the screen goes away during the start', async () => {
    h.captureMicStream.mockReturnValue(new Promise(() => undefined))
    const { result, unmount } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(h.captureMicStream).toHaveBeenCalled())
    expect(audioOwners.held()).toEqual(['intercom'])
    unmount()
    expect(audioOwners.held()).toEqual([])
  })

  it('is released when the session is closed with a second press', async () => {
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))
    act(() => result.current.toggle())
    await waitFor(() => expect(audioOwners.held()).toEqual([]))
  })

  it('never leaves the registry empty between the early claim and the effect claim', async () => {
    const seen: number[] = []
    const off = audioOwners.subscribe(() => seen.push(audioOwners.held().length))
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))
    off()
    expect(seen.includes(0)).toBe(false)
  })
})
