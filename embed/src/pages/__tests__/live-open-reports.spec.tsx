/**
 * The player page tells its host how far a live open got (planning#1652) — mounted, through the callbacks the real
 * player calls. What each report says is `live-open-reporter.spec.ts`; this pins that the page is wired to it, per
 * camera.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// ── The player: captured, never run ─────────────────────────────────────────
interface CapturedPlayerProps {
  readonly onPeerConnection?: (pc: object) => void
  readonly onVideoElement?: (el: object | null) => void
}
const player: { props: CapturedPlayerProps | null } = { props: null }

vi.mock('@dominevo/ui-library', () => ({
  SystemProvider: ({ children }: { children: ReactNode }) => children,
  trpc: { Provider: ({ children }: { children: ReactNode }) => children },
  // The overlay stack's virtual-OSD hook subscribes to the live event stream.
  useLiveEvent: () => undefined,
  CameraStreamPlayer: (props: CapturedPlayerProps) => {
    player.props = props
    return null
  },
  useDeviceWebrtc: () => ({
    handleOffer: vi.fn(),
    getIceServers: vi.fn(),
    addIceCandidate: vi.fn(),
    getIceCandidates: vi.fn(),
    closeSession: vi.fn(),
    getSessionState: vi.fn(),
    getSessionDebug: vi.fn(),
    applyDownlinkProbe: vi.fn(),
  }),
}))

vi.mock('@dominevo/sdk', () => ({
  createSystem: () => ({
    serverUrl: 'http://hub.test',
    trpcClient: {},
    close: () => {},
    setToken: () => {},
    reconnect: () => {},
  }),
}))

const hostMessages: Array<Record<string, unknown>> = []
vi.mock('../../embed/host-bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../embed/host-bridge')>()
  return {
    ...actual,
    emitHost: (msg: Record<string, unknown>) => {
      hostMessages.push(msg)
    },
    setLogDeviceTag: () => {},
    onHostCommand: () => () => {},
    useEmbedConfig: () => ({
      ok: true,
      config: {
        serverUrl: 'http://hub.test',
        token: 'token',
        deviceId: DEVICE,
        target: { kind: 'adaptive' },
        muted: true,
        stats: false,
      },
    }),
  }
})

vi.mock('../../embed/PaletteBridge', () => ({ PaletteBridge: () => null }))
vi.mock('../../embed/use-tile-highlight', () => ({
  useTileHighlight: () => null,
  highlightFallback: () => null,
}))
vi.mock('../../embed/use-exclusive-intercom', () => ({
  useExclusiveIntercom: () => ({ setActiveMic: () => {} }),
}))
vi.mock('../../embed/use-stall-watchdog', () => ({
  useStallWatchdog: () => ({ stalled: false }),
}))

import { EmbedPlayerPage } from '../EmbedPlayerPage'

const DEVICE = 7

const opened = (): Array<Record<string, unknown>> => hostMessages.filter((m) => m.type === 'liveOpen')
const steps = (): unknown[] => opened().map((m) => [m.deviceId, m.step])

function peer(): object {
  return {
    iceConnectionState: 'connected',
    connectionState: 'connected',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    getStats: () => Promise.resolve(new Map()),
    getReceivers: () => [],
    getTransceivers: () => [],
  }
}

function video(): { el: HTMLVideoElement; present: () => void } {
  const el = document.createElement('video')
  const waiting: Array<() => void> = []
  Object.defineProperties(el, {
    videoWidth: { value: 640 },
    videoHeight: { value: 360 },
    requestVideoFrameCallback: { value: (cb: () => void) => waiting.push(cb) },
    cancelVideoFrameCallback: { value: () => undefined },
  })
  return { el, present: () => waiting.splice(0).forEach((cb) => cb()) }
}

const settle = (): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(0)))

beforeEach(() => {
  vi.useFakeTimers()
  hostMessages.length = 0
  player.props = null
  render(createElement(EmbedPlayerPage))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function openOnce(): Promise<void> {
  const v = video()
  act(() => player.props?.onVideoElement?.(v.el))
  act(() => player.props?.onPeerConnection?.(peer()))
  await settle()
  expect(opened().some((m) => m.step === 'drawn')).toBe(false)
  act(() => v.present())
}

it('says it is ready, then the connection, its path and the drawn frame', async () => {
  expect(steps()).toEqual([[DEVICE, 'ready']])
  await openOnce()
  expect(steps()).toEqual([
    [DEVICE, 'ready'],
    [DEVICE, 'connected'],
    [DEVICE, 'path'],
    [DEVICE, 'drawn'],
  ])
  // The broker has not said what it serves: unknown, not the page's working default.
  expect(opened().at(-1)).toMatchObject({ signal: 'frame', served: null })
})

it('starts over for the camera the page is swapped to', async () => {
  await openOnce()
  hostMessages.length = 0
  act(() => window.__dominevoEmbedPage?.setDevice({ deviceId: 8 }))
  expect(steps()).toEqual([[8, 'ready']])
  await openOnce()
  expect(steps().at(-1)).toEqual([8, 'drawn'])
})
