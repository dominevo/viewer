/**
 * @vitest-environment jsdom
 *
 * A `DataListRow` thumbnail draws an SVG (addon logos mostly are) on every platform and fits any
 * image whole: the native `Image` cannot decode SVG, so on iOS / Android the logo used to fall back
 * to the glyph, and `cover` cropped the raster ones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { Platform } from 'react-native'

import '../../../app/i18n.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { DataListRow } from '../DataListRow.js'
import { clearSvgThumbnailCache } from '../ThumbnailImage.js'
import { isSvgThumbnail, THUMB_RESIZE_MODE } from '../thumbnail-model.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

let platformOS: { mockReturnValue: (os: 'ios' | 'web') => unknown; mockRestore: () => void }
beforeEach(() => {
  clearSvgThumbnailCache()
  platformOS = vi.spyOn(Platform, 'OS', 'get')
  platformOS.mockReturnValue('ios')
})

afterEach(() => {
  platformOS.mockRestore()
  cleanup()
  vi.unstubAllGlobals()
})

function row(thumbnail: React.ComponentProps<typeof DataListRow>['thumbnail']) {
  return render(React.createElement(ThemeProvider, null, React.createElement(DataListRow, { title: 'Addon', thumbnail, testID: 'r' })))
}

describe('isSvgThumbnail', () => {
  it('reads the extension (query and fragment ignored), a data URL, or the stated media type', () => {
    expect(isSvgThumbnail('https://hub/a/logo.svg')).toBe(true)
    expect(isSvgThumbnail('https://hub/a/logo.SVG?v=2#x')).toBe(true)
    expect(isSvgThumbnail('data:image/svg+xml;base64,AAA')).toBe(true)
    expect(isSvgThumbnail('https://hub/a/logo', 'image/svg+xml')).toBe(true)
    expect(isSvgThumbnail('https://hub/a/logo.svg', 'image/png')).toBe(false)
    expect(isSvgThumbnail('https://hub/a/logo.png')).toBe(false)
    expect(isSvgThumbnail('https://hub/a/svg/logo')).toBe(false)
  })
  it('fits whole, never cropped', () => {
    expect(THUMB_RESIZE_MODE).toBe('contain')
  })
})

describe('DataListRow thumbnail', () => {
  it('fetches an SVG with the auth headers and draws it with SvgXml, not Image', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '<svg viewBox="0 0 1 1"></svg>' }))
    vi.stubGlobal('fetch', fetchMock)
    row({ uri: 'https://hub/addon/x/logo.svg', headers: { Authorization: 'Bearer t' }, glyph: 'puzzle' })
    await waitFor(() => expect(screen.getByTestId('stub-SvgXml')).toBeTruthy())
    expect(fetchMock).toHaveBeenCalledWith('https://hub/addon/x/logo.svg', expect.objectContaining({ headers: { Authorization: 'Bearer t' } }))
  })

  it('falls back to the glyph when the SVG fails to load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, text: async () => '' })))
    row({ uri: 'https://hub/addon/x/logo.svg', glyph: 'puzzle' })
    await waitFor(() => expect(screen.queryByTestId('stub-SvgXml')).toBeNull())
    await waitFor(() => expect(screen.getAllByTestId('stub-Svg').length).toBeGreaterThan(0))
  })

  it('a raster is not fetched as text', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    row({ uri: 'https://hub/addon/x/logo.png' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByTestId('stub-SvgXml')).toBeNull()
  })

  it('aborts the fetch when the row unmounts', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal('fetch', vi.fn((_u: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal
      return new Promise(() => undefined)
    }))
    const view = row({ uri: 'https://hub/addon/x/slow.svg' })
    await waitFor(() => expect(signal).toBeDefined())
    expect(signal?.aborted).toBe(false)
    view.unmount()
    expect(signal?.aborted).toBe(true)
  })

  it('a second mount of the same address (and headers) reads the cache and does not fetch', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => '<svg></svg>' }))
    vi.stubGlobal('fetch', fetchMock)
    const first = row({ uri: 'https://hub/addon/x/c.svg', headers: { A: '1' } })
    await waitFor(() => expect(screen.getByTestId('stub-SvgXml')).toBeTruthy())
    first.unmount()
    row({ uri: 'https://hub/addon/x/c.svg', headers: { A: '1' } })
    expect(screen.getByTestId('stub-SvgXml')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('on the web an SVG stays a plain Image: no header fetch', () => {
    platformOS.mockReturnValue('web')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    row({ uri: 'https://hub/addon/x/logo.svg', headers: { Authorization: 'Bearer t' } })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByTestId('stub-SvgXml')).toBeNull()
  })
})
