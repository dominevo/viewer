/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import React from 'react'

import { redirectTargets, resetRouterStub } from '../../testing/native-stubs/expo-router.js'
import GridsTab from '../../../app/(app)/(active-app)/(viewer)/(tabs)/grids'

beforeEach(resetRouterStub)
afterEach(cleanup)

describe('/grids after the Grids page was folded into the Wall (planning#1199)', () => {
  it('rendering the old route sends the operator to /wall', () => {
    render(React.createElement(GridsTab))
    expect(redirectTargets()).toEqual(['/wall'])
  })
})
