/**
 * @vitest-environment jsdom
 *
 * The native copy of the hub on screen follows the registration: the first one names a key slot the phone did not
 * know before (planning#1756).
 */
import { act, cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useRegistrationStatus } from '../../notifications/registration/runtime.js'
import { CallRouting } from '../CallRouting.js'

const { tell, provider } = vi.hoisted(() => ({
  tell: vi.fn(() => Promise.resolve()),
  provider: { loading: false, token: 'token', server: { id: 'srv' }, servers: [{ id: 'srv' }], switchServer: vi.fn() },
}))
vi.mock('expo-router', () => ({ router: { navigate: () => undefined }, useRootNavigationState: () => undefined }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../app/ServerProvider.js', () => ({ useServer: () => provider }))
vi.mock('../../components/ui/confirm.js', () => ({ useNotice: () => vi.fn() }))
vi.mock('../../apps/launch-acts.js', () => ({ noteLinkOpened: () => undefined }))
vi.mock('../../notifications/registration/runtime.js', async () => {
  const { create } = await import('zustand')
  return {
    useRegistrationStatus: create(() => ({ hubKey: null, state: { kind: 'not-registered' } })),
    findServerForRelayHub: () => Promise.resolve(null),
    syncPushRegistration: () => Promise.resolve(),
  }
})
vi.mock('../live-protocol-mirror.js', () => ({ followLiveProtocol: () => () => undefined }))
vi.mock('../ring-hub-mirror.js', () => ({ tellRingHubOnScreen: tell }))

afterEach(() => cleanup())

describe('the hub on screen, from the call routing', () => {
  it('is told again when the registration changes', async () => {
    render(React.createElement(CallRouting))
    expect(tell).toHaveBeenCalledTimes(1)
    await act(async () => useRegistrationStatus.setState({ hubKey: 'srv', state: { kind: 'registered', deviceId: '7' } }))
    expect(tell).toHaveBeenCalledTimes(2)
    expect(tell).toHaveBeenLastCalledWith(true, 'srv')
  })
})
