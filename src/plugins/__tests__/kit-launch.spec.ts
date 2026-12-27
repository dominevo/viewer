/**
 * @vitest-environment jsdom
 *
 * `useKitLaunchParams` (host API 10): the query a plugin app was opened with reaches the app through the real
 * `PluginAppFrame`, and a relaunch with other params (same frame, new entry path) updates what the app reads.
 */
import { act, cleanup } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountScreen } from '../../testing/mount.js'
import type { PluginLoad } from '../plugin-loader.js'

const seen: Array<Readonly<Record<string, string>>> = []

const load = vi.hoisted(() => ({ result: { status: 'network' } as PluginLoad }))
vi.mock('../plugin-ref.js', () => ({ pluginRefOf: () => ({}) }))
vi.mock('../plugin-loader.js', () => ({
  loadPlugin: async () => load.result,
}))
vi.mock('@react-navigation/native', () => ({ NavigationIndependentTree: ({ children }: { children: unknown }) => children }))
vi.mock('../plugin-cache.js', () => ({ pluginCache: () => ({}) }))
vi.mock('../host-modules.js', () => ({ hostRequire: () => () => null }))
vi.mock('../../data/use-thumb-auth.js', () => ({ useThumbAuth: () => ({ serverUrl: 'http://hub' }) }))
vi.mock('../../app/ServerProvider.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useServer: () => ({ token: 't', sessionToken: 't', server: { id: 'hub-1' } }),
}))
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

import { PluginAppFrame } from '../PluginAppFrame.js'
import { useKitLaunchParams } from '../kit-launch.js'

function Root(): null {
  seen.push(useKitLaunchParams())
  return null
}
load.result = { status: 'ok', component: Root, from: 'network' } as unknown as PluginLoad

const info = { addonId: 'addon-n', app: { id: 'notifications', label: { key: 'apps.n', fallback: 'N' }, entry: { kind: 'rn-plugin', version: '1' } } } as never

interface Launch {
  readonly initialPath: string
  readonly visible: boolean
}
let relaunch: (next: Launch) => void = () => undefined

/** The frame as the shell drives it: the entry path and visibility change over the same mounted frame. */
function Shell({ first }: { readonly first: Launch }): React.ReactElement {
  const [launch, setLaunch] = React.useState(first)
  relaunch = setLaunch
  return React.createElement(PluginAppFrame, { info, title: 'N', ...launch })
}

const mount = (first: Launch): void => {
  mountScreen(React.createElement(Shell, { first }))
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
  })
}

afterEach(() => {
  cleanup()
  seen.length = 0
})

describe('useKitLaunchParams through PluginAppFrame', () => {
  it('hands the entry path\'s query to the app, and a relaunch with new params updates it', async () => {
    mount({ initialPath: '/?section=history', visible: true })
    await settle()
    expect(seen.at(-1)).toEqual({ section: 'history' })
    act(() => relaunch({ initialPath: '/?section=rules&rule=r1', visible: true }))
    await settle()
    expect(seen.at(-1)).toEqual({ section: 'rules', rule: 'r1' })
  })

  it('an app opened without params reads none, and the value is stable across renders', async () => {
    mount({ initialPath: '/', visible: true })
    await settle()
    expect(seen.at(-1)).toEqual({})
    const first = seen.at(-1)
    act(() => relaunch({ initialPath: '/', visible: true }))
    await settle()
    expect(seen.at(-1)).toBe(first)
  })

  it('a kept (hidden) frame keeps the params it had', async () => {
    mount({ initialPath: '/?section=history', visible: true })
    await settle()
    act(() => relaunch({ initialPath: '/', visible: false }))
    await settle()
    expect(seen.at(-1)).toEqual({ section: 'history' })
  })
})

describe('useKitLaunchParams outside a frame', () => {
  it('answers no params', async () => {
    const { renderHook } = await import('@testing-library/react')
    expect(renderHook(() => useKitLaunchParams()).result.current).toEqual({})
  })
})
