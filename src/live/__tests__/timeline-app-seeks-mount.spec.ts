/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the seeks the APP makes on the timeline by itself are nobody's gesture: the next clip when one ends,
 * and leaving the clips while one is on the frame. The mounted screen makes them; WHEN it does is the clip rules' own
 * business (`clips/__tests__`), so their two answers are given here.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'

import type { ClipAdvance } from '../../clips/clip-timeline.js'
import type { Clip } from '../../clips/clip-model.js'
import { forgetLivePlane, learnLivePlane } from '../../connection/live-plane/live-plane.js'
import i18n from '../../app/i18n.js'
import { log } from '../../lib/logger.js'
import { CameraDetailScreen } from '../../screens/CameraDetailScreen.js'
import { useDeviceSettingsStore } from '../../store/device-settings-store.js'
import { deliverLayout } from '../../testing/layout-control.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../testing/webview-control.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const rules = vi.hoisted((): { advance: ClipAdvance | null; resumeAtMs: number | null } => ({ advance: null, resumeAtMs: null }))
vi.mock('../../clips/clip-timeline.js', async (original) => ({
  ...(await original<typeof import('../../clips/clip-timeline.js')>()),
  resolveClipAdvance: (): ClipAdvance => {
    const answer = rules.advance
    rules.advance = null
    return answer ?? { kind: 'hold' }
  },
}))
vi.mock('../../clips/clip-exit-resume.js', () => ({ clipExitResumeMs: () => rules.resumeAtMs }))

const NEXT_MS = new Date(2026, 9, 14, 11, 0, 0, 0).getTime()
const NEXT: Clip = {
  clipId: 'next', deviceId: 1, startMs: NEXT_MS, endMs: NEXT_MS + 10_000, sourceId: 'analytics', kind: 'motion',
  playback: { kind: 'recorded', deviceId: 1 },
}
const HUB = {
  'deviceManager.listAll': [
    { id: 1, name: 'Front gate', type: 'camera', isCamera: true, online: true, disabled: false, features: [] },
  ],
}

let info: ReturnType<typeof vi.spyOn>
const lines = (): unknown[] =>
  info.mock.calls.filter((call: readonly unknown[]) => call[0] === 'live:timeline').map((call: readonly unknown[]) => call[2])
const sought = (epochMs: number): boolean =>
  injectedWebViewScripts().some((script) => script.includes('__dominevoEmbed.seek(') && script.includes(String(epochMs)))
const paused = (): boolean => injectedWebViewScripts().some((script) => /__dominevoEmbed\.setRate\(0\)/.test(script))
const named = (): boolean => injectedWebViewScripts().some((script) => /measureGesture\("/.test(script))

async function openScreen(): Promise<void> {
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
  await screen.findByTestId('timeline-chrome')
  deliverLayout(document.body, { width: 390, height: 600 })
  act(() => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
}
async function pressClips(): Promise<void> {
  fireEvent.click(await screen.findByLabelText(i18n.t('v2.clips.title')))
  await act(async () => undefined)
}

beforeEach(async () => {
  rules.advance = null
  rules.resumeAtMs = null
  info = vi.spyOn(log, 'info')
  await AsyncStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('going on to the next clip', async () => {
  await openScreen()
  rules.advance = { kind: 'advance', clip: NEXT, index: 1 }
  await pressClips()
  expect(sought(NEXT_MS)).toBe(true)
  expect(named()).toBe(false)
  cleanup()
  expect(lines()).toEqual([])
})

it.each([['hub', true], ['webrtc', false]] as const)('the end of the last clip, on %s: stops there %s', async (liveProtocol, stops) => {
  resetWebViewStub()
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol } }))
  learnLivePlane(async () => 'offered')
  await act(async () => undefined)
  await openScreen()
  expect(paused()).toBe(false)
  rules.advance = { kind: 'finished' }
  await pressClips()
  expect(paused()).toBe(stops)
  useDeviceSettingsStore.setState((s) => ({ settings: { ...s.settings, liveProtocol: 'webrtc' } }))
  forgetLivePlane()
})

it('leaving the clips at the instant the one on the frame had reached', async () => {
  await openScreen()
  await pressClips()
  rules.resumeAtMs = NEXT_MS + 4_000
  // The rule is read at render: anything that draws the timeline again.
  deliverLayout(document.body, { width: 391, height: 600 })
  await pressClips()
  expect(sought(NEXT_MS + 4_000)).toBe(true)
  expect(named()).toBe(false)
  cleanup()
  expect(lines()).toEqual([])
})
