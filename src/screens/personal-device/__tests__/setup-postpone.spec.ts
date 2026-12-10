// @vitest-environment jsdom
/** Step 1 of the personal-device setup can be left without registering, and the header's Back does the same (planning#1098). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { mountScreen } from '../../../testing/mount.js'
import { routerCalls } from '../../../testing/native-stubs/expo-router.js'
import { patchPersonalDeviceSettings } from '../../../personal-device/settings-store.js'
import { PersonalDeviceSetupScreen } from '../PersonalDeviceSetupScreen.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../personal-device/settings-store.js', async (orig) => ({
  ...(await orig<typeof import('../../../personal-device/settings-store.js')>()),
  patchPersonalDeviceSettings: vi.fn(async () => ({})),
}))

afterEach(cleanup)

describe('personal-device setup step 1', () => {
  it('Not now leaves the screen and does not mark the setup done', () => {
    mountScreen(React.createElement(PersonalDeviceSetupScreen))
    fireEvent.click(screen.getByTestId('personal-device-postpone'))
    expect(routerCalls().some((c) => c.kind === 'back')).toBe(true)
    expect(patchPersonalDeviceSettings).not.toHaveBeenCalled()
  })
})
