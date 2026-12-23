/**
 * planning#937 — a mute value the host sends before the embed exposes its
 * control surface is dropped (`window.__dominevoEmbed && …` is a no-op), and the
 * embed's own `muted` state keeps the boot value; its 1 s enforcer then silences
 * the <video> the host unmuted. The embed therefore ANNOUNCES the moment the
 * surface exists, and the host re-sends the current mute in answer.
 */
import { act, cleanup, render } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@dominevo/ui-library', () => ({
  SystemProvider: ({ children }: { children: ReactNode }) => children,
  trpc: { Provider: ({ children }: { children: ReactNode }) => children },
  // The overlay stack's virtual-OSD hook subscribes to the live event stream.
  useLiveEvent: () => undefined,
  CameraStreamPlayer: () => null,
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
        deviceId: 7,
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

beforeEach(() => {
  hostMessages.length = 0
})
afterEach(cleanup)

describe('the embed announces its control surface (planning#937)', () => {
  it('posts controlsReady once the control surface is exposed', () => {
    render(createElement(EmbedPlayerPage))
    expect(window.__dominevoEmbed).toBeDefined()
    expect(hostMessages.filter((m) => m.type === 'controlsReady')).toHaveLength(1)
  })

  it('acknowledges a host mute value on the log channel', () => {
    render(createElement(EmbedPlayerPage))
    act(() => window.__dominevoEmbed?.setMuted(false))
    expect(hostMessages).toContainEqual({
      type: 'log',
      scope: 'live-audio',
      msg: 'host mute applied',
      data: { muted: false },
    })
  })
})
