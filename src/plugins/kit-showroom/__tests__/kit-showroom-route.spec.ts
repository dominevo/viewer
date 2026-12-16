/**
 * @vitest-environment jsdom
 *
 * The showroom route exists in development only: a release build redirects to the home page.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

vi.mock('../KitShowroomScreen.js', () => ({ KitShowroomScreen: () => null }))

import { redirectTargets } from '../../../testing/native-stubs/expo-router.js'
import KitShowroomRoute from '../../../../app/(app)/(active-app)/(viewer)/kit-showroom'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('kit-showroom route', () => {
  it('redirects to / outside development', () => {
    vi.stubGlobal('__DEV__', false)
    const before = redirectTargets().length
    render(React.createElement(KitShowroomRoute))
    expect(redirectTargets().slice(before)).toEqual(['/'])
  })

  it('draws the showroom in development, with no redirect', () => {
    vi.stubGlobal('__DEV__', true)
    const before = redirectTargets().length
    render(React.createElement(KitShowroomRoute))
    expect(redirectTargets().length).toBe(before)
  })
})
