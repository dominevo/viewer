/**
 * @vitest-environment jsdom
 *
 * The login picker (planning#1231): one row per hub with a chip per address. A probe colours the
 * dot, the first address that answered is the default, and the address the operator taps is the one
 * handed to the screen (which signs in at it).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import React from 'react'

import { mountScreen } from '../../testing/mount.js'
import { HubSuggestions } from '../HubSuggestions.js'
import type { CandidateProbeDeps } from '../../connection/candidate-probe.js'
import type { DiscoveredHub } from '../../connection/hub-discovery-model.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const HTTPS = 'https://192.0.2.9:4443'
const HTTP = 'http://192.0.2.9:4480'
const PUBLIC = 'https://hub.example.com'
const hub: DiscoveredHub = {
  key: 'hub-0123456789abcdef',
  hubId: 'hub-0123456789abcdef',
  nodeId: null,
  version: '1.42.0',
  url: HTTPS,
  httpUrl: HTTP,
  publicUrls: [PUBLIC, 'https://hub2.example.com'],
  name: 'Home hub',
}

/** The https LAN fails like an untrusted certificate; the others answer. */
const deps: CandidateProbeDeps = {
  now: () => 0,
  fetchImpl: async (url) => {
    if (url.startsWith(HTTPS)) throw new Error('SSL certificate problem')
    return { status: 200 }
  },
}

function mount() {
  const onPick = vi.fn()
  const onSelect = vi.fn()
  mountScreen(
    React.createElement(HubSuggestions, { status: 'done', hubs: [hub], onPick, onSelect, onSearchAgain: vi.fn(), probeDeps: deps, pageProtocol: null }),
    { hub: {} },
  )
  return { onPick, onSelect }
}

/** The chip says it is selected in its accessibility label (the colour is not the only signal). */
const selected = (kind: string): string => String((screen.getByTestId(`hub-address-${kind}`).getAttribute('aria-label') ?? '').endsWith(', Selected'))

afterEach(cleanup)

describe('HubSuggestions chips', () => {
  it('shows the name, the version, a chip per address and +N for the further public origins', () => {
    mount()
    const row = screen.getByTestId(`hub-suggestion-${hub.key}`)
    expect(within(row).getByText('Home hub')).toBeTruthy()
    expect(within(row).getByText('v1.42.0')).toBeTruthy()
    expect(within(row).getByText('LAN https')).toBeTruthy()
    expect(within(row).getByText('LAN http')).toBeTruthy()
    expect(within(row).getByText('Public')).toBeTruthy()
    expect(within(row).getByText('+1')).toBeTruthy()
  })

  it('selects the first address that answered once probed: the http twin when https is untrusted', async () => {
    mount()
    await waitFor(() => expect(selected('lanHttp')).toBe('true'))
    expect(selected('lanHttps')).toBe('false')
  })

  it("hands the tapped chip's address to the screen, not the default", async () => {
    const { onSelect } = mount()
    fireEvent.click(screen.getByTestId('hub-address-public'))
    expect(onSelect).toHaveBeenCalledWith(hub, PUBLIC)
    await waitFor(() => expect(selected('public')).toBe('true'))
  })

  it('a tap on the name uses the default once every probe settled', async () => {
    const { onPick } = mount()
    await waitFor(() => expect(screen.getByLabelText(/^Public, Reachable/)).toBeTruthy())
    await waitFor(() => expect(selected('lanHttp')).toBe('true'))
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    expect(onPick).toHaveBeenLastCalledWith(hub, HTTP)
  })

  it("a tap on the name after a chip choice uses that choice", async () => {
    const { onPick } = mount()
    fireEvent.click(screen.getByTestId('hub-address-public'))
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    expect(onPick).toHaveBeenLastCalledWith(hub, PUBLIC)
  })

  it("leaves the choice to the screen's race while the probes have not settled", () => {
    const { onPick } = mount()
    fireEvent.click(screen.getByLabelText('Use Home hub'))
    expect(onPick).toHaveBeenLastCalledWith(hub, null)
  })
})
