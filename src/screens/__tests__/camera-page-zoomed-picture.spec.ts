/**
 * @vitest-environment jsdom
 *
 * planning#1734 — with the picture zoomed in, nothing is drawn over it: neither the app's controls nor what the player
 * page draws. Back at 1x everything is as it was before the pinch.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React, { useSyncExternalStore } from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { IPHONE_LANDSCAPE, IPHONE_PORTRAIT, setTestViewport } from '../../testing/viewport-control.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../testing/webview-control.js'
import { CameraDetailScreen } from '../CameraDetailScreen.js'

const pinch = vi.hoisted(() => {
  const heard = new Set<() => void>()
  let zoomed = false
  return {
    read: (): boolean => zoomed,
    listen: (fn: () => void) => {
      heard.add(fn)
      return () => heard.delete(fn)
    },
    to: (next: boolean): void => {
      zoomed = next
      heard.forEach((fn) => fn())
    },
  }
})
vi.mock('../../live/use-picture-zoomed.js', () => ({
  usePictureZoomed: () => useSyncExternalStore(pinch.listen, pinch.read),
}))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { 'deviceManager.listAll': [{ id: 1, name: 'Front door', isCamera: true, online: true }] }
const settle = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
/** The box of the picture with the controls that sit on it. */
function pictureFrame(): Element {
  let frame = document.querySelector('[data-testid="stub-WebView"]')?.parentElement ?? null
  while (frame !== null && frame.querySelector('[role="button"]') === null) frame = frame.parentElement
  if (frame === null) throw new Error('no control over the picture')
  return frame
}
const buttonsIn = (frame: Element): readonly string[] =>
  [...frame.querySelectorAll('[role="button"]')].map((button) => button.getAttribute('aria-label') ?? '')
const lastPictureOnly = (): string | undefined =>
  injectedWebViewScripts()
    .filter((script) => script.includes('setPictureOnly('))
    .at(-1)
    ?.match(/setPictureOnly\((\w+)\)/)?.[1]

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 14, 10, 0, 0) })
  resetWebViewStub()
  pinch.to(false)
})
afterEach(() => {
  cleanup()
  setTestViewport(IPHONE_PORTRAIT)
  vi.useRealTimers()
})

it.each([
  ['upright', IPHONE_PORTRAIT],
  ['on its side', IPHONE_LANDSCAPE],
])('%s: the controls and the page overlays go with the zoom, and come back', async (_name, viewport) => {
  setTestViewport(viewport)
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
  await settle(1_500)
  await act(async () => emitWebViewMessage({ type: 'controlsReady' }))
  await act(async () => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
  await settle(500)
  const frame = pictureFrame()
  const before = buttonsIn(frame)
  expect(before).toContain('Unmute')
  expect(lastPictureOnly()).toBe('false')

  await act(async () => pinch.to(true))
  expect(lastPictureOnly()).toBe('true')
  expect(buttonsIn(frame)).toEqual([])

  await act(async () => pinch.to(false))
  expect(lastPictureOnly()).toBe('false')
  expect(buttonsIn(frame)).toEqual(before)
})
