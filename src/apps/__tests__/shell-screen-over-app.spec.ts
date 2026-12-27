/**
 * @vitest-environment jsdom
 *
 * General settings, a server's Settings page and Account are SHELL pages: opened from a framed app they draw over it, never
 * switch the frame to the Viewer, and closing them gives the same app back (planning#1267).
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import { useAppStore } from '../app-store.js'
import { isShellScreenPath } from '../native-route.js'

const decl = (id: string, entry: Record<string, unknown>): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: id, fallback: id }, icon: { kind: 'glyph', name: 'x' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const catalog: AppCatalog = {
  status: 'answered',
  apps: parseAppInfos([
    decl('viewer', { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }),
    decl('net-tools', { kind: 'web', path: '/net-tools/', auth: 'session-cookie' }),
  ]) ?? [],
}
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: null, sessionToken: null }) }))
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog }) }))

const { useShellActions, useActiveWebApp } = await import('../use-shell.js')

beforeEach(() => {
  resetRouterStub()
  setTestPathname('/cameras')
  useAppStore.setState({ active: { appId: 'net-tools' }, lastApp: 'net-tools', shellSheet: null, shellReturn: null })
})
afterEach(cleanup)

const hook = () => renderHook(() => ({ actions: useShellActions(), web: useActiveWebApp() }))

describe('the answered call is a shell page over a framed app (planning#972)', () => {
  it('recognises /call/<camera> as a shell page, and nothing else that starts with call', () => {
    expect(isShellScreenPath('/call/7')).toBe(true)
    expect(isShellScreenPath('/call/7?callId=abc')).toBe(true)
    expect(isShellScreenPath('/callback')).toBe(false)
  })

  it('an answered ring while a framed app is active leaves the app mounted and draws the call over it, with no app strip', () => {
    const { result, rerender } = hook()
    expect(result.current.web?.title).toBe('net-tools')
    setTestPathname('/call/7') // openAnsweredRing navigated here
    rerender()
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(result.current.web).toBeNull()
  })

  it('the call route lives in the shell group, not under the Viewer', () => {
    const root = resolve(__dirname, '../../../app/(app)')
    expect(existsSync(resolve(root, 'call/[id].tsx'))).toBe(true)
    expect(existsSync(resolve(root, '(active-app)/(viewer)/call'))).toBe(false)
  })
})

describe('a shell page over a framed app', () => {
  it('recognises the shell pages by route', () => {
    expect(isShellScreenPath('/general-settings')).toBe(true)
    expect(isShellScreenPath('/general-settings/')).toBe(true)
    expect(isShellScreenPath('/account')).toBe(true)
    expect(isShellScreenPath('/cameras')).toBe(false)
    expect(isShellScreenPath('/settings')).toBe(false)
  })

  it('General settings keeps the framed app, hides its strip while open, and gives it back on close', () => {
    const { result, rerender } = hook()
    expect(result.current.web?.title).toBe('net-tools')
    act(() => result.current.actions.goGeneralSettings())
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(useAppStore.getState().lastApp).toBe('net-tools')
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['push', '/general-settings']])

    setTestPathname('/general-settings')
    rerender()
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(result.current.web).toBeNull()

    setTestPathname('/cameras') // closed: popped to the route it came from
    rerender()
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(result.current.web?.title).toBe('net-tools')
  })

  it('a server Settings page opens over the app the same way', () => {
    const { result } = hook()
    act(() => result.current.actions.goServer('srv-1'))
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(routerCalls()[0]?.kind).toBe('push')
  })

  it('from a sheet row the sheet still comes back, and the app stays', () => {
    useAppStore.setState({ shellSheet: 'account' })
    const { result } = hook()
    act(() => result.current.actions.goGeneralSettings())
    expect(useAppStore.getState().shellReturn).toEqual({ kind: 'account', owner: null })
    expect(useAppStore.getState().active.appId).toBe('net-tools')
  })

  it('from the Viewer it stays the Viewer', () => {
    useAppStore.setState({ active: { appId: null } })
    const { result } = hook()
    act(() => result.current.actions.goGeneralSettings())
    expect(useAppStore.getState().active.appId).toBeNull()
    expect(routerCalls()[0]?.target).toBe('/general-settings')
  })

  it('the framed app\'s own tile over a shell page closes the page and keeps the app', () => {
    setTestPathname('/general-settings')
    const { result } = hook()
    act(() => result.current.actions.goApp('net-tools'))
    expect(useAppStore.getState().active.appId).toBe('net-tools')
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['replace', '/cameras']])
  })

  it('the same tile with no shell page open is a no-op', () => {
    const { result } = hook()
    act(() => result.current.actions.goApp('net-tools'))
    expect(routerCalls()).toEqual([])
  })
})
