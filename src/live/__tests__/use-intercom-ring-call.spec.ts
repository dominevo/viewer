/**
 * @vitest-environment jsdom
 *
 * The talk hook inside an answered ring call (planning#972): the answer opens no microphone, the first press opens
 * the session, later presses only flip the track, and the call's audio session is restored only when the call ends.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  captureMicStream: vi.fn(),
  configureForPlayback: vi.fn(async () => undefined),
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
  const value = { controller: { getSystem: () => system } }
  return { useConnection: () => value }
})

import { useIntercom } from '../use-intercom.js'

const track = { enabled: true, stop: vi.fn() }

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  track.enabled = true
  h.captureMicStream.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('useIntercom in a ring call', () => {
  it('opens no microphone at mount (the answer)', () => {
    const { result } = renderHook(() => useIntercom(7, true))
    expect(result.current.talking).toBe(false)
    expect(h.captureMicStream).not.toHaveBeenCalled()
    expect(h.configureForIntercom).not.toHaveBeenCalled()
  })

  it('first press starts, later presses only flip the track and never touch the audio session', async () => {
    const { result, unmount } = renderHook(() => useIntercom(7, true))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))

    act(() => result.current.toggle())
    expect(result.current.talking).toBe(false)
    expect(track.enabled).toBe(false)
    act(() => result.current.toggle())
    expect(result.current.talking).toBe(true)
    expect(track.enabled).toBe(true)

    expect(h.pcClose).not.toHaveBeenCalled()
    expect(h.stopSession).not.toHaveBeenCalled()
    expect(h.configureForPlayback).not.toHaveBeenCalled()

    unmount()
    await waitFor(() => expect(h.configureForPlayback).toHaveBeenCalledTimes(1))
  })
})

describe('useIntercom outside a ring call', () => {
  it('a second press still closes the session and restores playback', async () => {
    const { result } = renderHook(() => useIntercom(7))
    act(() => result.current.toggle())
    await waitFor(() => expect(result.current.talking).toBe(true))
    act(() => result.current.toggle())
    await waitFor(() => expect(h.configureForPlayback).toHaveBeenCalled())
    expect(h.pcClose).toHaveBeenCalled()
  })
})
