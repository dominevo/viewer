/**
 * @vitest-environment jsdom
 *
 * The Tile section over a stand-in hub (planning#1420): the preview and the three rows, a pick applied at once through
 * `setTileChoice` with one field, the other controls kept as an ordered list, and a refused pick said in words.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '../../app/i18n.js'
import { ConfirmProvider } from '../../components/ui/confirm.js'
import { LevelsFixtureHub } from '../../device-levels/level-client.js'
import { ThemeProvider } from '../../theme/theme-provider.js'
import { DeviceTileSection } from '../DeviceTileSection.js'
import { FAN_ID, FAN_NAME, tileChoiceHub, type TileChoiceHub, type TileChoiceHubOptions } from '../fixtures/tile-choice-fixtures.js'
import { useTileChoice } from '../use-tile-choice.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => cleanup())

const h = React.createElement

function Host({ admin }: { readonly admin: boolean }): React.JSX.Element {
  const choice = useTileChoice(FAN_ID, { admin })
  if (choice.kind !== 'offered') return h('span', { 'data-testid': `choice-${choice.kind}` })
  return h(DeviceTileSection, { deviceId: FAN_ID, deviceName: FAN_NAME, options: choice.options })
}

function mount(options: TileChoiceHubOptions = {}, admin = true): TileChoiceHub {
  const hub = tileChoiceHub(options)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(h(QueryClientProvider, { client: queries }, h(LevelsFixtureHub.Provider, { value: hub.client }, h(ThemeProvider, null, h(ConfirmProvider, null, h(Host, { admin }))))))
  return hub
}

const rowText = (id: string): string => screen.getByTestId(`tile-choice-row-${id}`).textContent ?? ''
const option = (key: string): HTMLElement => screen.getByTestId(`tile-choice-option-${key}`)

describe('the Tile section', () => {
  it('draws the tile and the three rows with what is chosen now', async () => {
    mount()
    const preview = await screen.findByTestId('tile-preview')
    expect(within(preview).getByText('Bedroom fan')).toBeTruthy()
    expect(within(preview).getByText('On · 40%')).toBeTruthy()
    expect(within(screen.getByTestId('tile-preview-others')).getByText('Mode')).toBeTruthy()
    expect(rowText('value')).toContain('Main value')
    expect(rowText('value')).toContain('Speed')
    expect(rowText('control')).toContain('Automatic')
    expect(rowText('others')).toContain('Up to 2')
    expect(rowText('others')).toContain('Speed, Mode')
  })

  it('applies a single pick at once with that one field, and closes the sheet', async () => {
    const hub = mount()
    fireEvent.click(await screen.findByTestId('tile-choice-row-value'))
    expect(option('automatic').textContent).toContain('Now: Speed')
    expect(option('value.speed').getAttribute('aria-checked')).toBe('true')
    fireEvent.click(option('value.power'))
    await waitFor(() => expect(rowText('value')).toContain('Power'))
    expect(hub.calls.writes).toEqual([{ deviceId: FAN_ID, choice: { primaryValue: 'value.power' }, locale: 'en' }])
    expect(screen.queryByTestId('tile-choice-sheet-value')).toBeNull()
  })

  it('resets a row to automatic with null', async () => {
    const hub = mount()
    fireEvent.click(await screen.findByTestId('tile-choice-row-value'))
    fireEvent.click(option('automatic'))
    await waitFor(() => expect(rowText('value')).toContain('Automatic'))
    expect(hub.calls.writes).toEqual([{ deviceId: FAN_ID, choice: { primaryValue: null }, locale: 'en' }])
  })

  it('keeps the other controls as a numbered list, sheet open, closed at the limit', async () => {
    const hub = mount()
    fireEvent.click(await screen.findByTestId('tile-choice-row-others'))
    expect(screen.getByText('Pick up to 2. Order = order on the tile.')).toBeTruthy()
    expect(option('speed').getAttribute('role')).toBe('checkbox')
    expect(option('speed').textContent).toContain('1')
    expect(option('mode').textContent).toContain('2')
    expect(option('direction').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(option('speed'))
    await waitFor(() => expect(option('mode').textContent).toContain('1'))
    fireEvent.click(option('direction'))
    await waitFor(() => expect(option('direction').textContent).toContain('2'))
    expect(hub.calls.patches).toEqual([
      { secondaryControls: ['mode'] },
      { secondaryControls: ['mode', 'direction'] },
    ])
    expect(screen.getByTestId('tile-choice-sheet-others')).toBeTruthy()
  })

  it('says so when the hub refuses a pick, and keeps what the hub holds', async () => {
    mount({ saveFails: true })
    fireEvent.click(await screen.findByTestId('tile-choice-row-value'))
    fireEvent.click(option('value.power'))
    expect(await screen.findByTestId('tile-choice-sheet-failed')).toBeTruthy()
    expect(option('value.speed').getAttribute('aria-checked')).toBe('true')
    expect(rowText('value')).toContain('Speed')
  })
})

describe('whether the hub offers a choice', () => {
  it('is unknown on a hub without the method, never absent', async () => {
    mount({ missing: true })
    expect(await screen.findByTestId('choice-unknown')).toBeTruthy()
  })

  it('is absent only when the hub answered so', async () => {
    mount({ options: null })
    expect(await screen.findByTestId('choice-absent')).toBeTruthy()
  })

  it('stays pending while the hub has not answered', async () => {
    const hub = mount({ hangs: true })
    await waitFor(() => expect(hub.calls.reads).toHaveLength(1))
    expect(screen.getByTestId('choice-pending')).toBeTruthy()
  })

  it('asks nothing for a session that is not a confirmed administrator', async () => {
    const hub = mount({}, false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(hub.calls.reads).toHaveLength(0)
    expect(screen.getByTestId('choice-pending')).toBeTruthy()
  })

  it('is unknown over an answer this viewer cannot read', async () => {
    mount({ raw: { deviceId: FAN_ID } })
    expect(await screen.findByTestId('choice-unknown')).toBeTruthy()
  })
})
