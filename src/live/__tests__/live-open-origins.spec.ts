/**
 * @vitest-environment jsdom
 *
 * planning#1652 — the places that ask for a camera really leave the press for its player. The switch inside the camera
 * screen is in `camera-shelf-mount.spec.ts`, next to the navigation it accompanies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import { redirectSystemPath } from '../../../app/+native-intent.js'
import { routeNotificationUrl } from '../../notifications/response-routing.js'
import { CamerasScreen } from '../../screens/CamerasScreen.js'
import { mountScreen } from '../../testing/mount.js'
import { takeLiveOpen } from '../live-open-intent.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

beforeEach(() => void takeLiveOpen(7))
afterEach(cleanup)

describe('where an opening came from', () => {
  it('a link the system opened the app with', () => {
    redirectSystemPath({ path: 'https://viewer.dominevo.app/camera/7', initial: true })
    expect(takeLiveOpen(7)?.origin).toBe('link')
  })

  it('a tapped notification, noted before the screen is asked for', () => {
    const seen: Array<string | undefined> = []
    routeNotificationUrl('https://viewer.dominevo.app/camera/7', {
      applyIncomingLink: () => undefined,
      navigate: () => void seen.push(takeLiveOpen(7)?.origin),
      openExternal: () => undefined,
    })
    expect(seen).toEqual(['notification'])
  })

  it('a card in the camera list', async () => {
    mountScreen(React.createElement(CamerasScreen), {
      hub: { 'deviceManager.listAll': [{ id: 7, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false, features: [] }] },
    })
    const name = (await screen.findAllByText('Front gate'))[0]
    if (name === undefined) throw new Error('no card on screen')
    act(() => void fireEvent.click(name))
    expect(takeLiveOpen(7)?.origin).toBe('list')
  })
})
