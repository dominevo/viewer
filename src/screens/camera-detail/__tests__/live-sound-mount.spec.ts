/**
 * @vitest-environment jsdom
 *
 * planning#1368: the camera page and the sound of the hub's own live connection. The browser may hold it back until
 * somebody touches the page; and when there is none, the page says why where it says such things.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '../../../app/i18n.js'
import { forgetLivePlane, learnLivePlane } from '../../../connection/live-plane/live-plane.js'
import { useCameraLocalStore } from '../../../store/camera-local-store.js'
import { useDeviceSettingsStore } from '../../../store/device-settings-store.js'
import { mountScreen } from '../../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../../testing/webview-control.js'
import { CameraDetailScreen } from '../../CameraDetailScreen.js'
import en from '../../../../locales/en.json'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = {
  'deviceManager.listAll': [{ id: 1, name: 'Camera 1', type: 'camera', isCamera: true, online: true, features: [] }],
}
const mutesSaid = (): string[] => injectedWebViewScripts().flatMap((s) => /__dominevoEmbed\.setMuted\((\w+)\)/.exec(s)?.[1] ?? [])
const notes = async (sound: string | null, deviceId = 1): Promise<void> =>
  act(async () => emitWebViewMessage({ type: 'liveNotes', deviceId, quality: null, sound }))
const press = async (label: string): Promise<void> => act(async () => void fireEvent.click(screen.getByLabelText(label)))

beforeEach(async () => {
  resetWebViewStub()
  // What one case chose would be remembered for the camera in the next.
  act(() => useCameraLocalStore.getState().setCameraAudioOn(1, false))
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'hub' } }))
  learnLivePlane(async () => 'offered')
  await act(async () => undefined)
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
  await act(async () => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
})
afterEach(() => {
  cleanup()
  forgetLivePlane()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
})

it('shows the speaker off while the browser holds the sound back, and a press asks for it again', async () => {
  await press('Unmute')
  expect(mutesSaid().at(-1)).toBe('false')
  await notes('sound-blocked')
  const before = mutesSaid().length
  await press('Unmute')
  expect(mutesSaid().slice(before)).toEqual(['false'])
  await notes(null)
  await press('Mute')
  expect(mutesSaid().at(-1)).toBe('true')
})

it('says why nothing is heard, of this camera, and only while its sound is on', async () => {
  const text = 'No sound: this hub does not send it yet'
  await notes('sound-not-offered')
  expect(screen.queryByText(text)).toBeNull()
  await press('Unmute')
  expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getAllByLabelText(text)).toHaveLength(2)
  await notes('sound-not-offered', 2)
  expect(screen.queryByText(text)).toBeNull()
})

describe('a recording of the live picture', () => {
  const LIVE = { type: 'liveNotes', deviceId: 1, quality: null, sound: null, recorded: null }
  const BLOCKED = 'Recording without sound. Touch the picture to add it.'
  const recording = async (note: string | null): Promise<void> =>
    act(async () => emitWebViewMessage({ ...LIVE, recording: note }))

  it('has the button it always had, and says nothing of a sound that is there', async () => {
    expect(screen.queryByLabelText('Record without sound')).toBeNull()
    await press('Record')
    expect(injectedWebViewScripts().some((s) => s.includes('.startLiveCapture('))).toBe(true)
    await recording(null)
    expect(screen.queryByText(/without sound/)).toBeNull()
  })

  it('says why it is without the sound, also while the camera is muted, and only while it runs', async () => {
    await recording('record-blocked')
    expect(screen.queryByText(BLOCKED)).toBeNull()
    await press('Record')
    expect(screen.queryByText(BLOCKED)).not.toBeNull()
    await recording('record-no-right')
    expect(screen.queryByText('Recording without sound: you cannot listen to this camera.')).not.toBeNull()
    await act(async () => emitWebViewMessage({ type: 'liveCaptureError', message: 'no video' }))
    expect(screen.queryByText(/without sound/)).toBeNull()
  })

  it('that the page ended by itself is offered to keep', async () => {
    const clip = [
      { type: 'liveCaptureStart', id: 'c1', mime: 'video/mp4' },
      { type: 'liveCaptureChunk', id: 'c1', index: 0, total: 1, data: 'QQ==' },
      { type: 'liveCaptureDone', id: 'c1' },
    ]
    const arrives = async (): Promise<void> => act(async () => clip.forEach((part) => emitWebViewMessage(part)))
    // Nobody records: nothing to ask.
    await arrives()
    expect(screen.queryByText(en.v2.theater.keepClipTitle)).toBeNull()
    await press('Record')
    await arrives()
    expect(screen.queryByText(en.v2.theater.keepClipTitle)).not.toBeNull()
    expect(screen.queryByLabelText('Record')).not.toBeNull()
  })
})
