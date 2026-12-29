/**
 * planning#1734 — while the client shows the picture only, everything the page draws over it is hidden, and not taken
 * down: it comes back with its values.
 */
import { act } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { config, installBrowser, openPage, playing, removeBrowser } from './player-page-harness'

vi.mock('@dominevo/sdk', async (original) => {
  const { fakeSystem } = await import('./fake-hub')
  return { ...(await original<object>()), createSystem: fakeSystem }
})
beforeEach(installBrowser)
afterEach(removeBrowser)

const shown = (box: Element | null): string => (box === null ? 'absent' : getComputedStyle(box).visibility)

it('hides what is over the picture, not the picture, and brings the same back', async () => {
  await openPage(config(7, { overlay: { cameraName: 'top-left', cameraNameText: 'Front door' } }))
  await playing()
  const over = document.querySelector('[data-testid="over-picture"]')
  expect(over?.textContent).toContain('Front door')
  const name = over?.querySelector('span, div')
  expect(shown(over)).toBe('visible')

  act(() => window.__dominevoEmbed?.setPictureOnly(true))
  expect(shown(over)).toBe('hidden')
  expect(over?.contains(document.querySelector('video'))).toBe(false)
  expect(over?.querySelector('span, div')).toBe(name)

  act(() => window.__dominevoEmbed?.setPictureOnly(false))
  expect(shown(over)).toBe('visible')
})
