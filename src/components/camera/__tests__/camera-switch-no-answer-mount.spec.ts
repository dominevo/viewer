/**
 * @vitest-environment jsdom
 *
 * A camera switch whose command got no answer, mounted against a stub hub: the panel says what is known in the
 * person's language, and does not claim a refusal the hub never made.
 */
import { CommandOutcomeUnknownError, HubNotConnectedError } from '@dominevo/sdk'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import i18n from '../../../app/i18n.js'
import { mountScreen } from '../../../testing/mount.js'
import { CameraSwitchGroup } from '../CameraSwitchGroup.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
vi.mock('../../../data/use-me.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../data/use-me.js')>()),
  useIsAdmin: () => true,
}))

const GROUP = {
  deviceId: 101,
  fetchedAt: 1_770_000_000_000,
  switches: [
    { id: 'recording', label: 'Recording', costWhenOff: 'Nothing is recorded.', authority: 'recording', available: true, unavailableReason: null, enabled: true, warning: null },
  ],
}

async function press(error: Error): Promise<void> {
  mountScreen(React.createElement(CameraSwitchGroup, { deviceId: 101, onLeave: () => undefined }), {
    hub: {
      'pipelineOrchestrator.getCameraSwitches': GROUP,
      'pipelineOrchestrator.setCameraSwitch': () => {
        throw error
      },
    },
  })
  const tile = await screen.findByRole('switch')
  act(() => {
    fireEvent.click(tile)
  })
}

describe('a camera switch the hub did not answer', () => {
  afterEach(async () => {
    cleanup()
    await i18n.changeLanguage('en')
  })

  it('says in Italian that it is not known whether it was done, and no "refused"', async () => {
    await i18n.changeLanguage('it')
    await press(new CommandOutcomeUnknownError())
    expect(
      await screen.findByText('Connessione persa: non si sa se il comando è stato eseguito. Controlla prima di riprovare.'),
    ).toBeTruthy()
    expect(screen.queryByText(/rifiutata/)).toBeNull()
  })

  it('says it was not sent when it was not', async () => {
    await press(new HubNotConnectedError())
    expect(await screen.findByText('Not connected: the command was not sent.')).toBeTruthy()
  })

  it('still shows a refusal of the hub in its own words', async () => {
    await press(new Error('only an administrator may do this'))
    expect(await screen.findByText('That change was refused and has been undone. only an administrator may do this')).toBeTruthy()
  })
})
