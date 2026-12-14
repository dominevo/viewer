/**
 * @vitest-environment jsdom
 *
 * BarTitle (host API 9): the title becomes a button with an accessible name that carries the badge,
 * and the badge text follows its own rules. A spec change that makes `sameSpec` ignore the new
 * fields would freeze a toolbar on its first press handler: pinned here too.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '../../theme/theme-provider.js'
import { BarTitle } from '../BarTitle.js'
import { titleBadgeText } from '../bar-title-model.js'
import { sameSpec } from '../use-shell-header.js'

afterEach(cleanup)
const mount = (props: React.ComponentProps<typeof BarTitle>) => render(React.createElement(ThemeProvider, null, React.createElement(BarTitle, props)))

describe('BarTitle', () => {
  it('is a plain header without a press, and a button with one', () => {
    mount({ title: 'unraid', testID: 'bt' })
    expect(screen.getByRole('heading')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    cleanup()
    const onPress = vi.fn()
    mount({ title: 'unraid', onPress, testID: 'bt' })
    expect(screen.queryByRole('heading')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'unraid' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('draws the badge and speaks it as part of the title', () => {
    mount({ title: 'Hosts', badge: 3, onPress: () => undefined, testID: 'bt' })
    expect(screen.getByTestId('bt-badge').textContent).toBe('3')
    expect(screen.getByRole('button', { name: 'Hosts, 3' })).toBeTruthy()
  })

  it('draws no badge when none is given', () => {
    mount({ title: 'Hosts', testID: 'bt' })
    expect(screen.queryByTestId('bt-badge')).toBeNull()
  })
})

describe('titleBadgeText', () => {
  it('draws a real zero, caps at 99+, and draws nothing for an unknown count', () => {
    expect(titleBadgeText(0)).toBe('0')
    expect(titleBadgeText(7)).toBe('7')
    expect(titleBadgeText(99)).toBe('99')
    expect(titleBadgeText(100)).toBe('99+')
    expect(titleBadgeText(null)).toBeNull()
    expect(titleBadgeText(undefined)).toBeNull()
    expect(titleBadgeText(Number.NaN)).toBeNull()
  })
})

describe('sameSpec with the title press and badge', () => {
  it('sees a new handler or count as a different spec', () => {
    const press = (): void => undefined
    expect(sameSpec({ title: 'A', onTitlePress: press }, { title: 'A', onTitlePress: press })).toBe(true)
    expect(sameSpec({ title: 'A', onTitlePress: press }, { title: 'A', onTitlePress: () => undefined })).toBe(false)
    expect(sameSpec({ title: 'A', titleBadge: 1 }, { title: 'A', titleBadge: 2 })).toBe(false)
  })
})
