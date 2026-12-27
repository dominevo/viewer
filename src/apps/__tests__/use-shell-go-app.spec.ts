/**
 * @vitest-environment jsdom
 *
 * The drawer's tap, end to end through the hook: the route decides which native app is on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { parseAppInfos, type AppCatalog } from '../app-catalog.js'
import { useAppStore } from '../app-store.js'
import { placeMemory } from '../place-memory.js'

const decl = (id: string, entry: Record<string, unknown>): Record<string, unknown> => ({
  addonId: `addon-${id}`,
  app: { id, label: { key: id, fallback: id }, icon: { kind: 'glyph', name: 'x' }, entry, reach: { kind: 'hub' }, adminOnly: false, nav: [], settings: null },
})
const catalog: AppCatalog = {
  status: 'answered',
  apps: parseAppInfos([
    decl('viewer', { kind: 'web', path: '/viewer/dominevo/', auth: 'session-cookie' }),
    decl('media', { kind: 'native', route: '/media' }),
  ]) ?? [],
}
const TOKEN = `h.${Buffer.from(JSON.stringify({ userId: 'person-a' })).toString('base64')}.s`
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ server: { id: 'hub-a' }, sessionToken: TOKEN }) }))
vi.mock('../../data/use-apps.js', () => ({ useAppCatalog: () => ({ catalog }) }))

const { useShellActions, useShellApps } = await import('../use-shell.js')

beforeEach(() => {
  resetRouterStub()
  useAppStore.setState({ active: { appId: null }, lastApp: null })
})
afterEach(cleanup)

describe('goApp for a native-route app', () => {
  it('Media navigates to /media; after a back gesture the drawer says Viewer and Media navigates again', () => {
    setTestPathname('/cameras')
    const { result, rerender } = renderHook(() => ({ actions: useShellActions(), shell: useShellApps() }))
    act(() => result.current.actions.goApp('media'))
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['navigate', '/media']])
    expect(useAppStore.getState().lastApp).toBe('media')

    setTestPathname('/media')
    rerender()
    expect(result.current.shell.activeId).toBe('media')

    setTestPathname('/cameras') // the back gesture
    rerender()
    expect(result.current.shell.activeId).toBe('viewer')
    act(() => result.current.actions.goApp('media'))
    expect(routerCalls().filter((c) => c.kind === 'navigate')).toHaveLength(2)
  })

  it('the Viewer from /media replaces to the cameras home', () => {
    setTestPathname('/media')
    const { result } = renderHook(() => useShellActions())
    act(() => result.current.goApp('viewer'))
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['replace', '/cameras']])
    expect(useAppStore.getState().lastApp).toBeNull()
  })

  it('the Viewer from /media returns to the section it was left on', () => {
    placeMemory.session('hub-a', TOKEN)?.viewer().remember('/events')
    setTestPathname('/media')
    const { result } = renderHook(() => useShellActions())
    act(() => result.current.goApp('viewer'))
    expect(routerCalls().map((c) => [c.kind, c.target])).toEqual([['replace', '/events']])
  })
})
