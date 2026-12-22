/**
 * @vitest-environment jsdom
 *
 * `app/dev/device-rows.tsx` (planning#1422) is unreachable in a normal build: without a development run or
 * EXPO_PUBLIC_DESIGN_GALLERY=1 it redirects home and renders nothing of the fixtures.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

vi.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => React.createElement('div', { 'data-redirect': href }),
  useLocalSearchParams: () => ({ width: "600", state: "pending" }),
}))
vi.mock('../fixtures/DeviceRowsShotScreen', () => ({
  DeviceRowsShotScreen: ({ width, pending }: { width: number | null; pending?: boolean }) =>
    React.createElement("div", { "data-shot": String(width), "data-pending": String(pending) }),
}))

import DeviceRowsShotRoute from '../../../app/dev/device-rows'

const dev = globalThis as { __DEV__?: boolean }

function mountWith(options: { readonly dev: boolean; readonly flag: string | undefined }): HTMLElement {
  dev.__DEV__ = options.dev
  vi.stubEnv('EXPO_PUBLIC_DESIGN_GALLERY', options.flag)
  return render(React.createElement(DeviceRowsShotRoute)).container
}

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  delete dev.__DEV__
})

describe('app/dev/device-rows route', () => {
  it('redirects home in a normal build', () => {
    const view = mountWith({ dev: false, flag: undefined })
    expect(view.querySelector('[data-redirect="/"]')).not.toBeNull()
    expect(view.querySelector('[data-shot]')).toBeNull()
  })

  it('redirects for a flag that is not exactly 1', () => {
    expect(mountWith({ dev: false, flag: 'true' }).querySelector('[data-redirect="/"]')).not.toBeNull()
  })

  it('renders the fixture screen with the flag or in a development run', () => {
    expect(mountWith({ dev: false, flag: '1' }).querySelector('[data-shot="600"]')).not.toBeNull()
    expect(mountWith({ dev: false, flag: '1' }).querySelector('[data-pending="true"]')).not.toBeNull()
    cleanup()
    expect(mountWith({ dev: true, flag: undefined }).querySelector('[data-shot="600"]')).not.toBeNull()
  })
})
