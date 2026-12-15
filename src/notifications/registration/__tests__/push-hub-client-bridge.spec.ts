/**
 * @vitest-environment jsdom
 *
 * Mounting the bridge runs the registration pass for the bound hub: removing the hook from the bridge goes red.
 */
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

const h = vi.hoisted(() => ({ bound: null as string | null, sync: vi.fn(async () => ({ kind: 'not-registered' })) }))
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('../../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ state: 'connected', controller: { getSystem: () => null } }),
}))
vi.mock('../../../app/ServerProvider.js', () => ({ useServer: () => ({ server: { serverUrl: 'http://hub.test' }, token: 't' }) }))
vi.mock('../../../hooks/use-screen-active.js', () => ({ useAppForeground: () => true }))
vi.mock('../../../store/server-scope.js', () => ({ useActiveServerId: () => 'hub-a' }))
vi.mock('../runtime.js', () => ({
  bindPushHubClient: (getter: unknown, id: string | null = null) => {
    h.bound = getter === null ? null : id
  },
  bindPushHubHttp: () => undefined,
  getBoundHubServerId: () => h.bound,
  syncPushRegistration: h.sync,
}))

import { PushHubClientBridge } from '../PushHubClientBridge.js'

afterEach(cleanup)

describe('PushHubClientBridge', () => {
  it('runs the registration pass once the hub is bound in the same commit', () => {
    render(createElement(PushHubClientBridge))
    expect(h.sync).toHaveBeenCalledTimes(1)
  })
})
