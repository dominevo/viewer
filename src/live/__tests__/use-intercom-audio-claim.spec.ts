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
  peers: 0,
  startSession: vi.fn(async () => ({ sessionId: 's1', sdpOffer: 'offer' })),
  stopSession: vi.fn(async () => undefined),
}))

vi.mock('react-native-webrtc', () => ({
  RTCSessionDescription: class {
    constructor(readonly init: unknown) {}
  },
  RTCPeerConnection: class {
    constructor() {
      h.peers += 1
    }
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
        startSession: { mutate: h.startSession },
        handleAnswer: { mutate: async () => undefined },
        stopSession: { mutate: h.stopSession },
      },
    },
  }
  const value = { controller: { getSystem: () => (h.noSystem ? null : system) } }
  return { useConnection: () => value }
})

import { audioOwners } from '../../audio/audio-owners.js'
import { type LiveProtocol, useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { useIntercom } from '../use-intercom.js'


beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  h.noSystem = false
  h.peers = 0
  h.busyAtConfigure.length = 0
  h.configureForIntercom.mockImplementation(async () => {
    h.busyAtConfigure.push(audioOwners.isBusy())
  })
  choose('webrtc')
  h.captureMicStream.mockResolvedValue({ getTracks: () => [{ enabled: true, stop: vi.fn() }], getAudioTracks: () => [] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const choose = (liveProtocol: LiveProtocol): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))

describe('talk-back with the Dominevo protocol chosen and no page to talk through', () => {
  it('opens no WebRTC, and says that talking is not possible now', async () => {
    choose('hub')
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await act(async () => undefined)
    expect(result.current).toMatchObject({ talking: false, busy: false, error: 'talk-live' })
    expect([h.startSession.mock.calls.length, h.peers, h.captureMicStream.mock.calls.length]).toEqual([0, 0, 0])
    expect(audioOwners.held()).toEqual([])
  })

  it('closes a talk that is open when the protocol is chosen', async () => {
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))
    await act(async () => choose('hub'))
    expect(h.pcClose).toHaveBeenCalledTimes(1)
    expect(h.stopSession).toHaveBeenCalledTimes(1)
    expect(result.current).toMatchObject({ talking: false, busy: false })
    expect(audioOwners.held()).toEqual([])
  })

  it('opens none for a press that was still on its way', async () => {
    let answer = (): void => undefined
    h.startSession.mockImplementationOnce(
      () => new Promise((done) => (answer = () => done({ sessionId: 's1', sdpOffer: 'offer' }))),
    )
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(h.startSession).toHaveBeenCalled())
    await act(async () => choose('hub'))
    await act(async () => answer())
    await waitFor(() => expect(result.current.busy).toBe(false))
    expect(h.peers).toBe(0)
    expect(h.stopSession).toHaveBeenCalled()
    expect(result.current.talking).toBe(false)
  })

  it('leaves an answered call as it is', async () => {
    choose('hub')
    const { result } = renderHook(() => useIntercom(7, true))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))
    expect(h.peers).toBe(1)
  })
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
