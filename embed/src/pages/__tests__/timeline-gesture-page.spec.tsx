/**
 * planning#1368 — the player page's wiring of `timeline-gesture-watch`, mounted: the name the host gives, the commands
 * it runs on the real session, what the hub answers on the channel and the frames of the page's own video. What each
 * step means is `timeline-gesture-watch.spec.ts`.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// ── The player: captured, never run ─────────────────────────────────────────
interface CapturedPlayerProps {
  readonly onControlChannel?: (channel: FakeChannel) => void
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

const hostMessages: Record<string, unknown>[] = []
type HostCommand = Record<string, unknown>
/** The browser host's channel: everything the page subscribed to it with. */
const subscribers = new Set<(command: HostCommand) => void>()
const command = { run: (sent: HostCommand): void => subscribers.forEach((subscriber) => subscriber(sent)) }
vi.mock('../../embed/host-bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../embed/host-bridge')>()
  return {
    ...actual,
    emitHost: (msg: Record<string, unknown>) => {
      hostMessages.push(msg)
    },
    setLogDeviceTag: () => {},
    onHostCommand: (subscriber: (command: HostCommand) => void) => {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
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
const CURSOR = 1_763_460_000_000

type Listener = (ev: { data: unknown }) => void
interface FakeChannel {
  readonly readyState: string
  send(data: string): void
  addEventListener(type: string, cb: Listener): void
  removeEventListener(type: string, cb: Listener): void
}

/** A channel, handed to the page; the return is the hub's side of it. */
function openChannel(readyState = 'open'): (message: object) => void {
  const listeners = new Set<Listener>()
  const channel: FakeChannel = {
    readyState,
    send: () => undefined,
    addEventListener: (type, cb) => {
      if (type === 'message') listeners.add(cb)
    },
    removeEventListener: (_type, cb) => void listeners.delete(cb),
  }
  act(() => player.props?.onControlChannel?.(channel))
  return (message) => act(() => listeners.forEach((cb) => cb({ data: JSON.stringify(message) })))
}

/** The page's video; the return draws one frame with the given media time. */
function openVideo(): (rtpTimestamp: number) => void {
  const el = document.createElement('video')
  const waiting = new Map<number, (now: number, metadata: object) => void>()
  let handle = 0
  Object.defineProperties(el, {
    requestVideoFrameCallback: {
      value: (cb: (now: number, metadata: object) => void) => {
        handle += 1
        waiting.set(handle, cb)
        return handle
      },
    },
    cancelVideoFrameCallback: { value: (id: number) => void waiting.delete(id) },
  })
  act(() => player.props?.onVideoElement?.(el))
  return (rtpTimestamp) =>
    act(() => {
      const due = [...waiting.values()]
      waiting.clear()
      due.forEach((cb) => cb(0, { rtpTimestamp }))
    })
}

function host(): NonNullable<typeof window.__dominevoEmbed> {
  const api = window.__dominevoEmbed
  if (api === undefined) throw new Error('the page did not expose its host API')
  return api
}
const gestures = (): Record<string, unknown>[] => hostMessages.filter((m) => m.type === 'timelineGesture')
const steps = (): unknown[] => gestures().map((m) => m.step)
const position = (rtpTs: number, more: object = {}): object => ({ t: 'position', epochMs: CURSOR, rtpTs, rtpHz: 90_000, rate: 1, ...more })

beforeEach(() => {
  vi.useFakeTimers()
  hostMessages.length = 0
  player.props = null
  render(createElement(EmbedPlayerPage))
})
afterEach(() => {
  Reflect.deleteProperty(document, 'pictureInPictureElement')
  cleanup()
  vi.useRealTimers()
})

it('a drag and its landing, under the name the host gave', () => {
  const draw = openVideo()
  const hub = openChannel()
  act(() => {
    host().measureGesture('g1')
    host().scrubStart('drag-1')
    host().scrubTo(CURSOR)
  })
  hub(position(1_000, { seq: 1 }))
  draw(1_000)
  act(() => {
    host().measureGesture('g1')
    host().scrubCommit(CURSOR, 'drag-1')
  })
  hub({ t: 'state', state: 'loading' })
  hub({ t: 'state', state: 'playing' })
  hub(position(2_000))
  draw(2_000)
  draw(2_040)
  expect(gestures()).toMatchObject([
    { gesture: 'g1', deviceId: DEVICE, step: 'taken' },
    { gesture: 'g1', step: 'picture', signal: 'frame' },
    { gesture: 'g1', step: 'released', follow: { pictures: 1 } },
    { gesture: 'g1', step: 'moving', signal: 'frame' },
  ])
  expect(gestures().every((m) => typeof m.pageMs === 'number')).toBe(true)
})

it('the browser host names it through the command channel, and closes it there', () => {
  openVideo()
  const hub = openChannel()
  act(() => command.run({ kind: 'measureGesture', id: 'g1' }))
  act(() => command.run({ kind: 'seek', value: CURSOR }))
  act(() => command.run({ kind: 'measureGesture', id: null }))
  hub({ t: 'state', state: 'loading' })
  hub({ t: 'state', state: 'gap' })
  expect(steps()).toEqual(['taken'])
  act(() => command.run({ kind: 'measureGesture', id: 5 }))
  expect(steps()).toEqual(['taken'])
})

it('no channel to ask is a failure', () => {
  act(() => {
    host().measureGesture('g1')
    host().seek(CURSOR)
  })
  expect(gestures().at(-1)).toMatchObject({ step: 'ended', reason: 'failed' })
})

it('a connection rebuilt under the gesture is a failure', () => {
  openVideo()
  openChannel()
  act(() => {
    host().measureGesture('g1')
    host().seek(CURSOR)
  })
  openChannel()
  expect(gestures().at(-1)).toMatchObject({ step: 'ended', reason: 'failed' })
})

it('a move held for a channel that never opened goes on over the next one, as the same gesture', () => {
  const draw = openVideo()
  openChannel('connecting')
  act(() => {
    host().measureGesture('g1')
    host().seek(CURSOR)
  })
  const hub = openChannel()
  hub({ t: 'state', state: 'loading' })
  hub({ t: 'state', state: 'playing' })
  hub(position(2_000))
  draw(2_000)
  draw(2_040)
  expect(steps()).toEqual(['taken', 'picture', 'moving'])
})

it('a stray move outside a drag is not a player that failed', () => {
  openVideo()
  openChannel()
  act(() => {
    host().measureGesture('g1')
    host().scrubTo(CURSOR)
  })
  expect(steps()).toEqual(['taken'])
})

it('a page taken down watches no frame and says nothing more', () => {
  const draw = openVideo()
  const hub = openChannel()
  act(() => {
    host().measureGesture('g1')
    host().scrubStart('drag-1')
    host().scrubTo(CURSOR)
  })
  hub(position(1_000, { seq: 1 }))
  cleanup()
  draw(1_000)
  expect(steps()).toEqual(['taken'])
})

it('a picture in the small window is not one here', () => {
  openVideo()
  openChannel()
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, value: document.createElement('video') })
  act(() => host().measureGesture('g1'))
  expect(gestures().at(-1)).toMatchObject({ step: 'ended', reason: 'pip' })
})

it('commands nobody named say nothing', () => {
  const draw = openVideo()
  const hub = openChannel()
  act(() => host().seek(CURSOR))
  hub({ t: 'state', state: 'loading' })
  hub({ t: 'state', state: 'playing' })
  hub(position(2_000))
  draw(2_000)
  draw(2_040)
  expect(gestures()).toEqual([])
})
