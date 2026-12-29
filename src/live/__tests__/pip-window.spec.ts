/**
 * @vitest-environment jsdom
 *
 * planning#1368 — a page whose window outlived its camera page says when the window ends, also when the page has
 * replaced the video element in the meantime.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { parsePipWindowReport, PIP_WINDOW_SCRIPT } from '../../lib/pip-request.js'

let said: unknown[] = []
const run = (): void => window.eval(PIP_WINDOW_SCRIPT)
const settle = async (): Promise<void> => {
  await new Promise((done) => setTimeout(done, 0))
}
function video(mode: string): HTMLVideoElement {
  const el = document.createElement('video')
  Reflect.set(el, 'webkitPresentationMode', mode)
  return el
}

beforeEach(() => {
  said = []
  vi.stubGlobal('ReactNativeWebView', { postMessage: (raw: string) => void said.push(parsePipWindowReport(raw)) })
  document.body.replaceChildren()
})
afterEach(async () => {
  document.body.replaceChildren()
  await settle()
  vi.unstubAllGlobals()
})

it('answers what is there', () => {
  run()
  document.body.append(video('inline'))
  run()
  expect(said).toEqual([{ open: false }, { open: false }])
})

it('says once, by itself, that a replaced element took the window with it', async () => {
  const old = video('picture-in-picture')
  document.body.append(old)
  run()
  run()
  document.body.append(document.createElement('p'))
  await settle()
  expect(said).toEqual([{ open: true }, { open: true }])
  old.replaceWith(video('inline'))
  await settle()
  document.body.append(document.createElement('p'))
  await settle()
  expect(said).toEqual([{ open: true }, { open: true }, { open: false }])
})

it('says that the viewer closed it, and can watch the next one', async () => {
  const el = video('picture-in-picture')
  document.body.append(el)
  const close = (): void => {
    Reflect.set(el, 'webkitPresentationMode', 'inline')
    el.dispatchEvent(new Event('webkitpresentationmodechanged'))
  }
  run()
  close()
  Reflect.set(el, 'webkitPresentationMode', 'picture-in-picture')
  run()
  close()
  expect(said).toEqual([{ open: true }, { open: false }, { open: true }, { open: false }])
})

it('a report that is not one is none', () => {
  for (const raw of ['"pipwindow"', '{"type":"pipwindow"}', '{"type":"pipmode","mode":"pipwindow"}', '{"pipwindow"']) {
    expect(parsePipWindowReport(raw)).toBeNull()
  }
})
