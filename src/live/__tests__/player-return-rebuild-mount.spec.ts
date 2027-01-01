/**
 * @vitest-environment jsdom
 *
 * planning#1777 — a return to the front after which the app took no touch, mounted in the real player: a floating
 * window that ended with the app away, a page that says nothing, a page whose process ended. Each gets a NEW web view.
 * The stub records one boot config for each web view it mounts and its `reload` does nothing, so a count of boot
 * configs is a count of web views.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, waitFor } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { PAGE_END_WINDOW_MS } from '../../apps/page-end.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { emitAppState } from '../../testing/app-state-control.js'
import { resetStubConnection } from '../../testing/connection-stub.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { mountScreen } from '../../testing/mount.js'
import {
  bootedWebViewConfigs,
  emitWebViewMessage,
  emitWebViewTermination,
  injectedWebViewScripts,
  resetWebViewStub,
  webViewReloads,
} from '../../testing/webview-control.js'
import type { LiveViewHandle, LiveViewProps, PlayerStatus } from '../live-view-types.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { PAGE_ANSWER_MS } from '../use-host-auto-retry.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HOURS = 5 * 60 * 60_000
const onPeerReconnect = vi.fn()

const page = (message: object): void => act(() => emitWebViewMessage(message))
const app = (next: 'active' | 'background'): void => act(() => emitAppState(next))
const later = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))
const views = (): number => bootedWebViewConfigs().length
const question = (): number | null => {
  const asked = injectedWebViewScripts().map((script) => /type:'pagealive',n:(\d+)/.exec(script)?.[1])
  const last = asked.filter((n) => n !== undefined).at(-1)
  return last === undefined ? null : Number(last)
}
const answer = (): void => page({ type: 'pagealive', n: question() })
const playing = (): void => page({ type: 'state', state: 'playing', deviceId: 101 })
const window_ = (mode: 'picture-in-picture' | 'inline'): void => page({ type: 'pipmode', mode, at: Date.now() })

let statuses: PlayerStatus[] = []
const handle = React.createRef<LiveViewHandle>()
const told = (status: PlayerStatus): void => void (statuses = [...statuses, status])

async function mount(muted = false, hasSpoken = true, props: Partial<LiveViewProps> = {}): Promise<void> {
  statuses = []
  mountScreen(
    React.createElement(LiveViewWebView, { deviceId: 101, muted, onPeerReconnect, onPlayerState: told, ref: handle, ...props }),
  )
  await waitFor(() => expect(views()).toBe(1))
  vi.useFakeTimers()
  if (hasSpoken) playing()
}

beforeEach(() => {
  resetStubConnection()
  resetWebViewStub()
  onPeerReconnect.mockReset()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  act(() => emitAppState('active'))
  setTestPlatform('ios')
})

describe('a floating window that ended with the app away', () => {
  it('gets a new web view at the return, once, with the camera, the sound and the recorded place', async () => {
    await mount(false)
    window_('picture-in-picture')
    app('background')
    window_('inline')
    later(HOURS)
    app('active')
    expect(views()).toBe(2)
    expect(bootedWebViewConfigs().at(-1)).toContain('"deviceId":101')
    expect(bootedWebViewConfigs().at(-1)).toContain('"muted":false')
    expect(onPeerReconnect).toHaveBeenCalledTimes(1)
    app('background')
    later(HOURS)
    app('active')
    expect(views()).toBe(2)
  })

  it('keeps the web view when the window is still open at the return', async () => {
    await mount()
    window_('picture-in-picture')
    app('background')
    later(HOURS)
    app('active')
    answer()
    window_('inline')
    later(PAGE_ANSWER_MS * 2)
    expect(views()).toBe(1)
  })

  it('gets one when its end is only heard after the return', async () => {
    await mount()
    window_('picture-in-picture')
    const endedAt = Date.now() + 10_000
    app('background')
    later(HOURS)
    app('active')
    page({ type: 'pipmode', mode: 'inline', at: endedAt })
    expect(views()).toBe(2)
  })

  it('gets one when neither it nor the page says anything', async () => {
    await mount()
    window_('picture-in-picture')
    app('background')
    later(HOURS)
    app('active')
    later(PAGE_ANSWER_MS)
    expect(views()).toBe(2)
  })
})

describe('a page that says nothing after a return', () => {
  it('is replaced once, after the bound', async () => {
    await mount()
    app('background')
    later(HOURS)
    app('active')
    later(PAGE_ANSWER_MS - 1)
    expect(views()).toBe(1)
    later(1)
    expect(views()).toBe(2)
    later(PAGE_ANSWER_MS * 3)
    expect(views()).toBe(2)
  })

  it('is kept when it answers', async () => {
    await mount()
    app('background')
    later(HOURS)
    app('active')
    later(80)
    answer()
    later(PAGE_ANSWER_MS * 2)
    expect(views()).toBe(1)
  })

  it('is not asked while it has not said anything yet: it may still be loading', async () => {
    await mount(false, false)
    app('background')
    app('active')
    later(PAGE_ANSWER_MS * 2)
    expect(views()).toBe(1)
  })

  it('is not judged by a visit the app left before the bound', async () => {
    await mount()
    app('background')
    app('active')
    later(1_000)
    app('background')
    later(HOURS)
    expect(views()).toBe(1)
  })
})

describe('a page whose process ended', () => {
  const end = (): void => act(() => emitWebViewTermination())

  it('is replaced at once in front', async () => {
    await mount()
    end()
    expect(views()).toBe(2)
    expect(onPeerReconnect).toHaveBeenCalledTimes(1)
  })

  it('is replaced at the next return when it ended with the app away, and only then', async () => {
    await mount()
    app('background')
    end()
    expect(views()).toBe(1)
    app('active')
    expect(views()).toBe(2)
    later(PAGE_ANSWER_MS * 2)
    expect(views()).toBe(2)
  })

  it('is left ended when the system keeps ending it, until time has passed', async () => {
    await mount()
    end()
    end()
    end()
    expect(views()).toBe(3)
    later(PAGE_END_WINDOW_MS)
    end()
    expect(views()).toBe(4)
  })
})

describe('a page the system keeps ending', () => {
  const end = (): void => act(() => emitWebViewTermination())
  const giveUp = (): void => {
    end()
    end()
    end()
  }
  const lastStatus = (): PlayerStatus | undefined => statuses.at(-1)

  it('stays given up: no new view, no reload, and the error is shown, through every retry step', async () => {
    await mount()
    giveUp()
    expect(lastStatus()).toMatchObject({ state: 'error', retry: 'never', isGone: true })
    later(PAGE_END_WINDOW_MS * 5)
    expect(views()).toBe(3)
    expect(webViewReloads()).toBe(0)
    expect(lastStatus()?.state).toBe('error')
  })

  it('withdraws the question to the page, and asks the ended one nothing', async () => {
    await mount()
    end()
    end()
    playing()
    app('background')
    end()
    app('active')
    later(PAGE_ANSWER_MS * 3)
    app('background')
    app('active')
    later(PAGE_ANSWER_MS * 3)
    expect(views()).toBe(3)
    expect(webViewReloads()).toBe(0)
  })

  it('gets a new web view when a person tries again, not a reload and not a word to the ended page', async () => {
    await mount()
    giveUp()
    const asked = injectedWebViewScripts().filter((script) => script.includes('.reconnect(')).length
    act(() => handle.current?.retry())
    expect(views()).toBe(4)
    expect(webViewReloads()).toBe(0)
    expect(injectedWebViewScripts().filter((script) => script.includes('.reconnect(')).length).toBe(asked)
    end()
    expect(views()).toBe(5)
  })

  it('gets a new web view when a person picks another camera', async () => {
    let choose: (deviceId: number) => void = () => undefined
    function Host(): React.ReactElement {
      const [deviceId, setDeviceId] = React.useState(101)
      choose = setDeviceId
      return React.createElement(LiveViewWebView, { deviceId, muted: true })
    }
    mountScreen(React.createElement(Host))
    await waitFor(() => expect(views()).toBe(1))
    vi.useFakeTimers()
    end()
    end()
    // The page that ends last had said it takes another camera in place.
    page({ type: 'state', state: 'playing', deviceId: 101, caps: ['setDevice'] })
    end()
    act(() => choose(102))
    expect(views()).toBe(4)
    expect(bootedWebViewConfigs().at(-1)).toContain('"deviceId":102')
    expect(webViewReloads()).toBe(0)
  })
})

describe('a recording under a new web view, for a player nobody puts it back for', () => {
  const AT = 1_700_000_000_000
  const alone = { onPeerReconnect: undefined }
  const recording = (state: string): void => {
    page({ type: 'recState', state })
  }
  const end = (): void => act(() => emitWebViewTermination())
  const config = (): string => bootedWebViewConfigs().at(-1) ?? ''
  const pauses = (): number => injectedWebViewScripts().filter((script) => /setRate\(0\)/.test(script)).length

  it('opens where it was', async () => {
    await mount(false, true, alone)
    recording('playing')
    page({ type: 'position', positionMs: AT })
    end()
    expect(config()).toContain(`"initialSeekMs":${AT}`)
    recording('playing')
    expect(pauses()).toBe(0)
  })

  it('is paused again once the new page plays, once', async () => {
    await mount(false, true, alone)
    recording('playing')
    page({ type: 'position', positionMs: AT })
    recording('paused')
    end()
    expect(pauses()).toBe(0)
    recording('loading')
    recording('playing')
    recording('playing')
    expect(pauses()).toBe(1)
  })

  it('opens live when live was on the screen', async () => {
    await mount(false, true, alone)
    recording('playing')
    page({ type: 'position', positionMs: AT })
    recording('live')
    end()
    expect(config()).not.toContain('initialSeekMs')
  })

  it('is left to a caller that puts it back itself', async () => {
    await mount()
    recording('playing')
    page({ type: 'position', positionMs: AT })
    end()
    expect(config()).not.toContain('initialSeekMs')
  })
})

describe('on Android', () => {
  it('asks the page nothing after a return, and replaces none for its silence', async () => {
    setTestPlatform('android')
    await mount()
    app('background')
    later(HOURS)
    app('active')
    expect(question()).toBeNull()
    later(PAGE_ANSWER_MS * 2)
    expect(views()).toBe(1)
  })

  it('replaces a page whose process ended', async () => {
    setTestPlatform('android')
    await mount()
    act(() => emitWebViewTermination())
    expect(views()).toBe(2)
  })
})
