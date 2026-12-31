/**
 * @vitest-environment jsdom
 *
 * The parked device card whose page the system ended is mounted anew, not left empty (planning#1775).
 */
import { act, cleanup, fireEvent, type RenderResult } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection, setStubConnection } from '../../testing/connection-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { DeviceCardEmbed } from '../DeviceCardEmbed.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => 'http://hub.test:8080' }))
const env = vi.hoisted(() => ({ props: null as Record<string, unknown> | null, mounts: 0 }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  return {
    WebView: react.forwardRef((props: Record<string, unknown>, _ref) => {
      env.props = props
      react.useEffect(() => {
        env.mounts += 1
      }, [])
      return null
    }),
  }
})

let view: RenderResult
const end = (event = 'onContentProcessDidTerminate'): void => {
  const handler = env.props?.[event]
  expect(typeof handler).toBe('function')
  act(() => {
    if (typeof handler === 'function') handler({ nativeEvent: {} })
  })
}
const appState = async (next: 'active' | 'background'): Promise<void> => {
  await act(async () => {
    emitAppState(next)
  })
}
const drawn = (): boolean => view.queryByTestId('device-card-loading') !== null
const unavailable = (): boolean => view.queryByTestId('device-card-error') !== null

beforeEach(async () => {
  resetStubConnection()
  await appState('active')
  env.props = null
  env.mounts = 0
  view = mountScreen(React.createElement(DeviceCardEmbed, { deviceId: 7, bottomInset: 0 }))
})
afterEach(() => {
  cleanup()
  resetStubConnection()
})

describe('a device card whose page was ended', () => {
  it.each(['onContentProcessDidTerminate', 'onRenderProcessGone'])('is mounted anew, told by %s', (event) => {
    end(event)
    expect(env.mounts).toBe(2)
    expect(unavailable()).toBe(false)
  })

  it('counts one end said twice by the same view once', () => {
    const handler = env.props?.['onContentProcessDidTerminate']
    act(() => {
      if (typeof handler !== 'function') return
      handler({})
      handler({})
      handler({})
    })
    expect(unavailable()).toBe(false)
    expect(env.mounts).toBe(2)
  })

  it('in the background, is mounted anew only at the return', async () => {
    await appState('background')
    end()
    expect(env.mounts).toBe(1)
    // The spinner stands where the dead view was.
    expect(drawn()).toBe(true)
    await appState('active')
    expect(env.mounts).toBe(2)
    expect(unavailable()).toBe(false)
  })

  it('while not connected, is mounted anew once connected', async () => {
    setStubConnection({ state: 'connecting' })
    end()
    expect(env.mounts).toBe(1)
    setStubConnection({ state: 'connected' })
    // The stub tells nobody: something else has to draw the card again.
    await appState('background')
    await appState('active')
    expect(env.mounts).toBe(2)
  })

  it('ignores an end told by a view no longer drawn', () => {
    const old = env.props?.['onContentProcessDidTerminate']
    end()
    end()
    expect(env.mounts).toBe(3)
    act(() => {
      if (typeof old === 'function') old({})
    })
    expect(unavailable()).toBe(false)
    expect(env.mounts).toBe(3)
  })

  it('that keeps ending is shown as unavailable, and Retry starts over', () => {
    end()
    end()
    end()
    expect(unavailable()).toBe(true)
    expect(env.mounts).toBe(3)
    fireEvent.click(view.getByTestId('device-card-retry'))
    end()
    expect(unavailable()).toBe(false)
  })
})
