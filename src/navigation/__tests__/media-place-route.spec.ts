/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import React from 'react'

import { redirectTargets, resetRouterStub } from '../../testing/native-stubs/expo-router.js'
import MediaPlaceRoute from '../../../app/(app)/(active-app)/(viewer)/media/[...place]'

beforeEach(resetRouterStub)
afterEach(cleanup)

describe('a /media address without a file of its own (planning#1587)', () => {
  it("leads to the Media home when the viewer's own pages are in use", () => {
    render(React.createElement(MediaPlaceRoute))
    expect(redirectTargets()).toEqual(['/media'])
  })
})
