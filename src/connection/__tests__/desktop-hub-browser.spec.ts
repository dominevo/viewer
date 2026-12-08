import { describe, it, expect, vi } from 'vitest'
import {
  createShellHubBrowser,
  desktopHubBrowserFactory,
  parseBrowseAnswer,
  suggestionToService,
} from '../desktop-hub-browser.js'
import { INITIAL_HUB_SEARCH, withService, type HubSearchState } from '../hub-discovery-model.js'

const suggestion = { url: 'https://hub.local:4443', label: 'hub-0123456789abcdef', hubId: 'hub-0123456789abcdef', version: '1.2.3' }

async function run(raw: unknown) {
  const services: unknown[] = []
  const onError = vi.fn()
  const onDone = vi.fn()
  let state: HubSearchState = INITIAL_HUB_SEARCH
  const browser = createShellHubBrowser(async () => raw)
  browser.start({
    onService: (s) => {
      services.push(s)
      state = withService(state, s)
    },
    onError,
    onDone,
  })
  await Promise.resolve()
  await Promise.resolve()
  return { state, onError, onDone }
}

describe('desktop hub browser', () => {
  it('maps a found hub into the row the list already renders', async () => {
    const { state, onError, onDone } = await run({ status: 'found', hubs: [suggestion] })
    expect(state.hubs).toHaveLength(1)
    expect(state.hubs[0]).toMatchObject({ url: 'https://hub.local:4443', hubId: 'hub-0123456789abcdef', version: '1.2.3' })
    expect(onDone).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
  })

  it('"none" is an answer: done, no hubs, no error', async () => {
    const { state, onError, onDone } = await run({ status: 'none' })
    expect(state.hubs).toEqual([])
    expect(onDone).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
  })

  it('an error or an unreadable answer is an error, never "none found"', async () => {
    for (const raw of [{ status: 'error', message: 'mdns down' }, 'garbage', undefined, { status: 'found' }]) {
      const { onError, onDone } = await run(raw)
      expect(onError).toHaveBeenCalledOnce()
      expect(onDone).not.toHaveBeenCalled()
    }
  })

  it('a rejected call is an error', async () => {
    const onError = vi.fn()
    const onDone = vi.fn()
    createShellHubBrowser(async () => {
      throw new Error('ipc')
    }).start({ onService: () => undefined, onError, onDone })
    await Promise.resolve()
    await Promise.resolve()
    expect(onError).toHaveBeenCalledOnce()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('says nothing after stop', async () => {
    const onService = vi.fn()
    const onDone = vi.fn()
    const browser = createShellHubBrowser(async () => ({ status: 'found', hubs: [suggestion] }))
    browser.start({ onService, onError: vi.fn(), onDone })
    browser.stop()
    await Promise.resolve()
    await Promise.resolve()
    expect(onService).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('drops an entry without a usable address and keeps the rest', () => {
    expect(parseBrowseAnswer({ status: 'found', hubs: [{ label: 'x' }, suggestion] })).toEqual({ status: 'found', hubs: [suggestion] })
    expect(suggestionToService({ ...suggestion, url: 'not a url' })).toBeNull()
  })

  it('is offered only when the bridge has browseHubs; plain web keeps none', () => {
    expect(desktopHubBrowserFactory(null)).toBeNull()
    expect(desktopHubBrowserFactory({ prepareHub: () => 1 })).toBeNull()
    expect(desktopHubBrowserFactory({ browseHubs: async () => ({ status: 'none' }) })).not.toBeNull()
  })
})
