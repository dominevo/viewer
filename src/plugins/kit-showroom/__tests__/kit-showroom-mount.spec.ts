/**
 * @vitest-environment jsdom
 *
 * The plugin kit's building blocks (planning#1178) mount together in every state without a throw,
 * and the states that carry a rule draw it: the dash for a missing value, a secret that shows no value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../../../shell/use-shell-header.js', () => ({ useShellHeader: () => undefined }))
vi.mock('../../kit-hub-url.js', () => ({ useHubUrl: () => (path: string) => path, useAuthHeaders: () => () => undefined, useHubOnlyAuthHeaders: () => () => undefined }))

import { KitShowroomScreen } from '../KitShowroomScreen.js'

afterEach(cleanup)

describe('kit showroom', () => {
  it('mounts every component', () => {
    render(React.createElement(ThemeProvider, null, React.createElement(KitShowroomScreen)))
    for (const word of ['Online', 'Degraded', 'Failed', 'Updating', 'Offline', 'Unknown']) expect(screen.getAllByLabelText(word).length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Memory: —')).toBeTruthy()
    expect(screen.getByLabelText('Errors: 0, -2')).toBeTruthy()
    expect(screen.getAllByText('EACCES').length).toBeGreaterThan(0)
  })

  it('a stored secret is never put in an input', () => {
    render(React.createElement(ThemeProvider, null, React.createElement(KitShowroomScreen)))
    const input = screen.getByLabelText('API token (set)') as HTMLInputElement
    expect(input.value).toBe('')
    expect(screen.getAllByText('Set').length).toBeGreaterThan(0)
  })
})
