/**
 * @vitest-environment jsdom
 *
 * A camera never plays behind a framed app, and is there again when the app is left (planning#1821).
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { resetRouterStub, routerCalls, setTestPathname } from '../../testing/native-stubs/expo-router.js'
import { useAppStore } from '../app-store.js'
import { noteLinkOpened } from '../launch-acts.js'
import { useViewerAside } from '../use-viewer-aside.js'

const settle = (): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))

async function at(pathname: string) {
  setTestPathname(pathname)
  const view = renderHook(() => useViewerAside())
  const go = async (next: string): Promise<void> => {
    setTestPathname(next)
    view.rerender()
    await settle()
  }
  await settle()
  return { go }
}
const show = (appId: string | null): void => act(() => useAppStore.getState().open({ appId }))

beforeEach(() => {
  resetRouterStub()
  useAppStore.setState({ active: { appId: null }, viewerVisit: null })
})
afterEach(cleanup)

describe('an app opened over the Viewer', () => {
  it.each(['/camera/7', '/grid/g1'])('closes %s, and leaving the app opens it again', async (page) => {
    const { go } = await at(page)
    show('calendar')
    expect(routerCalls()).toEqual([{ kind: 'dismissTo', target: '/cameras' }])
    await go('/cameras')
    show(null)
    await settle()
    expect(routerCalls().slice(1)).toEqual([{ kind: 'navigate', target: page }])
  })

  it('leaves any other page alone', async () => {
    await at('/rule/new')
    show('calendar')
    show(null)
    await settle()
    expect(routerCalls()).toEqual([])
  })

  it('keeps the camera that app opened: it is the page on screen', async () => {
    const { go } = await at('/cameras')
    show('calendar')
    act(() => useAppStore.getState().beginViewerVisit('calendar'))
    await go('/camera/7')
    expect(routerCalls()).toEqual([])
  })

  it('opens nothing when the person goes on to another page, or a link asked for one', async () => {
    const { go } = await at('/camera/7')
    show('calendar')
    await go('/cameras')
    show(null)
    await go('/media')
    await go('/cameras')
    expect(routerCalls()).toHaveLength(1)

    await go('/camera/7')
    show('calendar')
    await go('/cameras')
    noteLinkOpened()
    show(null)
    await settle()
    expect(routerCalls()).toHaveLength(2)
  })
})
