/**
 * @vitest-environment jsdom
 *
 * planning#1368 — the camera page with a player page of its own, which is what everybody has while "keep the live view
 * ready" is off: how the picture sits on the page, and what the player is told. The snapshots were taken from the page
 * as it was before that switch existed; a change here is a change for everybody.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { IPHONE_LANDSCAPE, IPHONE_PORTRAIT, setTestViewport } from '../../testing/viewport-control.js'
import { emitWebViewMessage, injectedWebViewScripts, resetWebViewStub } from '../../testing/webview-control.js'
import { CameraDetailScreen } from '../CameraDetailScreen.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HUB = { 'deviceManager.listAll': [{ id: 1, name: 'Front door', isCamera: true, online: true }] }
const LOOKS = [
  'position', 'display', 'flex-grow', 'width', 'height', 'top', 'left', 'margin-top', 'padding-top', 'overflow-x',
  'opacity', 'transform', 'background-color', 'pointer-events',
] as const
const PLAIN = new Set(['', 'static', 'auto', 'none', 'visible', '0', '0px', 'rgba(0, 0, 0, 0)', 'transparent', 'flex'])

/** Every box from the player's web view up to the page, with what it sets. */
function boxes(): string[] {
  const found: string[] = []
  for (let el = document.querySelector('[data-testid="stub-WebView"]'); el !== null && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el)
    const set = LOOKS.flatMap((name) => {
      const value = style.getPropertyValue(name)
      return PLAIN.has(value) && !(name === 'opacity' && value === '0') ? [] : [`${name}: ${value}`]
    })
    found.push([...set, `children: ${el.childElementCount}`].join('; '))
  }
  return found
}
/** The bar under or over the picture. */
function playbackBar(): string {
  const bar = document.querySelector('[role="toolbar"][aria-label="Playback controls"]')
  if (bar === null) return 'none'
  const { margin, backgroundColor } = getComputedStyle(bar)
  return `margin: ${margin}; background: ${backgroundColor}`
}
/** The commands in order: the last call each script makes, a long argument cut. */
const commands = (): string[] =>
  injectedWebViewScripts().map((script) => {
    const call = /.*window\.__dominevo\w+\.(\w+\(.*)$/s.exec(script)?.[1] ?? script
    return call.length > 70 ? `${call.slice(0, 70)}…` : call
  })

const settle = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 14, 10, 0, 0) })
  resetWebViewStub()
})
afterEach(() => {
  cleanup()
  setTestViewport(IPHONE_PORTRAIT)
  vi.useRealTimers()
})

async function open(viewport: typeof IPHONE_PORTRAIT): Promise<void> {
  setTestViewport(viewport)
  mountScreen(React.createElement(CameraDetailScreen, { deviceId: 1 }), { hub: HUB })
  await settle(1_500)
  await act(async () => emitWebViewMessage({ type: 'controlsReady' }))
  await act(async () => emitWebViewMessage({ type: 'state', state: 'playing', deviceId: 1 }))
  await settle(1_500)
}

it('upright', async () => {
  await open(IPHONE_PORTRAIT)
  expect(boxes()).toMatchInlineSnapshot(`
    [
      "position: relative; flex-grow: 1; opacity: 1; background-color: rgb(0, 0, 0); children: 0",
      "position: relative; flex-grow: 1; overflow-x: hidden; opacity: 1; background-color: rgb(0, 0, 0); children: 1",
      "position: relative; flex-grow: 1; opacity: 1; transform: translateX(0px) translateY(0px) scale(1); children: 1",
      "position: absolute; width: 430px; height: 241.875px; opacity: 1; children: 1",
      "position: relative; flex-grow: 1; overflow-x: hidden; opacity: 1; children: 3",
      "position: relative; width: 100%; height: 241.875px; overflow-x: hidden; opacity: 1; background-color: rgb(0, 0, 0); children: 1",
      "position: relative; width: 100%; opacity: 1; children: 1",
      "position: relative; flex-grow: 1; opacity: 1; background-color: rgb(250, 250, 249); children: 4",
      "position: relative; flex-grow: 1; padding-top: 47px; opacity: 1; background-color: rgb(250, 250, 249); children: 1",
      "position: relative; flex-grow: 1; opacity: 1; children: 1",
      "display: block; opacity: 1; children: 1",
    ]
  `)
  expect(playbackBar()).toMatchInlineSnapshot(`"margin: 0px; background: rgb(250, 250, 249)"`)
  expect(commands()).toMatchInlineSnapshot(`
    [
      "setMuted(true);})(); true;",
      "setTarget({"kind":"profile","profile":"low"}); true;",
      "setStats(false); true;",
      "setHighlight({"enabled":true,"motion":true,"audio":"off","audioDb":-30…",
      "setOverlay({"audioMeter":"top-center","cameraName":"top-left","layers"…",
      "setReservedSlots({}); true;",
      "setControlsVisible(true); true;",
      "setPictureOnly(false); true;",
      "setInsets({"top":0,"left":0,"right":0,"bottom":0}); true;",
      "setLivePaused(false); true;",
      "setDeviceInfo(null); true;",
      "setMuted(true);})(); true;",
      "setMuted(true);})(); true;",
      "setOverlay({"audioMeter":"top-center","cameraName":"top-left","layers"…",
      "setReservedSlots({}); true;",
      "setControlsVisible(true); true;",
      "setPictureOnly(false); true;",
      "setInsets({"top":0,"left":0,"right":0,"bottom":0}); true;",
      "setLivePaused(false); true;",
      "setDeviceInfo(null); true;",
      "timelineWarm(1791971973000)}catch(e){}; true;",
    ]
  `)
})

it('on its side', async () => {
  await open(IPHONE_LANDSCAPE)
  expect(boxes()).toMatchInlineSnapshot(`
    [
      "position: relative; flex-grow: 1; opacity: 1; background-color: rgb(0, 0, 0); children: 0",
      "position: relative; flex-grow: 1; overflow-x: hidden; opacity: 1; background-color: rgb(0, 0, 0); children: 1",
      "position: relative; flex-grow: 1; opacity: 1; transform: translateX(0px) translateY(0px) scale(1); children: 1",
      "position: absolute; width: 100%; height: 430px; opacity: 1; children: 1",
      "position: relative; flex-grow: 1; overflow-x: hidden; opacity: 1; children: 3",
      "position: absolute; height: 430px; opacity: 1; background-color: rgb(0, 0, 0); children: 1",
      "position: relative; flex-grow: 1; opacity: 1; children: 1",
      "position: relative; flex-grow: 1; opacity: 1; children: 3",
      "position: relative; flex-grow: 1; opacity: 1; background-color: rgb(250, 250, 249); children: 1",
      "position: relative; flex-grow: 1; opacity: 1; children: 1",
      "display: block; opacity: 1; children: 1",
    ]
  `)
  expect(commands()).toMatchInlineSnapshot(`
    [
      "setMuted(true);})(); true;",
      "setTarget({"kind":"profile","profile":"low"}); true;",
      "setStats(false); true;",
      "setHighlight({"enabled":true,"motion":true,"audio":"off","audioDb":-30…",
      "setOverlay({"audioMeter":"top-center","cameraName":"top-left","layers"…",
      "setReservedSlots({}); true;",
      "setControlsVisible(true); true;",
      "setPictureOnly(false); true;",
      "setInsets({"top":0,"left":0,"right":0,"bottom":34}); true;",
      "setLivePaused(false); true;",
      "setDeviceInfo(null); true;",
      "setMuted(true);})(); true;",
      "setMuted(true);})(); true;",
      "setOverlay({"audioMeter":"top-center","cameraName":"top-left","layers"…",
      "setReservedSlots({}); true;",
      "setControlsVisible(true); true;",
      "setPictureOnly(false); true;",
      "setInsets({"top":0,"left":0,"right":0,"bottom":34}); true;",
      "setLivePaused(false); true;",
      "setDeviceInfo(null); true;",
      "timelineWarm(1791971973000)}catch(e){}; true;",
    ]
  `)
})
