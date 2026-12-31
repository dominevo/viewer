/**
 * @vitest-environment jsdom
 *
 * The tap on the notification of a failed call, with its page still up: the camera takes the page's place in the
 * stack, so nothing of the dead call is left over or under it (planning#1756).
 */
import { cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NotificationRouting } from '../../notifications/NotificationRouting.js'
import type { RoutingDeps } from '../../notifications/response-routing.js'
import { routerCalls, resetRouterStub } from '../../testing/native-stubs/expo-router.js'
import { holdFailedCallPage } from '../failed-call-page.js'

const { routed } = vi.hoisted(() => ({ routed: { deps: undefined as RoutingDeps | undefined } }))
vi.mock('expo-router', async () => ({
  ...(await vi.importActual<typeof import('../../testing/native-stubs/expo-router.js')>('../../testing/native-stubs/expo-router.js')),
  useRootNavigationState: () => ({ key: 'root' }),
}))
vi.mock('../../notifications/response-routing.js', () => ({
  installNotificationResponseRouting: (deps: RoutingDeps) => {
    routed.deps = deps
    return () => undefined
  },
}))
vi.mock('../../notifications/native-log-forward.js', () => ({ forwardNativeLogs: vi.fn(), forwardNativeLogsOnce: vi.fn() }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => ({ servers: [] }) }))
vi.mock('../../hooks/use-screen-active.js', () => ({ useAppForeground: () => true }))

afterEach(() => {
  cleanup()
  resetRouterStub()
})

const went = (): readonly (readonly unknown[])[] => routerCalls().map((call) => [call.kind, call.target])

describe('a tap that opens a camera', () => {
  it('takes the place of the failed call page of that camera, and only while it is up', () => {
    render(React.createElement(NotificationRouting))
    const release = holdFailedCallPage(7)
    routed.deps?.navigate('/camera/7')
    routed.deps?.navigate('/camera/8')
    release()
    routed.deps?.navigate('/camera/7')
    expect(went()).toEqual([['dismissTo', '/camera/7'], ['navigate', '/camera/8'], ['navigate', '/camera/7']])
  })
})
