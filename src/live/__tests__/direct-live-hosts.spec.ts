/**
 * @vitest-environment jsdom
 *
 * planning#1368: what both real hosts tell a page about the media connection. Without the setting: nothing at all.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { hubCalls } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { LiveView as LiveViewWeb } from '../LiveView.web.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import type { LiveViewHandle, LiveViewProps, PlayerStatus } from '../live-view-types.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

interface Surface {
  readonly injectedJavaScriptBeforeContentLoaded?: string
  readonly onMessage?: (event: { nativeEvent: { data: string } }) => void
}
const view = vi.hoisted((): { props: Surface; scripts: string[] } => ({ props: {}, scripts: [] }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: Surface, ref: React.Ref<object>) => {
    view.props = props
    react.useImperativeHandle(ref, () => ({
      injectJavaScript: (script: string) => void view.scripts.push(script),
      reload: () => undefined,
      stopLoading: () => undefined,
    }))
    return null
  })
  return { WebView, default: WebView }
})

const TICKET = 'the-secret-ticket'
const ASK = { type: 'ticketRequest', requestId: 'p-1', reason: 'open' }

let posted: unknown[] = []
function frame(): Window {
  const found = document.querySelector('iframe')?.contentWindow
  if (found == null) throw new Error('no page')
  return found
}

interface Host {
  readonly name: string
  readonly element: (props: LiveViewProps & React.RefAttributes<LiveViewHandle>) => React.ReactElement
  readonly say: (message: object) => Promise<void>
  /** What the page is loaded with. */
  readonly config: () => Promise<unknown>
  /** Every ticket answer the page got. */
  readonly ticketAnswers: () => unknown[]
}

const HOSTS: readonly Host[] = [
  {
    name: 'app',
    element: (props) => React.createElement(LiveViewWebView, props),
    say: (message) => act(async () => view.props.onMessage?.({ nativeEvent: { data: JSON.stringify(message) } })),
    config: async () => {
      const script = view.props.injectedJavaScriptBeforeContentLoaded ?? ''
      return JSON.parse(script.slice(script.indexOf('{'), script.lastIndexOf('}') + 1))
    },
    ticketAnswers: () =>
      view.scripts.flatMap((script) => {
        const found = /ticketAnswer\((\{.*\})\); true;$/.exec(script)
        return found === null ? [] : [JSON.parse(found[1] ?? '')]
      }),
  },
  {
    name: 'browser',
    element: (props) => React.createElement(LiveViewWeb, props),
    say: (data) =>
      act(async () => {
        const source = frame()
        const origin = new URL(document.querySelector('iframe')?.src ?? '', window.location.href).origin
        window.dispatchEvent(new MessageEvent('message', { data, source, origin }))
      }),
    config: async () => {
      await HOSTS[1]?.say({ type: 'embed-ready', mode: 'player' })
      const reply = posted.find((m) => Reflect.get(Object(m), 'type') === 'embed-config')
      return Reflect.get(Object(reply), 'config')
    },
    ticketAnswers: () =>
      posted.flatMap((m) => {
        const command: unknown = Reflect.get(Object(m), 'command')
        return Reflect.get(Object(command), 'kind') === 'ticketAnswer' ? [Reflect.get(Object(command), 'value')] : []
      }),
  },
]

const turn = (directLive: boolean): void =>
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, directLive } }))

beforeEach(() => {
  posted = []
  view.scripts = []
})
afterEach(() => {
  cleanup()
  turn(false)
  vi.restoreAllMocks()
})

describe.each(HOSTS)('the $name host', (host) => {
  const mount = (props: Partial<LiveViewProps & React.RefAttributes<LiveViewHandle>> = {}, hub: object = {}): void => {
    mountScreen(host.element({ deviceId: 7, ...props }), { hub: { ...hub } })
    if (host.name === 'browser') vi.spyOn(frame(), 'postMessage').mockImplementation((m: unknown) => void posted.push(m))
  }

  it('offers it only with the setting, and changes nothing else in the page’s configuration', async () => {
    mount()
    const off = await host.config()
    expect(Object.keys(Object(off))).not.toContain('media')
    cleanup()
    posted = []
    turn(true)
    mount()
    expect(await host.config()).toEqual({ ...Object(off), media: true })
  })

  it('answers each question with a new ticket of its own hub, and writes it nowhere', async () => {
    turn(true)
    const levels = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))
    mount({}, { 'auth.mintSocketTicket': { ticket: TICKET, expiresAt: 1 } })
    expect(hubCalls().filter(({ path }) => path === 'auth.mintSocketTicket')).toHaveLength(0)
    await host.say(ASK)
    await host.say({ ...ASK, requestId: 'p-2', reason: 'reconnect' })
    expect(host.ticketAnswers()).toEqual([
      { requestId: 'p-1', ticket: TICKET },
      { requestId: 'p-2', ticket: TICKET },
    ])
    expect(hubCalls().filter(({ path }) => path === 'auth.mintSocketTicket')).toHaveLength(2)
    expect(JSON.stringify(levels.flatMap((spy) => spy.mock.calls))).not.toContain(TICKET)
  })

  it('answers at once when the hub has no tickets to give', async () => {
    turn(true)
    mount()
    await host.say(ASK)
    expect(host.ticketAnswers()).toEqual([{ requestId: 'p-1', refused: 'failed' }])
  })

  it('says why the hub shows nothing in the viewer’s language', async () => {
    const said: PlayerStatus[] = []
    mount({ onPlayerState: (status) => said.push(status) })
    for (let n = 0; n < 6; n++) await host.say({ type: 'state', state: 'error', message: 'scope' })
    const reasons = said.flatMap(({ reason }) => (reason === undefined ? [] : [reason]))
    expect(new Set(reasons)).toEqual(new Set(['You are not allowed to see this camera.']))
  })
})

describe('picture in picture in the app', () => {
  const player = React.createRef<LiveViewHandle>()
  const refused = (): string[] => view.scripts.filter((script) => script.includes('pictureInPictureRefused'))
  const ask = async (active: boolean): Promise<unknown> => {
    mountScreen(React.createElement(LiveViewWebView, { deviceId: 7, ref: player }), { hub: {} })
    const result = player.current?.startPip()
    await HOSTS[0]?.say({ type: 'pip', active, reason: 'unsupported' })
    return result
  }

  it('that the page could not start is told to it, so that the next try finds the other player', async () => {
    turn(true)
    expect(await ask(false)).toBe('unavailable')
    expect(refused()).toHaveLength(1)
  })

  it('that started, or without the setting, is not', async () => {
    turn(true)
    expect(await ask(true)).toBe('started')
    cleanup()
    turn(false)
    expect(await ask(false)).toBe('unavailable')
    expect(refused()).toHaveLength(0)
  })
})
