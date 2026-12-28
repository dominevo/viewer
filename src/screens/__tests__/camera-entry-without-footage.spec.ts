/**
 * @vitest-environment jsdom
 *
 * A camera opened at a moment (`?at=`) with no recording there opens live and says so (planning#1691).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import i18n from '../../app/i18n.js'
import { emitWebViewMessage } from '../../testing/webview-control.js'
import { mountScreen } from '../../testing/mount.js'
import { CameraDetailScreen } from '../CameraDetailScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const CAMERA = { id: 7, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false, features: [] }
const say = (state: string): void => act(() => emitWebViewMessage({ type: 'recState', state }))
const NOTE = i18n.t('v2.theater.noRecordingAtEntry')
const GAP = i18n.t('v2.theater.noRecordingHint')

beforeEach(async () => {
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 7, initialSeekMs: Date.now() - 600_000 }), {
    hub: { 'deviceManager.listAll': [CAMERA] },
  })
  await act(async () => undefined)
  act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 7 }))
})
afterEach(cleanup)

const settled = async (): Promise<void> => { await act(async () => undefined) }

describe('no recording at the moment the page was opened at', () => {
  it.each([[['gap']], [['loading', 'gap']]])('%j: goes live and says so, once', async (states) => {
    states.forEach(say)
    await settled()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByText(GAP)).toBeNull()
    expect(screen.queryByLabelText(i18n.t('v2.theater.goToLive'))).toBeNull()
    act(() => void fireEvent.click(screen.getByText(i18n.t('v2.common.ok'))))
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it('a gap met later, with footage at the entry, stays where the person is', async () => {
    ;['loading', 'playing', 'gap'].forEach(say)
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.getByText(GAP)).toBeTruthy()
  })
})
