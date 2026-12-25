// @vitest-environment jsdom
/** PdfView on screen, with the page that draws the file replaced by one the spec speaks for (planning#1577). */
import React from 'react'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { Linking } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PdfHostMessage } from '../../../../shared/pdf/pdf-messages.js'
import type { PdfPageProps } from '../pdf-page-props.js'

vi.mock('../../../connection/ConnectionProvider.js', async () => (await import('../../../testing/connection-stub.js')).connectionStubModule())

const page = vi.hoisted((): { mounts: number; props: PdfPageProps | null; sent: PdfHostMessage[]; files: Uint8Array[] } => ({ mounts: 0, props: null, sent: [], files: [] }))
vi.mock('../PdfPage.js', () => ({
  PdfPage: (props: PdfPageProps): null => {
    page.props = props
    const { onPort } = props
    React.useEffect(() => {
      page.mounts += 1
      onPort({ send: (message) => page.sent.push(message), sendBytes: (bytes) => page.files.push(bytes) })
      return () => onPort(null)
    }, [onPort])
    return null
  },
}))

const net = vi.hoisted(() => ({ fetch: vi.fn<(url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>>() }))
vi.mock('expo/fetch', () => ({ fetch: net.fetch }))

import i18n from '../../../app/i18n.js'
import { mountScreen } from '../../../testing/mount.js'
import { PdfView, type PdfViewProps } from '../PdfView.js'

const FILE = new Uint8Array([37, 80, 68, 70])
const say = (message: unknown): void => act(() => page.props?.onMessage(typeof message === 'string' ? message : JSON.stringify(message)))
const show = (props: Partial<PdfViewProps> = {}): ReturnType<typeof mountScreen> => mountScreen(React.createElement(PdfView, { source: { bytes: FILE }, ...props }))
const openFour = (): void => {
  say({ t: 'hello' })
  say({ t: 'opened', pages: 4 })
}

beforeEach(async () => {
  Object.assign(page, { mounts: 0, props: null, sent: [], files: [] })
  net.fetch.mockReset()
  await i18n.changeLanguage('en')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('PdfView', () => {
  it('hands the file over only once the page is there, then counts pages and zooms', () => {
    show()
    expect(screen.getByText('Opening the PDF…')).toBeTruthy()
    expect(page.files).toHaveLength(0)
    say({ t: 'hello' })
    expect(page.sent[0]).toMatchObject({ t: 'init', links: false })
    expect(page.files).toEqual([FILE])

    say({ t: 'opened', pages: 4 })
    say({ t: 'view', page: 3, canZoomIn: true, canZoomOut: false })
    expect(screen.getByText('Page 3 of 4')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Zoom in'))
    fireEvent.click(screen.getByLabelText('Zoom out'))
    expect(page.sent.filter((m) => m.t === 'zoom')).toEqual([{ t: 'zoom', step: 1 }])
  })

  it.each([
    ['damaged', 'This PDF cannot be read'],
    ['password', 'This PDF is protected'],
    ['tooManyPages', 'PDF too long to preview'],
  ])('says why a file is not shown: %s', (why, title) => {
    const download = vi.fn()
    show({ failureActions: [{ label: 'Download', onPress: download }] })
    say({ t: 'hello' })
    say({ t: 'failed', why })
    expect(screen.getByText(title)).toBeTruthy()
    fireEvent.click(screen.getByText('Download'))
    expect(download).toHaveBeenCalledOnce()
  })

  it('refuses bytes over the limit without giving them to the page', () => {
    show({ maxBytes: 3 })
    expect(screen.getByText('PDF too large to preview')).toBeTruthy()
    expect(page.files).toHaveLength(0)
  })

  it('takes no word it does not know from the page', () => {
    show()
    openFour()
    for (const bad of ['nonsense', { t: 'view', page: 'x', canZoomIn: true, canZoomOut: true }, { t: 'run', code: '1' }, { t: 'view', page: 9_999_999, canZoomIn: true, canZoomOut: true }]) say(bad)
    expect(screen.getByText('Page 1 of 4')).toBeTruthy()
  })

  it('opens a web link only when links are allowed, and only after the person agrees to the address', async () => {
    const openURL = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    const link = { t: 'link', url: 'https://example.com/booking' }
    show()
    openFour()
    say(link)
    expect(screen.queryByText('https://example.com/booking')).toBeNull()
    cleanup()

    show({ webLinks: true })
    openFour()
    say({ t: 'link', url: 'javascript:alert(1)' })
    expect(screen.queryByText('Open this address in the browser?')).toBeNull()
    say(link)
    expect(screen.getByText('https://example.com/booking')).toBeTruthy()
    expect(openURL).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Open'))
    await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://example.com/booking'))
  })

  it('reads an address, tells a refusal, and asks the caller for a new address on "Retry"', async () => {
    net.fetch.mockResolvedValue(new Response(JSON.stringify({ kind: 'refused', reason: 'not-found' }), { status: 404 }))
    const onRetry = vi.fn()
    const failureText = vi.fn(() => 'The file is gone')
    show({ source: { url: 'https://files.example/one-time' }, onRetry, failureText })
    expect(await screen.findByText('The file is gone')).toBeTruthy()
    expect(failureText).toHaveBeenCalledWith({ why: 'unreachable', status: 404, reason: 'not-found' })
    // Another origin gets no credential of the hub.
    expect(net.fetch.mock.calls[0]?.[1].headers).toEqual({})
    fireEvent.click(screen.getByText('Retry'))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(net.fetch).toHaveBeenCalledOnce()
  })

  it('tells an open page a new look, without opening the file again', async () => {
    show()
    openFour()
    await act(async () => { await i18n.changeLanguage('it') })
    expect(page.sent.at(-1)).toMatchObject({ t: 'look', texts: { page: 'Pagina {{page}} di {{pages}}' } })
    expect(page.files).toHaveLength(1)
    expect(page.mounts).toBe(1)
  })

  it('stops reading when it closes', () => {
    net.fetch.mockReturnValue(new Promise(() => undefined))
    const view = show({ source: { url: 'https://files.example/one-time' } })
    const signal = net.fetch.mock.calls[0]?.[1].signal
    expect(signal?.aborted).toBe(false)
    view.unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('gives another try a page of its own', () => {
    show()
    say({ t: 'hello' })
    act(() => page.props?.onBroken('gone'))
    fireEvent.click(screen.getByText('Retry'))
    expect(page.mounts).toBe(2)
    openFour()
    expect(screen.getByText('Page 1 of 4')).toBeTruthy()
    expect(page.files).toHaveLength(2)
  })
})
