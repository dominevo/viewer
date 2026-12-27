/**
 * @vitest-environment jsdom
 *
 * What the page of a dishwasher and a washer sends, against a stand-in hub (planning#1422).
 */
import type { HeroModel } from '@dominevo/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { DeviceDetailBody } from '../../screens/DeviceDetailBody.js'
import { hubCalls, type HubResponses } from '../../testing/hub-stub.js'
import { mountScreen } from '../../testing/mount.js'
import { kindSample } from '../fixtures/kind-models.js'

vi.mock('react-native-webview', async () => {
  const { View } = await import('react-native')
  const ReactMod = await import('react')
  const WebView = () => ReactMod.createElement(View, { testID: 'card-webview' })
  return { __esModule: true, WebView, default: WebView }
})
vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

function open(model: HeroModel, hub: HubResponses = {}): void {
  mountScreen(React.createElement(DeviceDetailBody, { deviceId: model.deviceId, deviceName: model.name }), {
    hub: {
      'auth.me': { id: 'u2', username: 'guest', isAdmin: false },
      'deviceManager.listAll': [{ id: model.deviceId, name: model.name, type: model.type, online: true, features: [] }],
      'heroLayout.getHeroModel': model,
      ...hub,
    },
  })
}
const sent = (path: string): readonly unknown[] => hubCalls().filter((c) => c.path === path).map((c) => c.input)
const press = async (id: string): Promise<void> => void fireEvent.click(await screen.findByTestId(`device-page-${id}`))
const inert = (id: string): boolean => screen.getByTestId(`device-page-${id}`).getAttribute('aria-disabled') === 'true'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('commands of an appliance', () => {
  it('chooses the programme by its key, not by its name', async () => {
    open(kindSample('dish'), { 'dishwasher.setProgram': {} })
    fireEvent.click(within(await screen.findByTestId('device-page-appliance.program')).getByText('Auto 45-65'))
    await waitFor(() => expect(sent('dishwasher.setProgram')).toEqual([{ deviceId: 9200, program: 'Dishcare.Dishwasher.Program.Auto2' }]))
  })

  it('starts', async () => {
    open(kindSample('dish'), { 'dishwasher.start': {} })
    await press('cycle.start')
    await waitFor(() => expect(sent('dishwasher.start')).toEqual([{ deviceId: 9200 }]))
  })

  it('a start the machine would refuse is not sent, and says why', async () => {
    open(kindSample('dishDoorOpen'), { 'dishwasher.start': {} })
    await press('cycle.start')
    expect(inert('cycle.start')).toBe(true)
    expect(screen.getByTestId('device-page-note').textContent).toMatch(/Door open|Sportello aperto/)
    expect(sent('dishwasher.start')).toEqual([])
  })

  it.each([
    ['dishRuns', 'cycle.stop', 'dishwasher.stop', 'Stop: Sample dishwasher', 'Stop'],
    ['dishRuns', 'appliance-power.off', 'dishwasher.setPower', 'Turn off while running?', 'Turn off'],
    ['washer', 'own-power.off', 'switch.setState', 'Turn off while running?', 'Turn off'],
  ] as const)('%s: %s asks first, and a no sends nothing', async (name, id, path, title, yes) => {
    open(kindSample(name), { [path]: {} })
    await press(id)
    await screen.findByText(title)
    fireEvent.click(screen.getByText('Cancel'))
    await waitFor(() => expect(screen.queryByText(title)).toBeNull())
    expect(sent(path)).toEqual([])
    await press(id)
    await screen.findByText(title)
    const answers = screen.getAllByText(yes)
    fireEvent.click(answers[answers.length - 1] ?? document.body)
    await waitFor(() => expect(sent(path)).toHaveLength(1))
  })

  it('pausing asks nothing', async () => {
    open(kindSample('dishRuns'), { 'dishwasher.pause': {} })
    await press('cycle.pause')
    await waitFor(() => expect(sent('dishwasher.pause')).toHaveLength(1))
  })
})
