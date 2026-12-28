/**
 * @vitest-environment jsdom
 *
 * A camera opened at a moment (`?at=`) the player has nothing for opens live and says so (planning#1691). The hub answers
 * `gap` also when a segment could not be read, so the page never says there is no recording.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import React from 'react'

import i18n from '../../app/i18n.js'
import { routerCalls } from '../../testing/native-stubs/expo-router.js'
import { bootedWebViewConfigs, emitWebViewMessage } from '../../testing/webview-control.js'
import { mountScreen } from '../../testing/mount.js'
import { IPAD_LANDSCAPE, setTestViewport } from '../../testing/viewport-control.js'
import { CameraDetailScreen } from '../CameraDetailScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () => (await import('../../testing/connection-stub.js')).connectionStubModule())

const CAMERA = { id: 7, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false, features: [] }
const OTHER = { ...CAMERA, id: 8, name: 'Back yard' }
const say = (state: string): void => act(() => emitWebViewMessage({ type: 'recState', state }))
const NOTE = i18n.t('v2.theater.entryUnavailable')
const GAP = i18n.t('v2.theater.noRecordingHint')

const AT = Date.now() - 600_000
const connected = (): void => act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 7 }))
const open = async ({ battery = false, carried = false } = {}): Promise<void> => {
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 7, initialSeekMs: AT, seekIsCarried: carried }), {
    hub: { 'deviceManager.listAll': [battery ? { ...CAMERA, features: ['battery-operated'] } : CAMERA, OTHER], 'battery.getStatus': { percentage: 80, sleeping: true, charging: 'none', lastUpdated: 1 } },
  })
  await act(async () => { await new Promise((done) => setTimeout(done, 50)) })
  connected()
}
afterEach(cleanup)

const settled = async (): Promise<void> => { await act(async () => undefined) }

describe('nothing to play at the moment the page was opened at', () => {
  it.each([[['gap']], [['loading', 'gap']]])('%j: goes live and says so, once', async (states) => {
    await open()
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
    await open()
    ;['loading', 'playing', 'gap'].forEach(say)
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.getByText(GAP)).toBeTruthy()
  })

  it('says what is known, and tries that moment again when asked: the answer is judged like the first', async () => {
    await open()
    say('gap')
    await settled()
    expect(NOTE).not.toMatch(/no recording/i)
    act(() => void fireEvent.click(screen.getByText(i18n.t('v2.theater.entryUnavailableRetry'))))
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(bootedWebViewConfigs().at(-1)).toContain(String(AT))
    connected()
    say('gap')
    await settled()
    expect(await screen.findByText(NOTE)).toBeTruthy()
    act(() => void fireEvent.click(screen.getByText(i18n.t('v2.theater.entryUnavailableRetry'))))
    await settled()
    connected()
    ;['loading', 'playing'].forEach(say)
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.getByLabelText(i18n.t('v2.theater.goToLive'))).toBeTruthy()
  })

  it('a battery camera held on its poster is not said to be live', async () => {
    await open({ battery: true })
    say('gap')
    await settled()
    expect(screen.getByText(i18n.t('v2.theater.entryUnavailableHeld'))).toBeTruthy()
    expect(screen.queryByText(i18n.t('v2.theater.entryUnavailableLive'))).toBeNull()
    const players = bootedWebViewConfigs().length
    act(() => void fireEvent.click(screen.getByText(i18n.t('v2.theater.entryUnavailableRetry'))))
    await settled()
    expect(bootedWebViewConfigs().length).toBeGreaterThan(players)
    expect(bootedWebViewConfigs().at(-1)).toContain(String(AT))
  })

  it('an instant carried from another camera is not an entry: the gap is drawn there', async () => {
    await open({ carried: true })
    ;['loading', 'gap'].forEach(say)
    await settled()
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.getByText(GAP)).toBeTruthy()
  })

  it('a switch while looking back says the instant is carried', async () => {
    setTestViewport(IPAD_LANDSCAPE)
    await open()
    ;['loading', 'playing'].forEach(say)
    await settled()
    act(() => void fireEvent.click(screen.getByLabelText(OTHER.name)))
    expect(routerCalls().at(-1)?.kind).toBe('replace')
    expect(routerCalls().at(-1)?.target).toMatch(/^\/camera\/8\?at=\d+&carried=1$/)
  })
})
