/**
 * @vitest-environment jsdom
 *
 * Back is its OWN glass disc, `GLASS_BAR.height` tall on the outer box (planning#1302); `plain` is
 * the camera detail's bare chevron, which sits beside a pill of left actions.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { GLASS_BAR } from '../../theme/tokens.js'
import { ShellBackButton } from '../ShellBackButton.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

afterEach(cleanup)

describe('ShellBackButton', () => {
  it('is a glass disc as tall as the standard bar, and presses', () => {
    const onPress = vi.fn()
    const { getByTestId } = mountScreen(React.createElement(ShellBackButton, { testID: 'back', onPress }))
    const back = getByTestId('back')
    expect(getComputedStyle(back).height).toBe(`${GLASS_BAR.height}px`)
    expect(getComputedStyle(back).width).toBe(`${GLASS_BAR.height}px`)
    fireEvent.click(back)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('plain is the bare 44 pt chevron, with no disc', () => {
    const onPress = vi.fn()
    const { getByTestId } = mountScreen(React.createElement(ShellBackButton, { testID: 'back', onPress, plain: true }))
    expect(getComputedStyle(getByTestId('back')).height).toBe('44px')
    fireEvent.click(getByTestId('back'))
    expect(onPress).toHaveBeenCalledTimes(1)
  })
})
