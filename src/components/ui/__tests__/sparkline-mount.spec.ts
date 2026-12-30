// @vitest-environment jsdom
/** The trend that fills its tile (planning#1696): it takes the width it is given, and the small one is drawn as before. */
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'

import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { Sparkline } from '../Sparkline.js'

afterEach(cleanup)

const SAMPLES = [1, 2, null, 4, 3]

describe('Sparkline', () => {
  it('filled, waits for the width of its box, then draws a line and an area for each run', () => {
    render(React.createElement(Sparkline, { samples: SAMPLES, label: 'Trend', fill: true, height: 60 }), { wrapper: ThemeProvider })
    const box = screen.getByLabelText('Trend')
    expect(screen.queryByTestId('stub-Svg')).toBeNull()
    act(() => deliverLayoutTo(box, { width: 174, height: 60 }))
    expect(screen.getAllByTestId('stub-Path')).toHaveLength(4)
    expect(screen.queryByTestId('stub-Circle')).toBeNull()
  })

  it('by default has its own width, the lines alone and the mark of the last reading', () => {
    render(React.createElement(Sparkline, { samples: SAMPLES, label: 'Trend' }), { wrapper: ThemeProvider })
    expect(screen.getByLabelText('Trend').style.width).toBe('96px')
    expect(screen.getAllByTestId('stub-Path')).toHaveLength(2)
    expect(screen.getAllByTestId('stub-Circle')).toHaveLength(1)
  })
})
