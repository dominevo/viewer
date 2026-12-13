/**
 * @vitest-environment jsdom
 *
 * The wiring of `app/dev/gallery.tsx` (planning#1208): a build that is neither a development run nor made with
 * EXPO_PUBLIC_DESIGN_GALLERY=1 sends the visitor to the admin-only route; the flag, or a development run, renders it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => React.createElement('div', { 'data-redirect': href }),
}))
vi.mock('../DesignGalleryScreen', () => ({
  DesignGalleryScreen: () => React.createElement('div', { 'data-gallery': 'open' }),
}))

import DesignGalleryOpenRoute from '../../../app/dev/gallery'

const dev = globalThis as { __DEV__?: boolean }

function mountWith(options: { readonly dev: boolean; readonly flag: string | undefined }): HTMLElement {
  dev.__DEV__ = options.dev
  if (options.flag === undefined) vi.stubEnv('EXPO_PUBLIC_DESIGN_GALLERY', undefined)
  else vi.stubEnv('EXPO_PUBLIC_DESIGN_GALLERY', options.flag)
  return render(React.createElement(DesignGalleryOpenRoute)).container
}

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  delete dev.__DEV__
})

describe('app/dev/gallery route', () => {
  it('redirects to the admin-only route when not a development run and the flag is unset', () => {
    const view = mountWith({ dev: false, flag: undefined })
    expect(view.querySelector('[data-redirect="/design-gallery"]')).not.toBeNull()
    expect(view.querySelector('[data-gallery]')).toBeNull()
  })

  it('redirects for a flag that is not exactly 1', () => {
    const view = mountWith({ dev: false, flag: 'true' })
    expect(view.querySelector('[data-redirect="/design-gallery"]')).not.toBeNull()
  })

  it('renders the gallery with the flag set to 1', () => {
    const view = mountWith({ dev: false, flag: '1' })
    expect(view.querySelector('[data-gallery="open"]')).not.toBeNull()
    expect(view.querySelector('[data-redirect]')).toBeNull()
  })

  it('renders the gallery in a development run', () => {
    const view = mountWith({ dev: true, flag: undefined })
    expect(view.querySelector('[data-gallery="open"]')).not.toBeNull()
  })
})
